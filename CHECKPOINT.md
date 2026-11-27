# CHECKPOINT — tendoodn/hddv (AutoTax Web)

Cập nhật: 27/11/2026 20:40 — phiên **R138-AUDIT** (Claude), lượt 2 sau quyết định của chủ dự án. Phiên kiểm toán, **không sửa mã chạy**.

## Trạng thái hiện tại
- Kiểm toán trên `main` R137 `4bb811f` (production sw.js `autotax-root-static-v251-r137` khớp lúc kiểm). Đến 20:40 `main` đã lên `976ff2f` (chỉ commit TP, ngoài phạm vi).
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
- Dự án **không dùng GitHub Actions** (chủ dự án xác nhận): Web qua Cloudflare Pages, Add-on build trong môi trường Codex/ChatGPT, APK qua Vercel.
- Vercel `autotax-apk-build`, `autotax-pdf-offline-downloads` trên commit nhánh: failure (build-rate-limit) — nhánh này không đổi mã APK.

## Đóng gói
- Không đóng gói trong phiên này: phiên chỉ kiểm toán, không đổi mã Web/Add-on/APK nên không có bản cài mới.
- Web: preview nhánh của phiên này ghi ở mục "Commit đã xác nhận trên remote" sau khi Cloudflare build xong.

## Còn vướng
1. Supabase thật đã nối lại và đã chạy advisors: 9 khóa ngoại thiếu index, 12 index chưa dùng, leaked-password protection đang tắt (chủ dự án bật trong Dashboard Auth).
2. Chưa đọc được bộ nhớ chung `tendoodn/backup` (`ai-memory-sync/ai-sync/`): repo này chưa được gắn vào phiên Claude, yêu cầu truy cập bị từ chối → chưa ghi receipt.
3. 79 test cũ fail; `build.mjs` có 168 assert ghim chuỗi CSS, cản việc gộp CSS.
4. Lỗi giao diện chỉ thấy trên bản build cục bộ (font hệ thống) cần xác nhận trên máy thật: cắt chữ "Tải Extension Chrome".

## Bước tiếp theo
- Codex chạy `reports/codex-prompt-r138.md` theo thứ tự gói 0 → 9 trên nhánh riêng, PR draft.
- Quyết định đã chốt (27/11): giữ `/signin`; `/gioi-thieu` = `/signin` bỏ phần đăng nhập (gói 7). Quy tắc mới "Tạo nhanh hồ sơ" MST: cột Kích hoạt để trống = không cấp; chỉ cấp tối đa số MST đã mua theo thứ tự dòng, phần vượt vẫn tạo hồ sơ nhưng không cấp; MST chưa cấp sẽ được hỏi cấp quyền khi đăng nhập (gói 0).

## Commit đã xác nhận trên remote
- Lượt 2: commit cập nhật tài liệu theo quyết định 27/11 tối — SHA ghi trong PR #163 và CHANGELOG lượt sau (commit không thể tự chứa SHA của chính nó).
- Nhánh `audit/r138-web-perf-ui`: `26a5aaf610a2a1881a1f4e644cef5f2ad7b9aad2` (xác nhận bằng `git ls-remote` lúc 07:39 ngày 27/11/2026, giờ Việt Nam). Commit kế tiếp chỉ bổ sung mục này.
- `main` không đổi: `4bb811f`.
- Preview Cloudflare của `e813b34`: **success** — https://audit-r138-web-perf-ui.tracuuhoadon.pages.dev (bản cố định https://b1b3424e.tracuuhoadon.pages.dev). Lần ghi trước, preview của `26a5aaf`: deployment `82396ea4-7e7e-44ad-8077-06c9267ff880`, check run https://github.com/tendoodn/hddv/runs/140241728928 — **vẫn "Build in progress" sau ~17 phút** (07:39 → 07:56). Khi xong, link dự kiến: https://82396ea4.tracuuhoadon.pages.dev và https://audit-r138-web-perf-ui.tracuuhoadon.pages.dev. Nhánh này không đổi file trong `docs/` nên nội dung preview giống production R137.
