# CHECKPOINT — tendoodn/hddv (AutoTax Web)

Cập nhật: 27/11/2026 — phiên **R138-AUDIT** (Claude). Phiên kiểm toán, **không sửa mã chạy**.

## Trạng thái hiện tại
- Production `tracuuhoadon.top` = `main` R137 `4bb811f5e53d4d9f4b66babd78521539962d1a6b` (sw.js `autotax-root-static-v251-r137` khớp).
- Phát hành: vẫn **NO-GO** theo README cho đến khi có kiểm thử thiết bị thật.

## Phiên R138-AUDIT đã làm
- Đọc mã `/`, `/lite/`, `/gioi-thieu/` (+ `/signin` làm mốc), SQL/Edge Functions trong repo, mã dùng chung với `tendoodn/tax`.
- Kiểm thử giao diện 6 khổ (1440, 1280, 768, 390, 360, PWA 390 standalone) trên bản build production cục bộ; đối chiếu trang thật bằng Chrome.
- Đo tốc độ (request, dung lượng, script/style/layout ở CPU ×4).
- Báo cáo: `reports/audit-r138-20261127.md`. Prompt cho Codex: `reports/codex-prompt-r138.md`.
- Thêm công cụ kiểm thử: `tools/qa/ui-audit.mjs`, `tools/qa/perf-probe.mjs`, `tools/qa/serve.py`.
- Ngoài phạm vi theo yêu cầu: `/tp`, `/baogia`, `/mst`, `/pdf`, `/k`, `/hddt`.

## Kết quả kiểm thử (SHA đã kiểm: `4bb811f`)
| Lệnh | Kết quả |
|---|---|
| `node --test cloudflare/pages/build.test.mjs` | 68/68 pass |
| `node cloudflare/pages/build.mjs --mode=production` | OK (252 file, 8,13 MB) |
| Toàn bộ test (`cloudflare/pages`, `tests`, `scripts`) | 150 pass / 79 fail / 7 cancelled trên 236 |
| `tools/qa/ui-audit.mjs` (4 route × 6 khổ) | 2 lỗi JS, 5 lỗi chèn lấp/cắt chữ — chi tiết báo cáo mục 3 |
| `tools/qa/perf-probe.mjs` CPU ×4 | `/` script 199 ms, style 282 ms, tổng 1.376 ms; `/lite/` 1.128 ms; `/gioi-thieu/` 1.056 ms |

## CI/CD
- Cloudflare Pages cho `4bb811f`: success — https://github.com/tendoodn/hddv/runs/140020497344 — preview https://5b0c2dfa.tracuuhoadon.pages.dev
- GitHub Actions: **bị chặn do thanh toán tài khoản** ("recent account payments have failed or your spending limit needs to be increased").
- Vercel `autotax-apk-build`, `autotax-pdf-offline-downloads`: failure (build-rate-limit).

## Đóng gói
- Không đóng gói trong phiên này: không đổi mã Web/APK. APK không build được vì GitHub Actions bị chặn và Vercel bị giới hạn.
- Web: preview nhánh của phiên này ghi ở mục "Commit đã xác nhận trên remote" sau khi Cloudflare build xong.

## Còn vướng
1. Thanh toán GitHub Actions (cả hddv và tax) — CI không chạy.
2. Chưa đọc được Supabase thật `lggtdlxztweyyzdcjkbg` (tài khoản Supabase nối với phiên không chứa dự án này) → chưa chạy advisors.
3. 79 test cũ fail; `build.mjs` có 168 assert ghim chuỗi CSS, cản việc gộp CSS.
4. Lỗi giao diện chỉ thấy trên bản build cục bộ (font hệ thống) cần xác nhận trên máy thật: cắt chữ "Tải Extension Chrome".

## Bước tiếp theo
- Codex chạy `reports/codex-prompt-r138.md` theo thứ tự gói 1 → 9 trên nhánh riêng, PR draft.
- Chủ dự án: xử lý thanh toán GitHub Actions; nối tài khoản Supabase có dự án AutoTax; chọn bản bộ cảnh chuẩn cho `/gioi-thieu` và `/signin` (gói 7).

## Commit đã xác nhận trên remote
- Nhánh `audit/r138-web-perf-ui`: `26a5aaf610a2a1881a1f4e644cef5f2ad7b9aad2` (xác nhận bằng `git ls-remote` lúc 07:39 ngày 27/11/2026, giờ Việt Nam). Commit kế tiếp chỉ bổ sung mục này.
- `main` không đổi: `4bb811f`.
- Preview Cloudflare của `26a5aaf`: deployment `82396ea4-7e7e-44ad-8077-06c9267ff880`, check run https://github.com/tendoodn/hddv/runs/140241728928 — **vẫn "Build in progress" sau ~17 phút** (07:39 → 07:56). Khi xong, link dự kiến: https://82396ea4.tracuuhoadon.pages.dev và https://audit-r138-web-perf-ui.tracuuhoadon.pages.dev. Nhánh này không đổi file trong `docs/` nên nội dung preview giống production R137.
