# PROMPT BÀN GIAO — CLOUD-WORKER-DEPLOY (ChatGPT / Claude / Codex) — cập nhật 28/11/2026 bởi Claude

Đọc và ghi shared memory `tendoodn/backup`, branch `ai-memory-sync`, `ai-sync/` (rules.md, tasks/CLOUD-WORKER-DEPLOY.md, receipts/CLOUD-WORKER-DEPLOY/). Kiểm tra main HEAD, git status, CHECKPOINT trước khi sửa; không force push, không ghi bí mật/dữ liệu hóa đơn vào Git.

## Đã xong — không làm lại
- PR #182 (ChatGPT: giới hạn 100 biến D1) + phần Claude 28/11 đã gộp vào main (xem CHECKPOINT 28/11). Thêm:
  - Supabase staging + production: migration `20261128090000_autotax_cloud_purge_claim_v2` — cột `claim_id/claimed_at/fenced_at`, khoá advisory chung giữa trigger cấp quyền và claim, RPC `autotax_cloud_claim_purges_v2`, `autotax_cloud_fence_purge_v2`, `autotax_cloud_mark_purged_v2` (chỉ service_role); v1 đã thu hồi quyền service_role. Kiểm trên staging bằng giao dịch rollback: cấp lại trước claim → huỷ xoá; cấp lại sau claim → vẫn xoá; claim không lấy lại trong 2 giờ, quá 2 giờ lấy lại và giữ `fenced_at`; mark trước fence / sai claim → null; anon/authenticated không gọi được.
  - Worker `purge.mjs` giao thức v2: lần chạy 1 chỉ fence D1 (vault tắt, grant tắt → grant Worker từ chối mọi thao tác) rồi `fence_purge_v2`; lần sau, ≥15 phút sau fence, xoá objects theo D1 (≤96 khoá/lô), rồi mọi khoá R2 dưới tiền tố `vault/mst/` (file mồ côi), rồi vault; cuối cùng `mark_purged_v2` đúng claim. fence/mark trả khác `true` → dừng có lỗi.
  - Meta: Worker nhận tối đa 40 mục/lần, web gửi lô 40 (D1 gói free 50 truy vấn/lần gọi).
  - Cron mẫu đổi thành mỗi giờ `17 * * * *` (để bước fence → xoá không phải chờ 1 ngày).
- Test tại main (Node 22): `node --experimental-transform-types --test --experimental-test-isolation=none cloudflare/xml-sync/{worker,validator,policy,grant,budget,resource-budget,shared-grants,lifecycle-policy}.test.mjs` → 88/88; Pages + browser cloud → 131/131.
- Staging Worker đang chạy bản trước (deployment `fa0433f6…`, chưa có purge v2 / bản sửa bind). Production Worker chưa đổi.

## Việc tiếp theo (theo thứ tự)
1. Deploy `autotax-xml-sync-staging` từ main mới. Giữ binding và vars đang có (CLOUD_ENABLED/eligibility/catalog/meta = staging-approved, purge = disabled), cron `17 * * * *`.
2. Nghiệm thu staging bằng MST giả: upload XML → `POST /v1/meta` (≤40) → manifest/catalog có `taxStatus/signedDay`. Cần phiên đăng nhập staging do chủ dự án cấp.
3. Purge staging: chủ dự án đặt `SUPABASE_SERVICE_ROLE_KEY` (staging) bằng `wrangler secret put` hoặc dashboard — không chép vào Git/chat. Bật `CLOUD_PURGE_ENABLED=staging-approved`, tạo dòng `mst_grace` giả đã quá hạn cho MST giả, chạy cron 2 lần (cách ≥15 phút) → kiểm R2/D1/vault sạch và `purged_at` có giá trị.
4. Production deploy `autotax-xml-sync-production` (account `a7f32d083f6d79e12e48bad0c74fb66f`, D1 `7db035a8-c628-4219-b7b5-0602c2ee448a`): **CLOUD_ENABLED phải là production-approved** (file mẫu ghi disabled), CLOUD_XML_CATALOG_ENABLED / CLOUD_XML_META_ENABLED = production-approved, CLOUD_PURGE_ENABLED = disabled. Sau đó chạy cron 1 lần, kiểm `SELECT COUNT(*) FROM revisions WHERE issue_day IS NULL` = 0; kiểm "Chọn"/"Tra cứu" trên tracuuhoadon.top.
5. Bật purge production chỉ khi chủ dự án duyệt riêng sau bước 3.
6. R138: `reports/codex-prompt-r138.md` nằm trên nhánh `audit/r138-web-perf-ui` (PR #163), chưa ở main — gộp nhánh đó trước rồi làm gói 0–9.
7. Cuối phiên: CHECKPOINT.md + CHANGELOG.md, SHA đã test, HEAD remote, deployment id, receipt + cập nhật prompt này trong ai-sync.
