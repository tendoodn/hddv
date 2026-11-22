# Kiểm kê giao diện AutoTax và lộ trình chuẩn hóa JS/CSS — 22/11/2026

## Phạm vi và bằng chứng

- Repo nguồn: `tendoodn/hddv` (Cloudflare Pages, nhánh production `main`).
- Build hiện tại: `cloudflare/pages/build.mjs` đóng gói tĩnh `docs/`, yêu cầu Node 20+, **không chạy npm**.
- Các trang Web, Lite, Admin, PDF, /signin, /gioi-thieu, /baogia, /hddt có nhiều khối CSS nhúng và CSS tùy chỉnh. Vì vậy xóa theo tên hoặc regex mà không có visual regression có thể làm mất bố cục, màu sáng/tối và chức năng PDF.
- Không tái lập `/user`; route đã retired và bị chặn trong build.
- Không sửa logic PDF gốc/PDF dựng, bridge Add-on, Supabase Auth, SKU/Tendoo trong giai đoạn CSS này.

## Quan sát trực tiếp tệp nguồn (không phải benchmark)

| Route | HTML nguồn (xấp xỉ) | Số khối `<style>` | Thuộc tính `style=` |
|---|---:|---:|---:|
| `/` | 96,561 ký tự | 36 | 5 |
| `/lite/` | 90,521 | 34 | 6 |
| `/admin/` | 94,445 | 9 | 22 |
| `/pdf/` | 304,464 | 3 | 1 |
| `/signin/` (sau V5) | 397,068 | 5 | 0 |
| `/gioi-thieu/` (sau V5) | 375,326 | 4 | 0 |
| `/baogia/` | 73,027 | 0 | 192 |
| `/hddt/` | 73,107 | 3 | 176 |
| `/web/account-embedded.html` | 76,194 | 22 | 1 |

Tính năng tra cứu thuế đã có nhiều mô-đun thuần JavaScript; CSS nhúng nhiều ở `/`, `/lite/`, `/signin/`, `/gioi-thieu/` và `/admin/`. Một số trang dùng Supabase UMD từ jsDelivr, PDF dùng Tesseract từ jsDelivr, báo giá/HDDT dùng html2pdf/Swiper/Font Awesome qua CDN. Đây là những phụ thuộc cần đánh giá bundling cục bộ khi chuẩn hóa (không được gỡ nếu vẫn sử dụng).

Các bản cinematic `v2/v3/v4` còn nằm trong repository; chuyển sang V5 đã ngừng tham chiếu chúng tại hai HTML marketing. Chúng không tự làm lag nếu không được tải; chỉ xóa sau khi xác minh toàn bộ liên kết.

## Đích công nghệ

1. HTML5 semantic: dùng `main`, `nav`, `section`, `form`, `button`, nhãn, aria role hợp lệ; không đổi thẻ tùy tiện nếu CSS/JS đang tham chiếu.
2. Tailwind CSS **v4.3.5** được biên dịch bằng `@tailwindcss/cli` qua npm, file CSS tĩnh tự host; không nhúng Tailwind Play CDN và không xuất CSS từ CDN.
3. JavaScript thuần, tách sự kiện và DOM selectors thành module có kiểm thử; không thêm React/Vue/Bootstrap.
4. Giảm inline style tĩnh và `!important` chồng chéo ở từng route; giữ inline CSS variables cho animation có kiểm soát nếu việc đổi theo cuộn đòi hỏi cập nhật theo khung hình.
5. Thay các script CDN runtime bằng asset tự host sau kiểm thử nguồn gốc/license/SRI và bundling; không làm gián đoạn xác thực hoặc xử lý PDF.

## Trình tự an toàn

1. Chạy `node scripts/audit-frontend-tech.mjs` để có kiểm kê read-only, so sánh tại từng commit.
2. Dùng `tooling/tailwind` build CSS pilot cho 2 landing page; **chưa include output** để tránh CSS trùng.
3. Tách Tailwind utility nhúng khỏi CSS đặc thù bằng đối chiếu selector; thử bản compiled CSS ở staging/preview.
4. Visual regression: Cốc Cốc 1366×768 và 1920×1080, Chrome desktop, Android/PWA, giao diện sáng/tối; kiểm tra đăng nhập/đăng ký/quên mật khẩu và không thanh cuộn trong khung.
5. Áp dụng lần lượt `/signin`, `/gioi-thieu`, `/`, `/lite`, `/admin`, `/pdf`, `/baogia`, `/hddt`. Thực hiện benchmark Lighthouse, kích thước CSS tải qua mạng, long tasks khi cuộn, memory/CPU trước và sau.
6. Chỉ gộp khi regression xanh. Cloudflare production deploy từ `main`; nếu staging fail thì **NO-GO**.

## Trạng thái

- Đã kiểm tra cấu trúc repository và build hiện tại.
- Đã tạo tool audit và công cụ npm/Tailwind pilot trên nhánh riêng.
- **Chưa** npm install/biên dịch Tailwind pilot, chưa chuyển HTML production sang CSS compiled và chưa benchmark; không được đánh dấu đã hoàn thành thay toàn hệ thống.
