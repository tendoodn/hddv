# CHANGELOG

Ghi theo phiên phát triển, mới nhất ở trên. Mỗi mục ghi commit đã kiểm thử trên remote.

## 2026-11-28 10:20 — R138 gói 8 (phần đồng bộ) + bàn giao Add-on cho Codex (Claude)

- `tax` PR #80 → main `7e68581`: `sync-runtime-core --write` đưa `tax/docs` về đúng bản `official/`; `--check` PASS. Còn lệch phiên bản (manifest 1.3.0.3 vs version.json/README 1.3.0.1) → chốt khi phát hành.
- Prompt bàn giao: `reports/codex-prompt-addon-official.md` (cũng ở `ai-sync/tasks/ADDON-OFFICIAL.md`): chốt phạm vi PR #72–#79 và số phiên bản (hỏi chủ dự án 1 lần), nạp lười side panel (32 script ≈ 967 KB), đồng bộ hành vi Web 28/11 không gồm Cloud, kiểm thử Chrome thật, đóng gói ZIP/CRX + SHA-256 + link Drive, rồi 42 test cũ của gói 6.

## 2026-11-28 10:00 — R138 gói 6 (phần CSS) (Claude)

- Bỏ 2 mẫu `:has()` phạm vi rộng (trình duyệt phải kiểm lại cả trang mỗi khi DOM đổi): `body:has(#liteResults)` (19 chỗ, `autotax-ui-v1249.css`) → `html.at-lite-workspace-theme body`; `#results:has(#atLedgerTable)` (2 chỗ, `invoice-ledger-v1.css`) → `html:not(.at-lite-workspace-theme) #results`. Phạm vi áp dụng không đổi (`#liteResults` luôn được tạo trên `/lite/`, bảng sổ chỉ có trên `/`).
- Đo: 2.000 hóa đơn 0,51–0,56 s, tác vụ dài nhất 73–94 ms (trước 70–98 ms) → không đổi đo được do bảng phân trang; số đo CPU×4 lúc mở trang dao động ±20% giữa các lần.
- Không gộp 27 file CSS (2.403 rule, 4.510 `!important`): cần so ảnh từng nhóm selector ở 6 khổ, rủi ro đổi giao diện; giao Codex nếu cần.
- Test cũ: `cloudflare/pages/*.test.mjs` 284 test, 42 lỗi có sẵn (không thêm lỗi mới). Phần lớn ghim số phiên bản/chuỗi CSS của bản cũ hoặc thiết kế đã thay (Zalo ở mép trên, SHA logo v13…). Danh sách giao Codex chuyển sang kiểm hành vi hoặc xóa có lý do.
- Token `autotax-ui-v1249.css`, `invoice-ledger-v1.css` → `20261128-r138f`; SW v278/v270.

## 2026-11-28 09:40 — Logo nhẹ hơn (Claude)

- Chủ dự án cho phép giảm dung lượng logo, miễn không vẽ lại/vỡ ảnh. Tạo `autotax-{logo,favicon}-browser-{light,dark}-v14.png` bằng thu nhỏ Lanczos từ v13 (logo 2274×503 → 1000×221, ~250 KB → ~80 KB; favicon 577×503 → 240×209, ~60 KB → ~19 KB). RAM khi hiển thị mỗi logo ~4,6 MB → ~0,9 MB.
- `/`, `/lite/`, `account-embedded.html`, `brand-browser-v13.js` (script đổi logo theo giao diện sáng/tối) và SW dùng v14; giữ v13 gốc cho og:image/twitter, `/signin`, `/gioi-thieu` và danh sách bắt buộc của build. SW v277/v269.

## 2026-11-28 09:25 — R138 gói 9: chỉ mục khóa ngoại Supabase (Claude)

- `supabase/migrations/20261128100000_r138_fk_indexes.sql`: 9 chỉ mục cho khóa ngoại thiếu chỉ mục (chat_messages_v1.recipient, sepay_one_time_trial_v204.user_id, các bảng tendoo_*_v125/v126/v127). Chỉ thêm, bảng không có ở môi trường nào thì bỏ qua; hoàn tác bằng `drop index if exists`.
- Áp staging (`vzunqerkttcctnxzmfot`, 7/9 bảng có) → advisor không còn `unindexed_foreign_keys` → áp production (`lggtdlxztweyyzdcjkbg`): còn 0 khóa ngoại thiếu chỉ mục.
- Không xóa chỉ mục "chưa dùng" (INFO) và không xóa Edge Function trùng: cần chắc chắn trước khi xóa.
- Việc của chủ dự án: bật "Leaked password protection" trong Supabase Dashboard → Authentication.

## 2026-11-28 09:10 — R138 gói 5 (thu gọn) + gói 7; hộp thoại đăng nhập (Claude)

- Hộp thoại tài khoản trên `/`: đã kiểm với phiên đăng nhập giả — bấm ra ngoài hoặc Esc không đóng (`webLoginDialog`, `webSignupDialog`), nhờ chặn ở `document` (gói 3). Lần kiểm trước sai vì trang chưa đăng nhập bị chuyển sang `/signin`. Trên `/signin`, khung đăng nhập là khung cố định (không phải hộp nổi) nên không đóng được.
- Gói 5 (thu gọn, ưu tiên nhẹ máy): bỏ 2 ảnh demo PDF của `/signin` (~885 KB) khỏi bộ lưu sẵn của service worker trang chính (SW v276). Không gộp file/đổi cache dài hạn: SW đã lưu sẵn file, HTTP/2 tải song song, ích lợi RAM gần như không có mà rủi ro cao (thứ tự script, 168 kiểm tra chuỗi trong build). Logo 2274×503 px (~4,6 MB RAM mỗi ảnh khi hiển thị) có thể thu nhỏ nhưng trái quy tắc "giữ nguyên byte logo gốc" → chờ chủ dự án quyết.
- Gói 7: `/gioi-thieu` = `/signin` bỏ phần đăng nhập, sinh bằng `scripts/gen-gioi-thieu.mjs` (thay khung đăng nhập bằng thẻ "Bắt đầu với AutoTax" + nút Đăng nhập → `/signin/`; bỏ supabase-js, account-flow, auth-extension-bridge, mst-sync, signin-auth-v1, v4-auth-fixed-height). `--check` báo khi bản sinh cũ. Build kiểm: có dấu GENERATED, có link `/signin/`, không nạp auth. HTML 380 KB → 234 KB; `ui-audit` `/gioi-thieu/` 6 khổ: overlaps 0 (trước 3–8), clipped 0, lỗi 0. CPU ×4 tổng 1.299 → 1.907 ms vì cảnh `/signin` nặng hơn bản cũ (theo quyết định dùng chung cảnh).

