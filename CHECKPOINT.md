# CHECKPOINT

Cập nhật cuối mỗi phiên phát triển: đã làm gì, đang vướng gì, bước tiếp theo, kết quả kiểm thử và commit đã xác nhận trên remote.

## Phiên 2026-11-27 — TP scanner CCCD/GPKD + PDF đối chiếu (PR #161)

### Trạng thái
| Mục | Giá trị |
|---|---|
| Nhánh | `feat/tp-scan-comparison-pdf` |
| Commit mã đã kiểm thử (đã có trên remote) | `c94cbce15f87f4d33cbd2056f823c8fb2f3917fe` |
| PR | https://github.com/tendoodn/hddv/pull/161 |
| Preview Cloudflare (commit c94cbce) | https://3bd77319.tracuuhoadon.pages.dev/tp/ |
| Preview theo nhánh | https://feat-tp-scan-comparison-pdf.tracuuhoadon.pages.dev/tp/ |
| Production | https://tracuuhoadon.top/tp — xem mục "Nghiệm thu production" bên dưới |

### Đã làm
Xem chi tiết trong `CHANGELOG.md` (mục 2026-11-27). Tóm tắt: OpenCV.js 4.12.0 và PDF.js 4.6.82 tự host, khóa SHA-256, chạy được dưới CSP `/tp` không nới lỏng; scanner trong Web Worker; hộp thoại kéo góc / trước-sau / vùng ngày / QR; PDF đối chiếu không mất dữ liệu theo bố cục `/pdf`.

### Kết quả kiểm thử
| Bộ kiểm thử | Môi trường | Kết quả |
|---|---|---|
| `tests/tp-scanner/browser.test.mjs` | Chrome 153 cục bộ, `_headers` Cloudflare mô phỏng, CSP production | 81/81 |
| `cloudflare/pages/tp-office.test.mjs` | Node 22 | 11/11 (gồm CTV không đọc được hồ sơ người khác → 403) |
| `cloudflare/pages/build.test.mjs` | Node 22 | 68/68 |
| `cargo test` (tp-rust) | Rust 1.97 | 1/1 |
| `bash scripts/prepare-tp-opencv.sh --verify` | git tag upstream | Khớp byte |
| Preview Cloudflare thật (Chrome người dùng) | `3bd77319` / `ff99d24d` | OpenCV init ~1 s, SHA-256 khớp, cache immutable, PDF 1 trang 5 ảnh |
| Hồi quy AutoTax (53 tệp kiểm thử cũ) | so với `main` 4bb811f | 41 tệp lỗi có sẵn, giống hệt trước khi sửa |

Các trường hợp đã phủ: CCCD ngang, dọc 90°/270°, ngược 180°, chụp xéo, ánh sáng lệch, chụp xa + mờ (sai số 4 góc 0,8–4,7 px); tỷ lệ thẻ; QR đọc được và khớp trước/sau và từ ảnh trong PDF; pixel ngoài vùng ngày không đổi; bộ nhớ WASM không tăng sau 15 lượt; GPKD PDF 3 trang → 6 trang; GPKD ảnh chụp → giữ tỷ lệ A4; hồ sơ thiếu ảnh; điện thoại (giả lập Pixel 7).

### CI/CD
- Hệ thống build: Cloudflare Pages (môi trường build độc lập), không dùng GitHub Actions.
- GitHub Actions `qa` và `browser` báo FAIL vì **không được khởi chạy** (GitHub: "recent account payments have failed or your spending limit needs to be increased"), ví dụ https://github.com/tendoodn/hddv/actions/runs/45913588627 và https://github.com/tendoodn/hddv/actions/runs/45913588615. Kết quả tương đương được chạy cục bộ ở bảng trên.
- Vercel `autotax-apk-build`: giới hạn số lần build của gói Vercel, không liên quan TP.

### Tài khoản ptflorist68@gmail.com (báo lỗi "không up/tạo hồ sơ được")
- 2026-11-27 06:55 (+07): **không tái hiện** trên production. Tạo hồ sơ QA giả `KHACH THU QA CLAUDE` (MST giả 0100000099) kèm 3 ảnh: `POST tp_records` 201, R2 `PUT` ×3 → 204, `GET` lại → 200. App báo "Đã gửi hồ sơ chờ đấu nối". Hồ sơ nằm trong nhóm "TP Office QA - dữ liệu giả", có thể xóa.
- Cần thêm: thông báo lỗi chính xác, thiết bị/trình duyệt, loại và dung lượng ảnh (ảnh >10 MB hoặc HEIC sẽ bị từ chối theo thiết kế).
- Supabase MCP của phiên không có quyền vào dự án TP `qzqpsnbdyyginlplhacd` nên chưa đọc được log phía Supabase.

### Đang vướng / giới hạn
- Chưa thử ảnh CCCD thật và Safari iPhone; mới thử ảnh giả lập và giả lập điện thoại.
- Vùng ngày tìm theo hình dạng `dd/mm/yyyy`, không phải OCR; OCR thật cần Tesseract.js + dữ liệu tiếng Việt (thêm vài MB) — chờ quyết định.
- `/tp` không có manifest/service worker nên không cài được như PWA riêng.
- Repo nặng thêm ~14 MB thư viện tự host (tải một lần, sau đó dùng cache).

### Bước tiếp theo
1. Merge PR #161 vào `main`, chờ Cloudflare deploy production, nghiệm thu nút **CCCD | GPKD** bằng hồ sơ QA và PDF xuất thực tế.
2. Thử với 2–3 ảnh CCCD thật (có đồng ý của chủ thẻ) trên điện thoại Android và iPhone.
3. Quyết định có thêm OCR thật hay không.
4. Xử lý thanh toán GitHub nếu muốn bật lại GitHub Actions.

### Đóng gói / bản tải
- Hạng mục là Web, không có bộ cài. Bản chạy thử: link preview Cloudflare ở bảng trạng thái.
