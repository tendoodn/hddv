# Di chuyển website AutoTax từ GitHub Pages sang Cloudflare Pages

## Quyết định kiến trúc đã chốt 11/11/2026

- **Nhà mới là Cloudflare Pages + Cloudflare Workers. Không chuyển hệ thống sang Neon.**
- **Supabase tiếp tục giữ PostgreSQL, Auth, quyền MST/Team Mode, hạn mức/trừ lượt, SePay và dữ liệu nghiệp vụ.** Cloudflare không được tự quyết định hoặc cache quyền MST.
- **Footer là nội dung tĩnh trong source docs/site-footer-v124.js.** Không đọc addon_site_links_v118, không polling bằng timer, không phục hồi giao diện chỉnh footer động ở Admin. Chỉnh footer bằng code và phát hành như một tài nguyên tĩnh.
- Ưu tiên giảm truy vấn lặp trong trình duyệt: cache ngắn dữ liệu MST đã mã hóa; gộp yêu cầu đồng thời; không cache mật khẩu Thuế đã giải mã; tối ưu thông báo/URL phát hành.
- Chuyển hosting web và chuyển lưu lượng GDT Worker là **hai việc độc lập**. Chỉ chuyển DNS/traffic production sau khi test CORS, Auth, PWA, SePay, quota, Team Mode, PDF/XML và có rollback.
- Worker chỉ dùng thử nghiệm pilot/beta được xác thực server; không chuyển quota RPC hay SePay sang Worker chỉ để tiết kiệm tài nguyên.


## Preview Cloudflare được ưu tiên (11/11/2026)

- Địa chỉ mới do chủ dự án tạo: **https://tracuuhoadon.pages.dev/**. Đây là URL thử nghiệm được ưu tiên khi kiểm thử Web/Lite/PWA. **Không phải** tên miền production `tracuuhoadon.top`.
- Preview trước đây: `https://autotax-web-staging.pages.dev/`, giữ làm dự phòng.
- Cần bảo đảm Pages project `tracuuhoadon` dùng repo `tendoodn/hddv`, branch `feature/cloudflare-pages-autotax-20261110`, framework None, build command:

      node --test cloudflare/pages/build.test.mjs && node cloudflare/pages/build.mjs --mode=staging

- Output: `.cloudflare-pages-dist`. Banner cảnh báo staging màu cam + header noindex phải xuất hiện; **không gắn custom domain production** và không dùng staging để thanh toán.
- Supabase GDT gateway v7 và MST lookup v20 đã bổ sung CORS exact-origin cho cả hai Pages URL. Nơi lưu trạng thái kỹ thuật: PR #17 và #18 tại repo private `tendoodn/tax`.
- Đăng nhập từ trang Pages đã được người quản trị thử ở hostname cũ; **chưa xác minh luồng lấy CAPTCHA/tra cứu** sau khi đổi sang domain này.


**Phạm vi:** Chỉ chuyển nơi lưu trữ và phục vụ website tĩnh (Web/Lite/PWA/Admin/PDF; tài khoản nhúng trong Web/Lite). Giữ nguyên GitHub repo lưu mã nguồn, Supabase Auth/RLS/SePay/GDT, Google Drive và Chrome Add-on. Không sửa production, không chuyển DNS trước khi staging đạt.

## Vì sao chọn repository hddv?
Repo **tendoodn/hddv** chứa phiên bản website đang phát hành ở thư mục docs. So sánh với tendoodn/tax/docs cho thấy có các file không trùng nhau (CSS, PDF, MST lookup), nên không dùng bản private docs cũ ghi đè website thật.

## Tạo Cloudflare Pages STAGING
Trong tài khoản Cloudflare đã có Worker, vào Workers & Pages → Create application → Pages → Connect to Git.

| Cấu hình | Giá trị |
|---|---|
| Repository | tendoodn/hddv |
| Project name | autotax-web-staging (nếu còn trống) |
| Production branch | feature/cloudflare-pages-autotax-20261110 |
| Framework | None |
| Root directory | / |
| Build command | node --test cloudflare/pages/build.test.mjs && node cloudflare/pages/build.mjs --mode=staging |
| Output directory | .cloudflare-pages-dist |
| Node | NODE_VERSION=22 (nếu cần) |