## 2026-11-28 08:40 — R138 gói 4: nạp lười bộ PDF (Claude)

- 9 file bộ PDF / tra nhà phát hành (~630 KB: `pdf.js`, `issuer-reference-provider-registry.js`, `issuer-reference-core.js`, `issuer-standalone.js`, `issuer-archive.js`, `vinvoice-bridge.js`, `pdf-preview-v120a.js`, `pdf-source.js`, `issuer-pdf.js`) không còn nạp lúc mở `/` và `/lite/`. `web/pdf-stack-v1.js` nạp đúng thứ tự cũ khi: bấm Xem PDF (`WebPdfPreview`), PDF gốc (`IssuerPdf`), xuất PDF/ZIP (`AutoTaxHeavy.ensureExport`); và tự nạp sẵn khi trang rảnh (2,5 s sau load).
- Không đổi byte mẫu PDF, quy tắc PDF gốc → PDF dựng, không PDF CQT.
- Kiểm (`tools/qa/pdf-lazy-e2e.mjs`): JS tải trong 2 s đầu 1.190 KB → 594 KB; bấm Xem trước khi bộ PDF nạp → mở đúng PDF dựng; `ensureExport('pdf')` → `WebPdfExport.create/one` sẵn sàng; lỗi console `setItem` có sẵn ở bản cũ (do bản giả Supabase của test). Tests 136/136.
- Chưa làm trong gói 4: tự lưu supabase-js cùng origin (để gói 5).

## 2026-11-28 08:15 — Ô ngày mở lịch khi bấm (Claude)

- Hộp "Khoảng thời gian": bấm vào bất kỳ chỗ nào trên ô Từ ngày / Đến ngày là mở lịch chọn ngày của trình duyệt (`showPicker`), không cần gõ tay; vẫn gõ được như cũ. Kiểm: bấm 2 ô gọi lịch đúng ô, 0 lỗi. Cache `query-controls-v1.js` → `20261128-datepick`, SW v274/v267.

## 2026-11-28 08:10 — Hiện dần hóa đơn đã lưu; hạn mức Cloud 1 GB theo tài khoản (Claude)

- Đổi MST / chọn kỳ: hóa đơn đã lưu hiện ngay khi đọc được (danh sách trước, rồi hóa đơn chỉ có XML theo lô, tối đa 4 lần/giây), dòng báo "Hóa đơn đã lưu: đang đọc… N hóa đơn". Đo 2.000 hóa đơn (`tools/qa/saved-period-progressive-perf.mjs`): hiện dần 482–534 ms, đọc hết rồi hiện 523–527 ms; tác vụ dài nhất 70–81 ms so với 80–98 ms → không chậm hơn.
- Hạn mức Cloud: 1 GB là của cả tài khoản AutoTax (mọi MST cộng lại). D1 `013-account-quota.sql`: bảng `cloud_account_limits` (1.000.000.000 byte, đổi được khi mở gói lớn hơn) + trigger `object_account_quota` khi giữ chỗ object mới (file trùng không tính 2 lần); vượt → Worker trả `cloud_quota`. Đã áp staging + production qua MCP (không cần deploy Worker). Tài khoản dùng nhiều nhất hiện 147.405 byte. Test Worker 89/89 (thêm ca 2 MST cùng tài khoản).
- Cache `web.js`/`invoice-cache-v120.js` → `20261128-progressive`; SW v273/v266.

## 2026-11-28 08:20 — R138 gói 3: bớt việc thừa trên luồng chính (Claude)

- `dialog-lock-v122.js`: bỏ MutationObserver quét toàn trang mỗi lần DOM đổi → bắt `cancel`/`click` ở `document` (capture). Lưu ý: trên `/` bản cũ lẫn bản mới đều không gắn khoá cho `#webLoginDialog` (hành vi không đổi; ghi nhận để kiểm sau).
- `app-runtime-v123.js`: observer chỉ phản ứng với nút liên quan (`[data-autotax-runtime-artifact]`, `#lic-*`, chữ trực tiếp trong body), gộp 1 lần/khung hình.
- `password-toggle.js`: đã gộp ở gói 1.
- Viền LED xoay (5 nút menu bên + 4 nút xuất): chỉ chạy khi hover/focus bằng phím; giữ màu, độ dày 1,5px, chu kỳ 3,8s; tắt hẳn khi `prefers-reduced-motion`. Nền liquid glass giữ nguyên (chỉ dùng transform, đã có reduced-motion).
- Đo `tools/qa/perf-probe.mjs` CPU ×4 `/`: script 199→186 ms, style 282→247 ms, tổng 1.376→1.292 ms; `/lite/` 1.128→1.329 ms (đo đơn lẻ, dao động máy; cần đo lại nhiều lần).
- Token `dialog-lock`/`app-runtime`/`r138-layout` → `20261128-r138c`; SW v272/v265. Không đụng `/mst`, `/hddt`.

## 2026-11-28 08:00 — R138 gói 2: chèn lấp `/`, `/lite/` (Claude)

- Menu bên trên điện thoại khi đóng: `inert` + `aria-hidden` (không bấm/tab nhầm vào menu đã trượt ra ngoài), gỡ khi mở (`mobile-sidebar-start-v19.js`).
- Nút Zalo trên điện thoại/máy tính bảng nằm dưới thanh đầu trang thay vì đè lên (`docs/web/r138-layout-v1.css`, nạp cuối trang `/` và `/lite/`).
- "Tải Extension Chrome": `ui-audit` báo bị cắt nhưng đây là chữ chạy (ticker `.is-marquee`) đã duyệt → giữ nguyên, không đổi giao diện.
- `/gioi-thieu`: các chỗ chèn lấp nằm trong cảnh minh hoạ; sẽ xử lý bằng gói 7 (`/gioi-thieu` = `/signin` bỏ đăng nhập), không sửa riêng lẻ.
- Kiểm: `ui-audit` `/`, `/lite/` × 6 khổ: overlaps 0, horizontalOverflow false; build.test + mst 72/72. SW v271/v264.

## 2026-11-28 07:40 — R138 gói 0 + gói 1 (Claude)

