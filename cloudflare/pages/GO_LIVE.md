# AutoTax Web: Cloudflare Pages production cutover

**Bản phát hành chuẩn bị:** `release/autotax-pages-production-20261111` thuộc public repo `tendoodn/hddv`.

## Đã thực hiện
- Site `https://tracuuhoadon.pages.dev/` đăng nhập, tải CAPTCHA và tra cứu hóa đơn thành công theo thử nghiệm do người quản trị xác nhận.
- Supabase Gateway v7, MST lookup v20 hỗ trợ exact CORS origin mới.
- Tối ưu cache mã hóa cá nhân MST: gộp các lần gọi đồng thời và cache ciphertext 5 giây, không cache plaintext.
- Chân trang đã chuyển **tĩnh hoàn toàn** (Web/Lite/User/Admin/PDF): không gọi `addon_site_links_v118`, không setInterval, không giữ UI Admin chỉnh footer động. Web production cũ đã đồng bộ cùng tệp bằng GitHub Pages mirror.
- Đã cấu hình trình build an toàn `cloudflare/pages/build-by-branch.mjs`:
  - đúng nhánh `release/autotax-pages-production-20261111` → production;
  - nhánh khác (kể cả `main`/staging) → staging (banner cam + noindex).
- **Đã MERGE:** PR #7 từ staging vào nhánh release, commit `2395cda` (11/11/2026); Cloudflare Pages build **SUCCESS**, preview `https://release-autotax-pages-produc.tracuuhoadon.pages.dev/`. GitHub repo `main` cũng đã nhận nhánh staging qua PR #5, commit `2bf4e85`, và có Cloudflare build **SUCCESS**.
- **Chưa cutover:** Cloudflare đánh dấu release là **Branch Preview**, chưa phải deployment chính. Build SUCCESS không tự chứng minh DNS, cookie/Auth, GDT, SePay hay PDF trên tên miền chính đã đạt kiểm thử.

## Công việc trên Dashboard Cloudflare

Chỉ làm sau khi kiểm tra bản staging đã tối ưu và chuẩn bị sao lưu DNS:

1. **Workers & Pages → Pages project `tracuuhoadon` → Settings → Builds & deployments.** Đổi Build command hiện tại thành:

       node --test cloudflare/pages/build.test.mjs && node cloudflare/pages/build-by-branch.mjs

   Giữ `Output directory = .cloudflare-pages-dist`, `Root directory = /`, Framework = None.
2. Build lại trên branch staging hiện tại trước: sẽ vẫn có banner cam. Sau khi xác nhận SUCCESS, chuyển **Production branch** của Pages project thành:

       release/autotax-pages-production-20261111

3. Chọn **Retry deployment / Deploy latest commit** của production branch nếu Cloudflare không tự triển khai. Link `https://tracuuhoadon.pages.dev/` phải chạy bản production: KHÔNG có banner cam, KHÔNG có `X-Robots-Tag: noindex`, nhưng login, tra cứu Thuế, Lite, PDF, MST, Add-on/PWA vẫn hoạt động. **Không dùng giao dịch thanh toán thử trên backend thật.**
4. **Chưa chuyển domain lúc kiểm thử:** `https://tracuuhoadon.top/` vẫn giữ GitHub Pages production.

## DNS cần lưu trước cutover

- Cloudflare Pages → Custom domains phải được thêm **đúng** domain `tracuuhoadon.top`. Đây là apex domain, Cloudflare yêu cầu zone thuộc cùng account và nameserver được trỏ Cloudflare.
- **Trước khi chuyển nameserver**, sao lưu ảnh + xuất đầy đủ record DNS A, AAAA, CNAME, MX, SPF, DKIM, DMARC, CAA, TXT, SRV (nếu có), kể cả mail và Zalo-related subdomain; đối chiếu 1–1 trong Cloudflare DNS.
- Chỉ khi có bằng chứng SSL Active và mọi bản ghi email giữ nguyên, mới chuyển NS tại nhà đăng ký (nếu chưa ở Cloudflare). **Không xóa record DNS email**.
- Kiểm tra `www.tracuuhoadon.top` → apex hoặc đúng website (redirect HTTPS tránh vòng lặp), canonical/OG và PWA `sw.js`.
- Kiểm tra đăng nhập Web/Add-on đồng bộ, SePay webhook (chỉ đọc trạng thái đơn test được phép), Team Mode MST cá nhân/nhóm, hóa đơn mua/bán, PDF/Excel/XML, /user /admin /lite /mst /hddt.
- Chưa cắt chuyển GDT Gateway ở bước DNS: Frontend dùng **Supabase Gateway hiện tại**. Gateway Cloudflare là giai đoạn độc lập, chỉ phục vụ Admin pilot/beta được cấp quyền.

## Rollback

- Lưu các bản deploy Cloudflare `tracuuhoadon.pages.dev` đã thành công và thông số DNS cũ.
- Nếu lỗi giao diện/JS, rollback Cloudflare Pages deployment trước; nếu lỗi domain, hoàn nguyên bản ghi DNS/nameserver từ bản sao, cân nhắc thời gian TTL.
- Không xóa GitHub Pages, GitHub CNAME hoặc Supabase Gateway cho đến khi website Cloudflare ổn định qua giai đoạn quan sát.
- Nếu gateway GDT gặp lỗi, giữ Supabase Gateway làm mặc định; không tự thử lại thao tác `authenticate` trên server thứ hai.

## Ngân sách

- Supabase hiện 17 MB DB, 4 tài khoản Auth, phần tải tăng bất thường từ REST kho mật khẩu MST (29.858 GET + 29.856 OPTIONS trong một giờ).
- **Neon không thuộc kiến trúc AutoTax.** Supabase tiếp tục giữ PostgreSQL, Auth, RLS, gói/hạn mức, trừ lượt, Team Mode và SePay. Cloudflare Pages/Worker chỉ giảm tải hosting/gateway; không chuyển database sang Neon.
- Cloudflare Pages static có giới hạn file/build nhưng không tính GDT Worker request cho HTML/CSS/JS tĩnh.
- Worker Free có 100.000 requests/ngày và 10 ms CPU/invocation; muốn 300 khách hàng cần đo thực tế rồi mới mở rollout.
- Giữ budget GitHub Actions $0. Các build Cloudflare Pages và Workers hoạt động riêng.