Cloudflare tự chạy build, không cần GitHub Actions. Staging có banner cảnh báo, robots Disallow và X-Robots-Tag noindex. Không thêm tên miền chính hoặc chỉnh DNS ở bước này. Nên bật Cloudflare Access hạn chế người truy cập trước khi đăng nhập, vì noindex **không phải kiểm soát truy cập**. Không thử mua gói/thanh toán trên staging: frontend vẫn kết nối Supabase production.

## Kiểm thử trước triển khai
Kiểm tra HTTPS và các đường dẫn /, /lite/, /admin/, /pdf/, /baogia/, /hddt/, /tracuumst/, /gioi-thieu/, /chinh-sach-bao-mat/, /404.html; CSS/JS/font; PWA service worker; viewer PDF; giao diện mobile. Kiểm thử đăng nhập bằng tài khoản kiểm thử và hạn mức MST. Nếu Supabase Auth cần redirect allowlist cho pages.dev, chỉ bổ sung đúng URL staging vào allowed redirect URLs, không đổi Site URL production.

Gateway GDT Cloudflare là nhánh PR khác, không tự động bật khi chuyển hosting website.

## Chuẩn bị PRODUCTION và DNS (CHƯA LÀM trong nhánh này)
1. Sao lưu DNS hiện tại: A/AAAA, CNAME, TXT, MX, SPF/DKIM/DMARC, CAA, subdomains; giữ nguyên cấu hình email.
2. Kiểm tra nameserver. Đối với apex tracuuhoadon.top, Cloudflare Pages yêu cầu domain là zone của tài khoản Cloudflare. Nếu cần chuyển NS, phải lên kế hoạch tránh downtime.
3. Dùng command: node --test cloudflare/pages/build.test.mjs && node cloudflare/pages/build.mjs --mode=production. Output giữ website đúng source, không có staging banner/noindex, robots sản xuất được giữ nguyên, Pages custom header cache cho HTML/SW.
4. Đổi production branch (hoặc tạo Pages project production riêng), kiểm thử site pages.dev trước khi attach domain; tuyệt đối không attach domain vào bản staging.
5. Thêm custom domain ở Cloudflare Pages; test https://tracuuhoadon.top cùng www, login/logout liên thông Add-on, thanh toán SePay, quyền MST/số tờ/Team Mode, PDF/XML, các panel tài khoản trên Web/Lite và URL /admin, cache/PWA.
6. Nếu lỗi, rollback deployment Cloudflare hoặc phục hồi DNS từ bản sao đã lưu; thay DNS có thể mất thời gian do TTL.

Giữ nguyên website GitHub Pages để dự phòng cho đến khi hoàn tất và có quyết định tắt dịch vụ cũ. Việc kết nối domain / thay NS cần xác nhận của người quản trị, không tự động thực hiện qua pull request.

## Chi phí
Cloudflare Pages Free hỗ trợ tối đa 500 builds/tháng, 20.000 file và 25 MiB/file (theo tài liệu 2026). Site hiện khoảng 122 file / 2,8 MB. Static assets không tạo request Worker GDT. Supabase vẫn có hạn mức độc lập. GitHub repo được giữ để lưu nguồn; GitHub Pages không dùng làm host SaaS thu phí lâu dài.

## Go-live checklist
- [ ] Staging trên Pages thành công và 12+ route mở đúng
- [ ] Không sai phiên Web/Lite/PWA, chính sách CDN/PWA cache
- [ ] CORS/Auth/redirect và tiện ích Add-on không lỗi
- [ ] Test tài khoản, QR/SePay, team quota và PDF/XML
- [ ] DNS/SSL/www/canonical/SEO đã đối chiếu
- [ ] Có rollback DNS và Pages deployment
- [ ] Được người quản trị đồng ý cutover

**Không merge/cắt chuyển tên miền/đổi dữ liệu production tự động.**
