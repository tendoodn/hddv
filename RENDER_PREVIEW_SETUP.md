# AutoTax / Render Static — bản triển khai thử nghiệm

## Trạng thái
Cấu hình **chỉ dành cho preview**, chưa tạo dịch vụ Render, chưa thay đổi DNS hoặc database.

- Repository phát hành: `tendoodn/hddv`
- Branch: `deploy/render-static-preview-20261110`
- Static publish directory: `docs`
- Build command: `echo "AutoTax static files ready"`
- Tệp Render Blueprint: `render.yaml` tại thư mục gốc
- Tự động deploy: **tắt** trong thời gian kiểm thử
- Không cấu hình custom domain `tracuuhoadon.top` trong Blueprint

## Triển khai
1. Kết nối plugin Render vào ChatGPT, cấp quyền repo GitHub cho Render (chỉ repository cần thiết).
2. Tạo Render Blueprint từ repo và nhánh trên, kiểm tra cấu hình trước khi áp dụng.
3. Deploy static site vào tên miền `*.onrender.com` do Render cấp. KHÔNG gán domain production.
4. Kiểm thử: `/`, `/lite/`, `/user/`, `/admin/`, `/mst/` (nếu tồn tại), `/pdf/`, `/baogia/`, `/hddt/`, `/manifest.webmanifest` và các assets.
5. Kiểm tra Supabase Auth settings và redirect allowlist cho domain preview; tránh thay đổi site URL production. Không test SePay bằng giao dịch thật.
6. Thử đăng nhập/đăng xuất, đồng bộ Web/Add-on, cấp MST, xuất Excel/PDF, captcha, PWA trên thiết bị; thử các request có origin khác.
7. Kiểm tra chỉ số băng thông, điều khoản commercial, caching, HTTP headers và rollback. Sau đó mới cân nhắc cutover DNS trong lần phê duyệt riêng.

## An toàn và tương thích
- Supabase production `ucqqjdsoyvvaxswzbhaw` tiếp tục là database duy nhất. Không nhân bản hoặc đặt service role key trong client.
- Website được host tĩnh, tài nguyên và mọi API vẫn gọi Supabase như trước.
- Các link tuyệt đối, canonical, manifest scope, service worker và redirect Auth có thể phụ thuộc `tracuuhoadon.top`; phải kiểm tra, không coi preview thành công là chứng minh tương thích đầy đủ.
- Nên dùng tài khoản thử nghiệm, tránh gọi các endpoint tính phí/trừ quota trên dữ liệu thật.
- Blueprint không bật wildcard SPA rewrite vì có nhiều trang HTML độc lập và `404.html` riêng.
- Sau khi duyệt chính thức, thiết kế một branch release mới thay vì gắn production vào nhánh preview.
