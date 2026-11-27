# Prompt Codex — Add-on Cloud "Chọn kỳ", xoá Cloud sau 7 ngày, R138

Bạn là kỹ sư AutoTax. Trước khi làm: đọc bộ nhớ chung `tendoodn/backup` nhánh `ai-memory-sync`, thư mục `ai-sync/` (rules.md, tasks/ADDON-CLOUD-CHOOSE.md, receipt mới nhất của Claude `SESSION-20261127T145012Z-CLOUD-WEB-BEFORE-R138/claude.md`), rồi `AGENTS.md`/README/CHECKPOINT của repo. Ghi receipt claim trước khi sửa. Không dùng GitHub Actions; Web build bằng Cloudflare Pages khi push; Add-on build trong môi trường Codex/ChatGPT; APK qua Vercel. Không push thẳng `main`; mỗi việc một PR.

## Trạng thái đã có (27/11/2026, đã lên production)
- Web/Lite (`tendoodn/hddv` main `c62f03a`): nút "Tra cứu" = tra Thuế trực tiếp; bảng Khoảng thời gian nút "Chọn" = mở ngay hóa đơn đã lưu (IndexedDB + XML khôi phục từ Cloud), 0 lượt Thuế; không còn hộp "Nguồn XML ưu tiên" (Cloud còn hạn → Cloud trước, không có Cloud → bộ nhớ máy).
- Cloud theo TÀI KHOẢN, không giới hạn MST: mọi MST cá nhân đã cấp quyền gói MST được dùng Cloud. Supabase production: `autotax_cloud_private.paid_snapshot` và `public.autotax_cloud_status_v1` (trạng thái active/expired/revoked/never_enrolled/ineligible/grace, có `expiresAt`, `deleteAt`).
- Quy tắc xoá: huỷ quyền MST hoặc xoá MST khỏi danh sách → dữ liệu Cloud của MST đó bị xoá sau 7 ngày kể từ lúc huỷ; cấp lại trong 7 ngày thì giữ. Đã có: bảng `autotax_cloud_private.mst_grace` + trigger trên `public.addon_mst_assignments` (chỉ ghi lịch), `cloudflare/xml-sync/lifecycle-policy.mjs` đã sửa theo quy tắc. **Chưa có tác vụ xoá thật.**
- Add-on (`tendoodn/tax` PR #79): nút "Tìm kiếm" → "Tra cứu". Chưa đóng gói.

## Việc 1 — Tác vụ xoá Cloud sau 7 ngày (server, làm trước, có kiểm thử staging)
1. RPC chỉ dành service role: lấy danh sách đến hạn `mst_grace` (`delete_at<=now() and purged_at is null`) kèm kiểm tra lại MST vẫn chưa được cấp quyền; RPC đánh dấu `purged_at` sau khi xoá xong.
2. Worker có cron (staging trước): với mỗi (user, mst) đến hạn → tìm vault cá nhân trong D1 (`cloud_grants` subject+mst), đặt `vaults.enabled=0`, xoá object R2 theo vault/mst có giới hạn mỗi lượt, cập nhật D1 (revisions/index/allocated_bytes), rồi đánh dấu `purged_at`. Idempotent, có log, không bao giờ xoá vault của MST đã được cấp lại.
3. Áp D1 `007-vault-lifecycle.sql` cho production nếu dùng bảng lifecycle; giữ các trigger khoá truy cập.
4. Nghiệm thu: staging với fixture — huỷ quyền → sau 7 ngày (giả lập thời gian) dữ liệu bị xoá; cấp lại trong 7 ngày → giữ; xoá MST khỏi danh sách → 7 ngày. Chủ dự án duyệt trước khi bật cron production (xoá không hoàn tác).

## Việc 2 — Add-on "Chọn kỳ" đọc Cloud (không hỗ trợ bộ nhớ cục bộ)
Điều kiện tiên quyết (server):
- Production chưa có chỉ mục theo ngày: D1 production thiếu `010-issue-date-index.sql` (`vault_issue_dates`), Pages `functions/api/cloud-xml.js` và Worker đang khoá `view=catalog` ở production. Cần: áp 010 production, backfill ngày lập cho revision cũ (đọc XML phía server, có giới hạn), mở `catalog` cho production sau kiểm thử.
- Pages function đang từ chối mọi `Origin` khác trang (`origin_not_allowed`). Cho phép đúng origin `chrome-extension://<ID Add-on>` (tính từ `key` trong `official/manifest.json`), chỉ cho GET catalog/manifest/xml, vẫn bắt buộc Bearer Supabase.
Add-on (`tendoodn/tax`, `official/`):
- Thêm nút "Chọn" cạnh ô ngày/preset: nếu `autotax_cloud_status_v1([mst])` = active → gọi catalog theo kỳ, hiện danh sách hóa đơn đã lưu (khử trùng, ghi rõ "Hóa đơn đã lưu trên Cloud", có thể chưa đủ kỳ), 0 lượt Thuế, không cần mật khẩu/CAPTCHA. Không có Cloud → báo "Cần gói Cloud để mở hóa đơn đã lưu; bấm Tra cứu để lấy từ Thuế".
- Không hộp chọn nguồn XML. Cloud còn hạn → đọc XML Cloud trước khi gọi Thuế (giống Web `primeInvoiceXml/loadDetails`).
- Nhãn trạng thái Cloud theo MST như Web (`docs/web/query-controls-v1.js` `cloudLabel`), gồm "Đã huỷ quyền: tự xoá Cloud ngày …".
- Giữ quy tắc PDF (PDF gốc trước, PDF dựng khi thiếu, không PDF CQT, mỗi hóa đơn 1 file trong ZIP) và điều kiện phát hành theo checkpoint tax. Đóng gói chỉ khi được duyệt: phiên bản, SHA nguồn, SHA-256, link Google Drive.

## Việc 3 — R138 (Web)
Theo `tendoodn/hddv` `reports/codex-prompt-r138.md` (PR #163, nhánh `audit/r138-web-perf-ui`). Lưu ý đã thay đổi từ đó: gói 0 làm trên main mới (query-controls đã đổi), Cloud nay theo tài khoản.

## Cuối phiên (bắt buộc)
CHECKPOINT.md + CHANGELOG.md (việc đã làm, vướng, bước tiếp), kết quả test, link check Cloudflare/Vercel, SHA đã kiểm thử và commit xác nhận trên remote, link preview Web; gói cài (nếu được phép) kèm phiên bản, SHA-256, link tải hoặc lý do chưa đóng gói; receipt trong `ai-sync/receipts/`.
