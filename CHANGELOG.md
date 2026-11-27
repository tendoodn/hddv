# CHANGELOG

Ghi theo phiên phát triển, mới nhất ở trên. Mỗi mục ghi commit đã kiểm thử trên remote.

## 2026-11-27 — TP Office: scan CCCD/GPKD và PDF đối chiếu (PR #161)

Nhánh `feat/tp-scan-comparison-pdf`. Commit mã đã kiểm thử: `c94cbce15f87f4d33cbd2056f823c8fb2f3917fe`.

### Sửa lỗi
- OpenCV.js chưa từng được triển khai: lệnh build Cloudflare Pages không gọi `prepare-tp-opencv.sh`, nên `/tp/vendor/` không có trong bản build và mọi lượt scan đều chạy JS dự phòng. Thư viện nay được commit vào `docs/tp/vendor/`.
- OpenCV.js 4.12.0 bị CSP `/tp` chặn (`EvalError`, embind dùng `new Function`, CSP không có `unsafe-eval`). Vá 4 hàm sinh mã động bằng closure tương đương (`scripts/patch-tp-opencv.mjs`), **không nới CSP**.
- `loadCv()` cũ treo tab: `Module.then` của OpenCV 4.12 tự trả về chính nó, `Promise.resolve(cv)` lặp vô hạn.
- GPKD dạng PDF tải PDF.js từ `cdn.jsdelivr.net` (bị CSP chặn). Nay dùng PDF.js 4.6.82 tự host.
- Hồ sơ thiếu ảnh khi dùng R2: mã cũ tìm sang kho Supabase. Nay báo "Hồ sơ thiếu …" đúng kho đang dùng; bấm Hủy không còn báo lỗi đỏ.
- Dòng trạng thái hộp thoại không còn kẹt ở "Đang tăng nét…".

### Thêm
- `docs/tp/scan-worker.js`: OpenCV chạy trong Web Worker, tắt sau mỗi phiên (giải phóng toàn bộ bộ nhớ WASM). Nhận diện 4 góc (Canny, findContours, approxPolyDP, khớp đường từng cạnh, kiểm độ phủ mép), nắn phối cảnh về 85,60 × 53,98 mm, tự xác định chiều theo QR đọc được hoặc dải MRZ, đo độ nét, đọc QR (chỉ trả mã băm), dò mẫu `dd/mm/yyyy`, tăng nét ±22 mức chỉ trong vùng ngày, từ chối vùng chạm QR.
- Hộp thoại scan: kéo 4 góc, xem trước/sau, chạm để bật/tắt vùng ngày, khoanh thêm vùng, Xoay 180°, cảnh báo ảnh mờ/ảnh nhỏ, tự bỏ tăng nét nếu QR không còn khớp. GPKD ảnh chụp: nắn phối cảnh, tỷ lệ giấy theo Zhang–He, chốt A4.
- PDF không mất dữ liệu: ảnh nhúng nguyên độ phân giải (Flate), bố cục như `/pdf`, nhãn "Bản đối chiếu - chưa xác nhận", không tự gắn chữ ký.
- `docs/tp/vendor/SHA256SUMS.json` + kiểm tra trong `build.mjs` (sai SHA-256 là dừng build); cache `public, max-age=31536000, immutable` cho `/tp/vendor/*`.
- Kiểm thử: `tests/tp-scanner/` (ảnh CCCD giả lập, server mô phỏng `_headers` Cloudflare, kiểm thử Chromium dưới CSP thật); `tp-office.test.mjs` thêm kiểm tra quyền chéo tài khoản và toàn vẹn thư viện.

### Kiểm thử
- Cục bộ (Chrome 153, CSP production): `tests/tp-scanner/browser.test.mjs` **81/81**; `tp-office.test.mjs` 11/11; `build.test.mjs` 68/68; `cargo test` tp-rust 1/1.
- Cloudflare preview `https://3bd77319.tracuuhoadon.pages.dev/tp/` (commit `c94cbce`) và `https://ff99d24d.tracuuhoadon.pages.dev/tp/` (commit `f439851`): OpenCV khởi động trong worker ~1 s, SHA-256 khớp, cache immutable, CSP không đổi, hộp thoại → PDF 1 trang, 5 ảnh, không JPEG.
- Hồi quy AutoTax: 41 tệp kiểm thử cũ thất bại **giống hệt** trên `main` 4bb811f (lỗi có sẵn, không do thay đổi này).
