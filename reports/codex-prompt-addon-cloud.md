# Prompt Codex — Cloud phía máy chủ (xoá 7 ngày, catalog theo kỳ, lưu trạng thái hóa đơn) + R138

Bạn là kỹ sư AutoTax. Trước khi làm: đọc bộ nhớ chung `tendoodn/backup` nhánh `ai-memory-sync`, thư mục `ai-sync/` (rules.md, tasks/ADDON-CLOUD-CHOOSE.md, receipt mới nhất của Claude), rồi `AGENTS.md`/README/CHECKPOINT. Ghi receipt claim trước khi sửa. Không dùng GitHub Actions; Web build bằng Cloudflare Pages khi push; Add-on build trong môi trường Codex/ChatGPT; APK qua Vercel. Không push thẳng `main`; mỗi việc một PR; làm staging trước production.

**Chủ dự án quyết định 27/11 23:05: TẠM BỎ việc đưa luồng Cloud lên Add-on.** Add-on chỉ đổi nút "Tra cứu" (tax PR #79), không thêm Cloud.

## Trạng thái đã có (production, hddv main `113d0ca`)
- Web/Lite: "Tra cứu" = tra Thuế; "Chọn" = mở ngay hóa đơn đã lưu (máy + Cloud), 0 lượt Thuế; không còn hộp nguồn XML.
- Cloud theo tài khoản, không giới hạn MST (mọi MST cá nhân đã cấp quyền gói MST). Supabase: `autotax_cloud_private.paid_snapshot`, `public.autotax_cloud_status_v1` (active/expired/revoked/never_enrolled/ineligible/grace + expiresAt/deleteAt).
- Huỷ quyền hoặc xoá MST → xoá dữ liệu Cloud của MST đó sau 7 ngày; cấp lại trong 7 ngày thì giữ. Đã GHI LỊCH (`autotax_cloud_private.mst_grace` + trigger); chưa xoá thật.
- Hàng chỉ có XML: ngày ký đọc từ XML, trạng thái lấy từ danh sách đã lưu nếu có; biểu tượng ☁ khi XML lấy từ Cloud.
- "Chọn" thêm dòng "chưa đồng bộ" (chỉ ký hiệu + số) từ catalog Cloud theo kỳ — **production đang tắt catalog** nên chưa hiện.
- "Đồng bộ": tải lại từ Thuế và ghi đè XML Cloud nếu XML mới có dữ liệu >= bản cũ (Pages chỉ chuyển revision khi `replace=1`).

## Việc 1 — Tác vụ xoá Cloud sau 7 ngày (cần chủ dự án duyệt trước khi bật production)
1. RPC chỉ service role: lấy `mst_grace` đến hạn (`delete_at<=now() and purged_at is null`), kiểm tra lại MST vẫn chưa được cấp quyền; RPC đánh dấu `purged_at`.
2. Worker cron (staging trước): tìm vault cá nhân (D1 `cloud_grants` subject+mst) → `vaults.enabled=0` → xoá object R2 có giới hạn mỗi lượt → cập nhật D1 → đánh dấu `purged_at`. Idempotent, có log, không xoá MST đã được cấp lại.
3. Nghiệm thu staging bằng fixture (huỷ quyền / cấp lại trong 7 ngày / xoá khỏi danh sách).

## Việc 2 — Bật catalog theo kỳ ở production (cho dòng "chưa đồng bộ")
- Áp `cloudflare/xml-sync/010-issue-date-index.sql` cho D1 production, backfill `issue_day` cho revision cũ (đọc XML phía server, có giới hạn), mở `catalog` cho production trong Worker (`catalogEnabled`) và Pages (`functions/api/cloud-xml.js` đang trả `cloud_catalog_disabled` khi production). Kiểm thử staging trước.

## Việc 3 — Cloud lưu trạng thái hóa đơn (tthai) và ngày ký
- XML không chứa trạng thái hóa đơn. Thêm metadata cho mỗi revision trong D1 (vd. `tax_status`, `tax_status_at`, `signed_day`), Worker nhận khi tải lên (header hoặc endpoint riêng, chỉ từ phiên có Tax list đã xác minh), trả trong catalog/manifest; client Web ghi khi Tra cứu và dùng khi "Chọn". Không lưu dữ liệu nhận diện ngoài phạm vi cần thiết.

## Việc 4 — R138 (Web)
Theo `reports/codex-prompt-r138.md` (PR #163). Gói 0 làm trên main mới; Cloud nay theo tài khoản.

## Cuối phiên (bắt buộc)
CHECKPOINT.md + CHANGELOG.md, kết quả test, link check Cloudflare/Vercel, SHA đã kiểm thử và commit xác nhận trên remote, link preview Web; gói cài (nếu được phép) kèm phiên bản, SHA-256, link tải hoặc lý do chưa đóng gói; receipt trong `ai-sync/receipts/`.