- Đưa báo cáo/prompt/công cụ R138 (`reports/audit-r138-20261127.md`, `reports/codex-prompt-r138.md`, `tools/qa/ui-audit.mjs`, `tools/qa/perf-probe.mjs`) lên main (nhánh PR #163 có lịch sử không liên quan nên chép file).
- Gói 0 — Tạo nhanh hồ sơ MST: cột D trống = Không kích hoạt; chỉ cấp tối đa số MST còn lại của gói theo thứ tự dòng (dòng vượt vẫn tạo hồ sơ, không cấp); dòng trùng/lỗi không tiêu hạn mức; máy chủ báo `mst_capacity_reached` thì dừng cấp, giữ hồ sơ; báo từng dòng + "Đã cấp quyền X · Chưa cấp Y"; chữ hộp thoại cập nhật. Hàm thuần `createGrantBudget`/`planQuickGrants` + test `tests/mst-quick-grants.test.mjs` 4/4.
- Gói 1 — `password-toggle.js`: sửa TypeError (DOMContentLoaded truyền Event), không thêm nút mắt thứ hai khi trang đã có nút riêng, observer gộp theo khung hình. Kiểm: mỗi ô mật khẩu đúng 1 nút mắt trên `/`, `/lite/`, `/signin/`, `account-embedded`; 0 pageerror; `ui-audit` 24 lượt không còn TypeError (chỉ ERR_FAILED do chặn mạng ngoài trong môi trường test).
- Bump token: `query-controls-v1.js/.css` (trước đó đổi mà chưa bump), `mst-quick-excel-v1.js`, `password-toggle.js` → `20261128-r138`; SW v270/v263.

## 2026-11-28 07:15 — Dung lượng Cloud trong danh sách MST (Claude)

- Popup "Dung lượng lưu trữ đám mây" dùng chung khung với popup Danh sách MST (tiêu đề + nút Đóng).
- Nút "Kiểm tra dung lượng" cạnh "Tạo nhanh hồ sơ": tổng đã dùng của mọi MST có Cloud / dung lượng gói (Worker báo, hiện 1 GB) + từng MST.
- Nhãn Cloud trong danh sách MST: "Cloud: đã dùng xx KB/MB" thay cho "Có quyền Cloud đến …" (bộ nhớ đệm 5 phút; chưa đọc được thì giữ nhãn cũ).
- Ô "Tìm nhanh MST hoặc tên" chặn trình duyệt tự điền tên tài khoản (readonly đến khi chạm, chỉ nhận chữ người dùng gõ/dán).
- Lưu ý: giới hạn 1 GB hiện đặt theo từng MST ở Worker (cap_bytes mỗi vault); popup hiển thị tổng tài khoản so với 1 GB.
- Kiểm thử: E2E `tools/qa/cloud-usage-e2e.mjs` (nhãn 11,41 KB, popup tổng 11,41 KB / 1 GB, tự điền bị xoá, gõ tay giữ nguyên, nút Đóng; desktop + 390 px); 132/132. Cache `20261128-cloudusage`, SW v269/v262.

## 2026-11-28 07:00 — "Chọn" quét nhanh danh sách cổng Thuế + tag đỏ (Claude)

- Theo chủ dự án: bấm "Chọn" → hiện ngay hóa đơn đã lưu (máy/Cloud), rồi quét nhanh **chỉ danh sách** trên cổng Thuế (tối đa 20 giây, không tải XML/chi tiết, không trừ lượt). Hóa đơn chưa lưu chỉ hiện ký hiệu + số, ô người bán "HĐ mới chưa đồng bộ từ TCT. Bấm Tra Cứu để tải lại" và tag đỏ "HĐ lỗi, tải lại" (bấm = Tra cứu cả kỳ). Các ô khác "—".
- Chỉ quét khi đã có phiên cổng Thuế đúng MST; nếu chưa có, thử đăng nhập im lặng 1 lần/MST/trang (mật khẩu đã lưu + CAPTCHA tự động); MST chưa được cấp quyền thì không quét.
- Dòng trạng thái dưới hồ sơ MST thêm câu "Tìm thấy xx HĐ mới chưa đồng bộ từ TCT." (xx = số HĐ quét nhanh chưa có XML), ví dụ E2E: "Không có XML mới cần khôi phục trên thiết bị này. Tìm thấy 2 HĐ mới chưa đồng bộ từ TCT." Cache `20261128-taxscan2`, SW v266/v259.
- Dòng quét nhanh hiện: ký hiệu + số + tên người bán (MST) + cảnh báo "HĐ mới chưa đồng bộ từ TCT…" + tag đỏ. Cache `20261128-taxscan3`, SW v267/v260.
- Tag đỏ đổi thành "HĐ thiếu XML" (cả dòng lỗi XML cũ và dòng quét nhanh).
- "Tra cứu" ngay sau "Chọn" (≤5 phút, cùng MST/kỳ/loại/hình thức, quét nhanh đủ) dùng lại danh sách quét nhanh, không quét lại danh sách; XML đã có trên máy/Cloud không tải lại, chỉ tải HĐ thiếu XML. Chưa có E2E cho nhánh này (cần phiên Thuế thật); kiểm bằng đọc mã. Cache `20261128-taxscan4`, SW v268/v261.
- Dòng Cloud chưa về máy giữ chữ cũ (không phải hóa đơn mới từ TCT).
- Kiểm thử: E2E mới `tools/qa/tax-scan-placeholder-e2e.mjs` (3 HĐ trên Thuế, 1 đã lưu → 2 dòng mới, 2 tag đỏ, không lộ tên người bán); E2E Cloud cũ giữ nguyên; Pages + trình duyệt 132/132. Cache `20261128-taxscan`, SW v265/v258.

## 2026-11-28 13:30 — Cloud: chặn tranh chấp khi xoá sau 7 ngày, gộp PR #182 (Claude)

- Tiếp nhận PR #182 của ChatGPT (giới hạn 100 biến D1): chạy đủ bộ Worker tại nhánh → 86/86 PASS, sau đó bổ sung:
  - Supabase staging + production `20261128090000_autotax_cloud_purge_claim_v2`: claim bền vững + fence + mark đúng claim, khoá chung với trigger cấp quyền. Cấp lại trước khi claim → giữ dữ liệu; sau khi claim (đã quá 7 ngày) → vẫn xoá vault cũ, cấp lại sẽ tạo vault mới trống. v1 thu hồi quyền. Kiểm trên staging bằng giao dịch rollback: 9/9 tình huống đúng.
  - Worker `purge.mjs` v2: chạy 1 fence D1 → chạy sau ≥15 phút mới xoá (objects D1, khoá R2 mồ côi theo tiền tố, vault) → mark. Cron mẫu mỗi giờ.
  - Meta tối đa 40 mục/lần (Worker + web) cho vừa giới hạn 50 truy vấn D1 gói free. Cache `20261128-cloud-meta40`, SW v264/v257.
- Kiểm thử: Worker 88/88 (gồm 3 ca purge v2 mới: fence trước/xoá sau, khoá R2 mồ côi + giữ vault khác, mark/fence mất claim dừng); Pages + trình duyệt Cloud 131/131.
- Còn vướng: Worker staging/production chưa deploy bản này (phiên Claude không deploy được; ChatGPT connector đã deploy được staging lần trước). Purge cần chủ dự án đặt `SUPABASE_SERVICE_ROLE_KEY` vào Worker và duyệt bật. Nghiệm thu đăng nhập staging cần phiên do chủ dự án cấp.
- Bước tiếp: `reports/agent-prompt-cloud-worker-next.md` (cũng ở ai-sync/tasks/CLOUD-WORKER-DEPLOY.md).

## 2026-11-27 UTC — Cloud Worker D1 bounds candidate (ChatGPT)

- Draft PR #182, source/test SHA `9dec5ca61945716b2aec7aa74664310122923e9c`: chunk readMeta at 98 identities, deduplicate, final grant check after metadata; cap purge at 96 object keys per SQL batch. Four new regression cases; D1 mock enforces 100 bind variables. No main merge or candidate deployment.
- Real staging D1 read-only probe: 100 binds PASS, 101 HTTP 400 (7500 too many SQL variables). Local Node 22.16/SQLite synthetic fixture with matching source excerpts 4/4 PASS: full metadata page, dedup/disabled, 193 objects multi-batch and vault isolation, retry after R2 deletion before D1 commit. Full repository suite, new committed test cases and authenticated staging E2E NOT run in this session; local shell cannot resolve GitHub, no staging session/service-role secret. No GitHub Actions dispatch.
- BLOCKED: purge regrant race and pending upload/orphan risk require atomic claim, storage-generation fencing and crash-resume tests; no physical purge enabled, no production deploy/backfill. Staging remains prior deployment fa0433f6a5f14ea9b4a5787455703e8b. R138 prompt file not found on main; locate authoritative instructions after Cloud acceptance.
- Next-agent prompt: reports/agent-prompt-cloud-worker-next.md; shared memory ai-sync/tasks/CLOUD-WORKER-DEPLOY.md. Follow updated receipt; never report PASS for production before staging acceptance and explicit owner approval for production purge.

## 2026-11-27 UTC — Cloud Worker staging deployment (ChatGPT)

- Source deployed: `264c4128f15ac1a7b0fc965fbc2481120d8a7f7a` (Claude reported Worker 82/82; this session did not rerun Node tests). Cloudflare account AutoTax, staging deployment `fa0433f6a5f14ea9b4a5787455703e8b`, API upload success, handlers fetch/scheduled. D1 staging `99ca8474-369d-46b5-95d3-91cdb46cc4d1`: applied 012-revision-meta.sql; verified all six columns; issue_day already present. Catalog/meta and CLOUD_ENABLED/eligibility staging-approved; original private R2, D1, grant and validator bindings retained. Cron 17 3 * * * confirmed; purge disabled.
- BLOCKED for staging end-to-end: no authenticated staging test session or safe access to staging service-role secret (connector exposes publishable keys only). No test MST created/deleted and no customer data touched. No production deploy; live CLOUD_ENABLED remains production-approved. Production D1 read-only verification: revision_meta present, 15/15 revisions lack issue_day. No production backfill, production purge, web E2E or R138 attempted.
- New review blockers before production: purge.mjs selects/deletes 500 keys per SQL batch (up to 504 bound params; D1 limit 100, https://developers.cloudflare.com/d1/platform/limits/); readMeta in worker.mjs may bind 102 params for full 100-item manifest. Chunk or reduce to <=96 keys for purge and <=98 identities for metadata; add boundary tests. Purge RPC due list is a read, not an atomic claim; regrant between due-list read and destructive R2 deletion is not guarded. Resolve and test concurrent regrant, and verify retry after partial deletion. Do not enable production purge absent explicit owner approval.
- Next: owner/Codex securely provision staging secret and test session; fix above risks and verify upload/meta/manifest and synthetic expired MST purge, then deploy production with CLOUD_ENABLED=production-approved, catalog/meta production-approved, purge disabled. Backfill and verify site before R138. Receipt in backup ai-memory-sync.

## 2026-11-28 — Cloud: lưu trạng thái + ngày ký, catalog production, tác vụ xoá 7 ngày (Claude)

- Đã làm (mã + dữ liệu):
  - Worker lưu trữ (`cloudflare/xml-sync`): `POST /v1/meta` lưu trạng thái Thuế + ngày ký theo từng hóa đơn (bảng D1 `revision_meta`), trả kèm trong manifest/catalog; catalog theo ngày bật được ở production bằng `CLOUD_XML_CATALOG_ENABLED=production-approved`; cron `scheduled()` điền `issue_day` cho bản cũ và chạy xoá sau 7 ngày (`purge.mjs`, tắt mặc định bằng `CLOUD_PURGE_ENABLED`).
  - Pages `functions/api/cloud-xml.js`: production chuyển catalog cho Worker tự chặn; thêm `view=meta` (POST JSON ≤128 KB).
  - Web: sau khi đồng bộ XML lên Cloud, gửi trạng thái + ngày ký (gộp 1,5 s, tối đa 100/lần); máy khác khôi phục từ Cloud thấy trạng thái/ngày ký; dòng "chưa đồng bộ" cũng hiện trạng thái nếu Cloud có. Cache `20261127-cloud-meta`, SW v263/v256.
  - D1 production: thêm cột `revisions.issue_day`, chỉ mục `vault_issue_dates`, bảng `revision_meta` (chỉ thêm, Worker đang chạy không bị ảnh hưởng).
  - Supabase staging + production: `autotax_cloud_due_purges_v1`, `autotax_cloud_mark_purged_v1` (chỉ service_role; đã kiểm anon/authenticated không gọi được; hiện 0 MST chờ xoá).
- Còn vướng: phiên Claude không deploy được Worker (MCP Cloudflare chỉ đọc Worker, shell không ra mạng Cloudflare). Cần Codex hoặc chủ dự án chạy `wrangler deploy` theo `reports/codex-prompt-cloud-worker-deploy.md`. Xoá thật ở production chờ chủ dự án duyệt sau khi thử staging.
- Kiểm thử: Worker 82/82 (gồm meta, cổng catalog, purge xoá R2 + D1 + vault); Pages cloud-xml-web 59/59 (gồm meta); trình duyệt 4/4 (gồm putMeta). Bộ đầy đủ không phát sinh lỗi mới so với main (lỗi cũ 41+ không đổi).
- Bước tiếp: deploy Worker staging → production; duyệt bật xoá 7 ngày; R138.

## 2026-11-27 23:30 — Cloud: ngày ký/trạng thái, ☁, dòng chưa đồng bộ, Đồng bộ ghi đè XML Cloud (Claude)

- PR #179 → main `113d0ca` (mã kiểm thử `a32fff7`), Cloudflare Pages success https://github.com/tendoodn/hddv/runs/140616187917; trang thật phục vụ sw `autotax-root-static-v262-cloud-rowmeta`.
- Hàng chỉ có XML (Cloud/máy): ngày ký đọc từ chữ ký trong XML; trạng thái và trường danh sách lấy từ bất kỳ danh sách đã lưu nào của hóa đơn đó. Cloud chưa lưu được trạng thái vì XML không có trường này → giao Codex (metadata D1/Worker).
- Biểu tượng ☁ cạnh "XML" khi XML lấy từ Cloud.
- "Chọn": hóa đơn có trên Cloud trong kỳ nhưng chưa có trên máy → thêm dòng chỉ ký hiệu + số, ô người bán "Dữ liệu cục bộ/đám mây chưa đồng bộ. Bấm tra cứu để tải lại". Chạy được với catalog Cloud; production đang tắt catalog → giao Codex bật.
- "Đồng bộ": giữ luồng cũ và tải lại từ Thuế, ghi đè XML Cloud khi XML mới có dữ liệu >= bản cũ (Pages chuyển revision chỉ khi `replace=1`, Worker kiểm revision).
- Theo chủ dự án: tạm bỏ đưa Cloud lên Add-on.
- Kiểm thử: 154/154, 3/3, E2E `/`, `/lite/`, E2E Cloud staging build (`tools/qa/cloud-placeholder-e2e.mjs`) đúng ngày ký, ☁, 2 dòng chưa đồng bộ, 0 lượt Thuế; production build OK.

## 2026-11-27 — Cloud theo tài khoản + quy tắc xoá sau 7 ngày; Add-on "Tra cứu" (Claude)

- PR #177 → main `c62f03a` (mã kiểm thử `8473674`), Cloudflare Pages production success https://github.com/tendoodn/hddv/runs/140606428241; trang thật phục vụ sw `autotax-root-static-v261-cloud-grace`, chú thích Cloud mới hiển thị.
- Kiểm tra quy tắc 7 ngày: trước đây chỉ có logic trên giấy (`lifecycle-policy.mjs`) + bảng D1 staging; không ghi ngày huỷ, không có tác vụ xoá, và xoá MST khỏi danh sách bị coi là xoá ngay. Đã sửa: xoá khỏi danh sách cũng 7 ngày; Supabase staging + production có `autotax_cloud_private.mst_grace` + trigger (ghi lịch khi huỷ quyền/xoá MST, cấp lại thì huỷ lịch); trạng thái `grace` + ngày xoá hiện trong danh sách MST. **Tác vụ xoá R2 thật chưa bật** (giao Codex, cần duyệt trước khi chạy production).
- Chú thích: Cloud tính theo tài khoản, không giới hạn MST; trang mua gói đổi chữ tương ứng.
- Kiểm thử: 154/154 (gồm lifecycle 7/7), 2/2, E2E `/` và `/lite/` PASS; staging SQL rollback đúng 5 tình huống.
- Add-on: `tendoodn/tax` PR #79 đổi nút "Tra cứu" (test 138/199 bằng mốc main). "Chọn kỳ đọc Cloud" cho Add-on bị chặn bởi: production chưa có catalog theo ngày (D1 010 + backfill + Worker), Pages chặn origin extension. Prompt: `reports/codex-prompt-addon-cloud.md`.

## 2026-11-27 — Chọn/Tra cứu, nguồn XML tự động, Cloud dùng chung mọi MST đã cấp quyền (Claude)

- PR #175 merge → main `e94cea7` (mã kiểm thử `8eb165f`), Cloudflare Pages production success https://github.com/tendoodn/hddv/runs/140601808072; trang thật phục vụ sw `autotax-root-static-v260-range-choose`.
- Bảng Khoảng thời gian: nút "Chọn" mở ngay hóa đơn đã lưu (máy/Cloud), không tra cứu trực tiếp; nút đỏ đổi thành "Tra cứu" (Web + Lite). Bỏ hộp "Nguồn XML ưu tiên": tài khoản có Cloud còn hạn đọc Cloud trước, không có Cloud đọc bộ nhớ máy.
- Gói Cloud dùng chung cho mọi MST cá nhân đã cấp quyền gói MST: migration `20261127160000_autotax_cloud_account_level_v1.sql` (paid_snapshot + status theo tài khoản) đã áp staging + production (md5 trùng; staging thêm wrapper paid_snapshot cho khớp production). Worker không đổi; MST mới được cấp quyền sẽ tự có kho khi đọc/ghi lần đầu.
- Token tài nguyên Cloud trong build production giờ theo nội dung file (trước đây cố định `20261127-cloud-xml-v17` nên trình duyệt có thể giữ web.js cũ).
- Kiểm thử: bộ Cloud 147/147 (cập nhật test theo quy tắc mới), test mới 2/2, E2E `/` và `/lite/` PASS (Chọn → 0 lượt Thuế). Trên trang thật (tài khoản chủ dự án, chỉ đọc): nút Chọn/Tra cứu đúng, không còn hộp nguồn XML, bảng đã lưu 6 hóa đơn, 0 lượt Thuế.
- Còn vướng: Add-on chưa có Cloud XML/bảng chọn kỳ → giao Codex (task trong ai-sync). Thanh toán Cloud vẫn mua theo MST đang chọn; quyền áp dụng cho cả tài khoản. Lỗi `password-toggle.js` cũ (R138 gói 1).

## 2026-11-27 — CLOUD-WEB-BEFORE-R138: trạng thái Cloud hồ sơ MST + hóa đơn đã lưu theo kỳ (Claude)

- Nhánh `feat/cloud-web-saved-period` từ main `2954ea3`. Commit đã kiểm thử `5d988d4`. **Đã lên production theo yêu cầu chủ dự án (27/11/2026 ~22:30)**: PR #173 merge thành main `ca30414`, Cloudflare Pages success https://github.com/tendoodn/hddv/runs/140591106466 (https://0f26c615.tracuuhoadon.pages.dev); trang thật đã phục vụ `sw.js` `autotax-root-static-v259-cloud-saved-period` và mã mới. Chưa nghiệm thu thiết bị thật — sai đâu sửa đó.
- Hồ sơ MST: nhãn Cloud lấy từ RPC chỉ đọc `autotax_cloud_status_v1` (có quyền đến ngày / hết hạn / thu hồi / chưa đăng ký / có gói nhưng cần cấp quyền gói MST / chưa kiểm được), chỉ hỏi các dòng đang hiển thị, cache 5 phút. Production chưa có RPC → tự dùng `autotax_cloud_paid_snapshot_v1` (có quyền / chưa đăng ký / chưa hoạt động). Quyền gói MST không bao giờ suy ra quyền Cloud; không gọi API tạo kho.
- Chọn kỳ / loại / MST: hiện ngay "Hóa đơn đã lưu" từ IndexedDB (danh sách đã lưu chồng lấn kỳ + hóa đơn chỉ có XML, gồm XML khôi phục từ Cloud), khử trùng theo định danh chuẩn hóa, giữ ngày đã chọn, 0 lượt Cổng Thuế, không tiêu lượt tra. Phản hồi cũ bị bỏ khi đổi nhanh; không ghi đè bảng của lượt Tìm kiếm thật cùng phạm vi; Cloud khôi phục xong thì làm mới bảng đã lưu. Ghi rõ đã đối chiếu cổng Thuế lúc nào hoặc "có thể chưa đủ cả kỳ". Gói TRACUU miễn phí giữ hành vi cũ.
- Catalog theo ngày (migration 010) chưa dùng: production vẫn khóa `view=catalog`; dùng manifest khôi phục sẵn có.
- Migration `supabase/migrations/20261127150000_autotax_cloud_status_v1.sql`: **đã áp staging** `vzunqerkttcctnxzmfot`, thử trong giao dịch rollback (đúng 4 trạng thái, phiên sai/người khác/quá 20 MST → null, không còn dữ liệu thử). **Production đã áp 27/11/2026 22:20 (giờ VN) theo duyệt của chủ dự án**: định nghĩa trùng staging (md5 `5f365086…`), `anon` không gọi được, gọi không có phiên trả null.
- Kiểm thử: bộ Cloud `node --test --experimental-test-isolation=none supabase/functions/autotax-username-login/index.test.mjs cloudflare/pages/{build,cloud-xml-web,payment-polling,pdf-source,sold-xml-hkd-regression}.test.mjs` 147/147; `tests/cloud-saved-period.browser.test.mjs` 2/2; E2E cục bộ `tools/qa/cloud-saved-period-e2e.mjs` PASS cho `/` và `/lite/` (dòng đầu ~0,3 s, 0 request Cổng Thuế, đổi kỳ nhanh, kỳ trống, đổi MST giữ kỳ). Lỗi console còn lại `root.querySelectorAll` là lỗi cũ (R138 gói 1).
- CI: Cloudflare Pages success https://github.com/tendoodn/hddv/runs/140579028372 — preview https://feat-cloud-web-saved-period.tracuuhoadon.pages.dev (https://f80fe83f.tracuuhoadon.pages.dev).
- Còn vướng: chưa thử máy thật với Cloud staging bảo vệ (khôi phục trình duyệt trống, mất mạng, thu hồi quyền thật); quét XML cục bộ đọc cả bản XML — kỳ rất lớn nên thêm chỉ mục ngày trong IndexedDB sau.
- Tiếp theo: nghiệm thu thiết bị thật; sau đó R138 gói 0 (cũng sửa `query-controls-v1.js`, làm sau khi PR này merge).

## 2026-11-27 — TP khôi phục phiên ngầm

- PR #172: bỏ toàn bộ màn hình kiểm tra phiên, HTML/CSS/JS riêng. Giữ Supabase persistSession/autoRefreshToken; chỉ hiển thị khung workspace trống, inert trước xác minh, không lưu mật khẩu/hồ sơ. Lỗi mạng thử lại sau 5 giây; chỉ về login khi không có phiên, phiên thực sự không hợp lệ, đăng xuất hoặc yêu cầu đổi mật khẩu bắt buộc. Xóa dữ liệu khi đăng xuất. Không đổi thiết lập thời hạn server, không cam kết phiên vô hạn khi token bị thu hồi. Giữ sidebar AutoTax-style cùng PR. Chưa merge/GO.

## 2026-11-27 — TP sidebar kiểu AutoTax

- PR #172: tham chiếu AutoTax mobile-sidebar-start-v19.js và sidebar-avatar-v24.css, dùng nút mép tròn PC thu gọn rail 60px giữ icon, nhớ trạng thái PC; mobile nút vuông mở drawer trái, nền phủ/mũi tên/ESC/chọn mục đóng, giữ hàng email và đăng xuất. Breakpoint TP 780px, không import mã AutoTax, không đổi auth/R2/DB. Giữ nhãn giấy tờ rút gọn. Chưa merge/GO.

## 2026-11-27 — TP rút gọn nhãn giấy tờ/PDF

- Bỏ tiêu đề hiển thị CCCD, GPKD, PDF trong ô giấy tờ ở cả PC/mobile; giữ nhãn truy cập của bảng. CCCD chỉ Xem MT/Xem MS; GPKD một nút Xem xuống dòng GPKD; PDF hai nút PDF CCCD và PDF GPKD. Giữ hành động, phân quyền, bố cục 5 cột và logic tạo PDF. Chưa merge.

## 2026-11-27 — TP sidebar tài khoản

- PR #171: bỏ topbar trùng tiêu đề và chế độ ẩn menu; dọn HTML/CSS/JS cũ. Desktop email dưới logo, vai trò bên dưới, nút Đổi mật khẩu/Đăng xuất trong sidebar. Mobile logo trái, email giữa, Đăng xuất phải; Đổi mật khẩu dưới cùng hàng vai trò, menu ngang giữ nguyên. Giữ page-head, chức năng và quyền hiện có. Không đổi dữ liệu/DB/R2. Chưa merge.

## 2026-11-27 — TP bố cục PC 5 cột

- PR #171: máy tính từ 781px, một hồ sơ mỗi hàng, 5 cột Người mua/MST; Gói/Giá trị/Công nợ; CCCD/GPKD; Tải PDF; Trạng thái/Thao tác. Dịch vụ vẫn có ở tiêu đề hợp đồng, không lặp trong nội dung PC; bảng Tổng quan vẫn giữ dịch vụ. Mobile giữ bố cục cũ. Không đổi dữ liệu/quyền.
- Cùng PR giữ sửa khôi phục phiên đăng nhập và accordion một hợp đồng. Chưa merge/GO.

## 2026-11-27 — TP hợp nhất danh sách và cấu hình chữ ký

- Bỏ tab Hồ sơ đăng ký, renderer, handler, state phân trang riêng; chuyển bộ lọc tìm kiếm/tên/SĐT/CCCD/MST/dịch vụ/trạng thái/ngày vào Hồ sơ theo MST. Nhóm khách hàng chỉ có CCCD riêng biệt; giữ 10 hợp đồng/trang, mặc định thu gọn. Nút Thêm gói chọn hồ sơ gốc. Không xóa dữ liệu.
- Cấu hình chữ ký thay Cài đặt hồ sơ. PDF tải trực tiếp lấy chữ ký của chính tài khoản hiện tại qua R2 mỗi lần; khi thiếu chữ ký, nhắc cấu hình trước/sau xuất, tải PDF chưa xác nhận. Nếu lỗi đọc chữ ký, báo lỗi thay vì âm thầm bỏ ký. Khi cắt thủ công vẫn có checkbox. Không tự thay đổi mẫu PDF. Chưa merge.

## 2026-11-27 — TP phân trang, hợp đồng thu gọn, lưu ảnh đã cắt

- PR #170: mỗi trang tối đa 10 hồ sơ, MST nhóm theo trang, công nợ 10 khách hàng, thời hạn 10 gói; tổng và lọc tính trên toàn bộ dữ liệu đã tải. Hợp đồng bên trong MST mặc định thu gọn, chỉ hiện dịch vụ/gói, bấm mở toàn bộ chi tiết.
- Ảnh đã được người dùng xác nhận cắt lưu PNG lossless vào chính slot R2, metadata scan=v1; PUT thường xóa marker; PUT crop kiểm tra ETag và quyền cũ, 412 nếu ảnh đã đổi. PDF CCCD/GPKD đã chuẩn bị tạo và tải trực tiếp, không mở scan; PDF GPKD gốc đi thẳng. Không tự ký PDF ngầm; hồ sơ chỉ đọc không ghi đè, ảnh chưa cắt có thể cần scan lại khi không có quyền lưu. Không thay mẫu PDF. Popup xem có Cắt/OpenCV, Thay thế, Đóng; GPKD dạng PDF không cắt bằng nút này.
- V8 kiểm tra luồng 13/13 và R2 mô phỏng 9/9; chưa nghiệm thu Chrome/R2 thật. Bucket tp-office-preview đã xóa theo yêu cầu, Pages preview không có R2 để kiểm thử tải/lưu; cần nghiệm thu trên TP origin. Chưa merge PR #170.

## 2026-11-27 — TP xem ảnh trước/sau theo kích thước màn hình

- Theo yêu cầu mới, máy tính (từ 781px) giữ ảnh gốc có khung và ảnh sau xử lý cạnh nhau; điện thoại chỉ hiển thị ảnh sau xử lý. Dùng chung popup ở /tp và /pdf, không thay thuật toán OpenCV, nút chỉnh góc, chữ ký hay mẫu PDF. Xử lý đổi kích thước cửa sổ và dọn listener khi đóng.
- Giao diện danh sách hồ sơ dùng chung thẻ ở cả desktop/mobile, tự xếp nhiều thẻ nếu rộng. Chưa nghiệm thu Chrome thật. Hai migration TP còn chờ áp dụng, chưa merge.

## 2026-11-27 — TP đồng nhất giao diện hồ sơ máy tính và điện thoại

- Dùng cùng thẻ hồ sơ và thứ tự trường trên mọi kích thước; desktop tự xếp nhiều thẻ theo chiều ngang khi đủ chỗ, điện thoại một thẻ mỗi hàng. Cùng các nút CCCD/GPKD/PDF, trạng thái/thao tác và chữ nội dung 14px, tên 16px. Bộ lọc hồ sơ thích ứng theo chiều rộng. Không đổi xử lý khách hàng, công nợ, dữ liệu hay quyền.
- Candidate PR #169; hai migration TP vẫn chưa áp dụng, chưa merge production. Cần kiểm thử browser thật cả desktop/mobile.

## 2026-11-27 — TP khách hàng gốc, chống trùng, lọc công nợ

- Tra CCCD/MST trả một hồ sơ gốc cũ nhất trong phạm vi quyền xem, không lặp theo gói; tạo khách hàng mới kiểm tra trùng cả hai mã. Gói mới chỉ thêm qua chọn hồ sơ gốc, giữ lịch sử gói và công nợ cũ. Chuẩn bị migration TP ghi customer_source_id và chặn trùng phía DB kể cả khác CTV cùng nhóm; không trả thông tin ngoài quyền. Không tự xóa dữ liệu cũ.
- Nút Xem giấy tờ đã lưu trong form khách cũ mở danh sách CCCD MT/MS/GPKD với nút Xem, tệp thiếu vô hiệu. Popup xem nguồn chỉ đọc để không thay hồ sơ cũ khi tạo gói mới.
- Công nợ gom các gói theo khách hàng liên kết qua CCCD/MST (kể cả chỉ có CCCD), lọc theo tên/SĐT/CCCD/MST và dropdown khách hàng, tổng còn phải thu theo kết quả.
- Migration 20261127084100 và 20261127090000 cần áp dụng riêng Supabase TP trước merge; chưa có quyền kết nối TP, chưa chạy SQL thật, không đụng AutoTax. Chưa GO.

## 2026-11-27 — TP khách hàng cũ, định danh linh hoạt, mobile gọn

- Tăng chữ mobile 14px, tên 16px, nhãn 12px; giảm khoảng trống, giữ bố cục 3 cột.
- Tìm khách hàng cũ theo đúng CCCD hoặc MST trong hồ sơ có quyền xem; chọn một hồ sơ, điền tên/SĐT/định danh và dùng lại giấy tờ sẵn có. Lưu tạo hồ sơ/gói mới, không thay hồ sơ cũ, giấy tờ được sao chép qua API riêng tư khi lưu (không dùng link công khai). Không kế thừa thanh toán hay đấu nối. Tệp mới chọn ưu tiên; thay định danh bỏ liên kết giấy tờ cũ.
- Cho phép một trong hai CCCD/MST, không bắt cả hai; migration TP riêng cần áp dụng trước khi merge/deploy. Kết nối Supabase hiện chỉ thấy AutoTax, chưa áp dụng TP, không sửa AutoTax. Không thay RLS hoặc kho.
- Candidate #169. Smoke V8 13/13 trên mã `695f9cac75f34076c1a49fe3e1d1ab77a8853f18` (DOM/R2 giả lập, không chạy SQL thật). Cloudflare Preview deployment thành công `4f647c7e-fe71-473f-8626-397bff9f8a89` đúng SHA. Cần kiểm thử trình duyệt, áp dụng migration trên Supabase TP riêng và nghiệm thu; chưa merge.

## 2026-11-27 — TP hồ sơ mobile 3 cột và popup xem thống nhất

- Gói/Giá trị/Công nợ cùng hàng; CCCD/GPKD/PDF cùng hàng; Trạng thái/Thao tác cùng hàng cuối. Bỏ Giấy tờ khỏi thao tác, đổi Xem MT/Xem MS. Desktop giữ bảng.
- Mọi popup xem giấy tờ TP Office (hồ sơ và MySign) dùng 2 nút Thay thế/Đóng; thay đúng hồ sơ và loại giấy tờ rồi tự tải lại. Hồ sơ chỉ đọc không được thay; MySign giữ kiểm quyền R2 như cũ. Không đổi backend, phân quyền hoặc dữ liệu. Chưa nghiệm thu browser thật, PR #169 chưa merge.

## 2026-11-27 — TP mobile compact, bỏ cắt cũ và chỉ xem ảnh đã scan

- Bỏ trình cắt thủ công cũ ở /pdf, giữ OpenCV popup và 2 nút xoay. Sau Cắt và xem trước chỉ hiện ảnh đã xử lý; vẫn có nút Chỉnh lại góc để trở về ảnh gốc. Gọn checkbox chữ ký.
- Gộp trạng thái/ngày đấu nối và hành động xác nhận vào một cột; gộp CCCD MT/MS thành một cột. Desktop giữ bảng; mobile trình bày mỗi hồ sơ thành khối 2 cột có đủ dữ liệu, bộ lọc 2 cột, topbar không còn ép tên thành từng chữ. Không đổi quyền, dữ liệu hoặc API.
- Candidate PR #169; chưa chạy browser thực tế. Cập nhật kiểm thử cho giao diện mới.

## 2026-11-27 — TP Office: khôi phục bản #167, chỉ đổi URL PDF nhanh và kéo cạnh

- Theo yêu cầu chủ dự án, lấy đúng tree sau merge PR #167 (`4976ec197296dd81e45f164f45707410d8e212b7`) làm nền; không giữ các thay đổi ngoài phạm vi của PR #168. Khôi phục `docs/pdf/index.html` nguyên bản, nút chọn vùng cắt, xoay, OpenCV, hoàn tác, giao diện và chức năng cũ.
- Chuyển toàn bộ bản PDF nhanh nguyên bản từ `/tp/pdf-nhanh/` về `/pdf/`, cả iframe và nút mở tab riêng. OpenCV tự quét ảnh mới; nút OpenCV mở lại popup trên ảnh gốc để chỉnh tay, không tự quét lại khi tráo đổi. Bổ sung 4 tay kéo cạnh của popup chung: trên/dưới theo trục dọc; trái/phải theo trục ngang; giữ góc độc lập. Không đổi R2/Supabase/gateway, mã QR hay mẫu PDF hóa đơn.
- Candidate; chưa nghiệm thu Chrome/OpenCV thật hoặc production. Kiểm thử hồi quy kéo 4 cạnh được bổ sung. Cần duyệt merge trước khi lên main.

## 2026-11-27 (5) — TP Office: phát hành production

Merge PR #166 → `main` `82c83bb884cb52e21322d96a8e21f7464a7560e2`; Workers Build `912bd2ab-08e0-4d77-a576-88d3e54507fb` thành công. Nghiệm thu production đạt (chữ ký đối chiếu, CCCD 557 KB, GPKD 394 KB, PDF nhanh), chủ dự án xác nhận hoàn thành.

## 2026-11-27 (4) — TP Office: chữ ký đối chiếu, PDF ≤ 600 KB, PDF nhanh

Commit mã đã kiểm thử `847c6e6a689b272a66f7492041ca39560688aacb` (nhánh `feat/tp-signature-pdf-nhanh`).

### Thêm
- Cài đặt hồ sơ: tải/xóa chữ ký đối chiếu của riêng mình (xử lý trên máy, lưu R2 riêng tư, API chỉ cho chính chủ).
- Ô “Gắn chữ ký đối chiếu của tôi” khi xuất PDF CCCD/GPKD; chữ ký thay nhãn “chưa xác nhận” ở vị trí của `/pdf`.
- Thẻ PDF nhanh (`/tp/pdf-nhanh/`): kế thừa toàn bộ `/pdf` qua bước build, thêm OpenCV và tên tệp từ QR.
- pdf-lib 1.17.1 tự host trong `docs/tp/vendor` (kiểm SHA-256 khi build).

### Sửa / thay đổi
- PDF đối chiếu tối đa 600 KB (trước: 1–2 MB, nén Flate không mất dữ liệu).
- `origin.mjs` trả `index.html` cho đường dẫn thư mục (tài sản Worker dùng `html_handling: none`).
- Gateway cache `/tp/vendor/*` đã triển khai; watch paths `tp-office-origin` thu hẹp.

### Kiểm thử
- Trình duyệt 104/104 (Pages) và 110/110 (Worker TP); node 83/83.

## 2026-11-27 (3) — TP Office: nghiệm thu production

Không đổi mã. Bản đang chạy: `main` `c642b1ade08869b8a7985a2a0db7a97717607264`, Workers Build `7ca14d04-bb43-4d00-98a8-1dc1aa161267` thành công.

### Kiểm thử
- Trên `tracuuhoadon.top/tp` với hồ sơ dữ liệu giả: CCCD 2 mặt (nhận góc, tự xoay theo QR/MRZ, QR khớp trước/sau), PDF CCCD 1 trang A4 màu + đen trắng, PDF GPKD 2 trang đủ nội dung, tên tệp `<MST>_doi_chieu_CCCD.pdf` / `<MST>_doi_chieu_GPKD.pdf`, 0 lỗi console, 0 vi phạm CSP.

### Còn lại
- Triển khai gateway mới cho cache `/tp/vendor/*`; thu hẹp watch paths của `tp-office-origin`.

## 2026-11-27 (2) — TP Office: triển khai qua Worker TP chính thức (PR #162)

Merge `603c88cb819eadc7f0cc2dce44424e87f219ddf8`. Commit mã đã kiểm thử `5f0cc3ac2512d57fae239984194f7b0e2ca76054`.

### Sửa lỗi
- Merge #161 không làm đổi `/tp`: `/tp` được phục vụ bởi Worker `tp-office-origin` sau gateway, còn bộ build của Worker chỉ có trên `feature/tp-cloudflare-isolation`. Nay bộ build nằm trong `main` (`cloudflare/tp-standalone`).
- `docs/tp/app.js`: khách chưa có phiên (`AuthSessionMissingError`) được coi là đã đăng xuất (từ nhánh isolation, bản production đã dùng).

### Thêm
- `functions/tp/_files`: `TP_R2_READ_ONLY=true` trả 503 cho ghi/xóa khi chuyển kho.
- Origin và gateway giữ `Cache-Control: public, max-age=31536000, immutable` cho thư viện `/tp/vendor/*`; mọi phản hồi TP khác vẫn `no-store`.
- `keep_vars` trong `wrangler.origin.jsonc` / `wrangler.gateway.jsonc` để triển khai không xóa biến trên dashboard.
- `tp-standalone/build.mjs` kiểm SHA-256 thư viện và bản OpenCV không dùng eval.
- `tests/tp-scanner/origin-server.mjs`: chạy kiểm thử trình duyệt qua `origin.mjs` (`TP_TARGET=origin`).

### Kiểm thử
- Qua `origin.mjs` 81/81; chế độ Pages 81/81; `tp-office.test.mjs` 11/11; `build.test.mjs` 68/68; `standalone.test.mjs` 2/2.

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

