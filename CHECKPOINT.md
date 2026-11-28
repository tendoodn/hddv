# CHECKPOINT

## 2026-11-28 — QA15 follow-up 5: OPFS recovery generation fence and conflict feedback (ChatGPT)

- TEST / NO-GO official. Continue exact QA15 baseline a4e65997bc733793dabd394508568a951b93ebbd, never old tax/main. Web main rechecked 13f2a945947281778d69b129ddf5aec9979cc709 (TP silent startup #214); compare of previous Web checkpoint to main diverged (main ahead 2, behind 11), including Cloud XML API and TP paths. No merge/rebase, rollout or Cloudflare live verification this session.
- Add-on candidate changes: web/local-xml-v1.js blob 230d4e4b4f501a83cd1f501802ca04e792992c73, web/cloud-xml-addon-v1.js blob efa1841150a79ebbd8593a22fb2f8a862718914a, panel.js blob 03395140f8e86ff0ac9c0c03fb79f18c032e842a. OPFS MST directory has a random generation marker captured under account lock before manifest requests; clear of MST or account removes marker. Cloud writes and cursor commit require same generation under lock, including first page with null cursor. Normal XML write now resolves its directory under lock. Identical cursor avoids redundant persistent write. A later new recovery may intentionally rehydrate from R2 after clear; this is NOT a permanent opt-out, and actual browser concurrency remains unverified. Existing opportunistic/pending retry semantics retained.
- Panel scheduler reports deduplicated scoped warnings for cloud_local_conflict, cloud_integrity and cloud_denied without logging invoice identifiers or raw responses; exponential failure backoff 2–15 minutes, resets on success or scope change. Stale generation error stops that scheduled chain, but later profile/login events can restart it. No new UI framework, no new permissions, no change to original PDF, Mini, Tendoo, CSS, vault or manifest.
- Exact fetched source/test bodies executed in V8 harness with simulated storage/locks/time, SHA, UUID and network: tests/qa15-cloud-manifest.test.mjs 8/8; tests/qa15-cloud-retry.test.mjs 8/8; tests/qa15-cloud-opfs.test.mjs 5/5 (two added regressions: clear during first page and whole-account clear). 21/21 mock PASS, not real Node runner, Chrome OPFS/R2 or concurrent locks. Both changed classic scripts and scheduler fragment parsed successfully. Test blobs respectively 944be179df2ac18f910ce4e19db8ff6155021acc, 13e9687932c4372f57d279122ee03a850f0fce28, eaeb0027c1477394800d7cc77a695ce97483161a.
- Node v22.16.0 available; git ls-remote on exact candidate branch failed DNS (Could not resolve host: github.com). Existing verify-private and shared-runtime-parity CI workflows target official/docs legacy trees and do not establish QA15 candidate acceptance. No new workflow/deployment invoked. Full checkout, real WebCrypto rerun, Chrome/Coc Coc actual OPFS/IndexedDB, two-device authenticated R2, catalog-by-period, all-MST or closed-panel drain and CSS audit pending. Prior WebCrypto and staging SQL receipts remain earlier-session evidence, not rerun. No package, checksum, Drive cleanup, Supabase/Cloudflare/customer-data changes. Source head before checkpoints: tax 23b47731b20389607e515c0bc758a41b0b54322a. Next prompt: QA15-FOLLOWUP-5-20261128.md.


## 2026-11-28 — QA15 follow-up 4: Cloud manifest recovery + independent idle-panel OPFS retries (ChatGPT)

- TEST / NO-GO official. Continue QA15 exact baseline a4e65997bc733793dabd394508568a951b93ebbd, not old tax/main. Web main observed advanced to 13f2a945947281778d69b129ddf5aec9979cc709, tax main e0a0b68fdf6ff411cfa7b212de0e30514c837d5d. Neither main changed by this session. Cloudflare canonical not reverified, no rollout.
- Add-on candidate changed exactly three application files: web/cloud-xml-addon-v1.js blob 59c8cfe1f3c0ecbb702f8b4fc1ae7bdcab3dbfd7, web/local-xml-v1.js blob c5f34ed0f335aa8f38d6cdc9940ef3ece454b6d7, panel.js blob a3295139b92bac23051d0a67c8814b902a0a26bb. Manifest GET page max 8, validate bounded JSON, ordered seq, cursor, source, scoped identity; download by SHA+source and verify headers, digest, parsed identity. Matching local bytes skip download, different local bytes are preserved and recovery stops at conflict. No Tax fallback in recovery. OPFS cursor lives in same MST directory, CAS under account lock rechecks page's persisted files before advance, scoped clear removes cursor; old checkpoint rejected after clear. Source change restarts cursor. Auto scheduler selected authorized MST only, visible idle panel; login/profile/visibility events, pauses when busy or session changes, processes one page per tick, resumes when reopened. Not all MSTs simultaneously, no catalog-by-period implementation, not a closed-panel service-worker task. Clear may be followed by intentional rehydration from Cloud during later scheduled cycles; no full real clear-vs-inflight concurrency test.
- Added independent drain of retry receipts using hashed scope and OPFS filename plus kind/form, existing digest/timing; no XML/token/raw invoice identifiers stored in receipt. Reads OPFS original, reconstructs identity, verifies key/digest, checks rights and current session; max two due items per idle cycle, single retry lock, transient backoff, missing/mismatched original discarded without Tax. Legacy receipts without locator remain opportunistic only. Existing 512/7-day/8-attempt bounds unchanged. No drain when panel closed; no full live Chrome concurrency or server roundtrip.
- Ran exact fetched source/test bodies in V8 with simulated network, time, storage, hashing and file system: tests/qa15-cloud-manifest.test.mjs 8/8, tests/qa15-cloud-retry.test.mjs 8/8 (including prior 5), tests/qa15-cloud-opfs.test.mjs 3/3. 19/19 mock PASS; not actual Node test runner, browser OPFS, real SHA in this harness or R2. Both changed classic JS modules compile; inserted scheduler fragment compiles; full panel is ES module and not checked by actual module loader. Add-on source head before checkpoints af1f15e6ebe614b239ba27bed8472108b6ca09a4.
- Vault shared blob 11a4b556f13a520163e7c3384c113bd5f38cb0a0, CSS canonical blob 7348f65606a10e57cac1ec9cd251cd84ce2e8c8a, manifest blob 205a58fd275cd42d0692b1e15f924c151bdf7788 version 1.3.0.26 / version_name 1.3.0.4.18 unchanged. No vault, CSS, PDF, Mini or Tendoo modifications. Prior actual crypto/SQL receipts in FOLLOWUP-3 remain prior evidence. Full repository/browser checkout and acceptance not completed. No new package, checksum, deployment, production data change or Drive cleanup. Next AI Memory QA15-FOLLOWUP-4-20261128.md.


## 2026-11-28 — QA15 follow-up 3: real cryptography and legacy migration (ChatGPT)
- No production changes or new release. Same QA15 source; shared mst-vault-v2.js Git blob 11a4b556f13a520163e7c3384c113bd5f38cb0a0 independently verified via git hash-object on local exact copy.
- Node v22.16.0 actual WebCrypto PBKDF2 (310000 iterations, SHA-256) and AES-GCM-256, non-exportable keys, mock RPC CAS and Map key store: 4/4 PASS. Cases: migration and both encrypted fields; rekey across independent synthetic devices with stale writer; reset without old key fails closed, old valid key recovers; tampered ciphertext rejected. Regression source tax tests/qa15-vault-webcrypto.test.cjs commit a5ad3220e0c13d08e69de1fd460802b3e5fa0f30. Local test used exact module with relative require path; committed test accepts optional module path. Not actual IndexedDB/browser or authenticated server E2E.
- Actual Supabase staging authenticated-role SQL legacy import fixture PASS; production legacy table inspected metadata only. Created schema-equivalent legacy table inside rollback subtransaction, owner RLS and guard trigger, 2 legacy records (one with existing MST password, one identity-only). Incomplete import rejected, full import epoch 2 preserves both, no fake Tax password, old-client legacy write rejected, legacy records retained until rollback. Verified fixture table absent and fixture users count 0 afterwards. hddv tests/qa15-vault-legacy-staging.sql commit c84fc76e081a6c7187094d509858011ff6f56df4. Not production migration or real customer data; legacy policy read-after-migration/deletion lifecycle still review.
- Chromium 144.0.7559.96 available, Playwright started browser, but navigation to synthetic local origin was blocked by administrator policy (ERR_BLOCKED_BY_ADMINISTRATOR). No browser test passed; no attempt to bypass policy. GitHub DNS also unavailable to shell. Connector source edits available; no full checkout.
- Screenshot Mini viewer: confirmed current candidate hddt-mini-content.js blob ec35361dfd9bb0f3dcf2c31d0c022a9e7e3f1bbb already creates Tải PDF in header, checks MST/epoch/auth and downloads same bytes/name. mini-pdf-viewer.html contains Vừa trang output (state) and Vừa trang button (fit action), intentionally separate elements; screenshot lacks button, installed version/runtime unverified. No Mini changes, no real UI acceptance.
- Cloud manifest/catalog auto-restore and independent background OPFS retry drain remain pending. Read Web protocol docs/web/cloud-xml-sync.js and functions/api/cloud-xml.js; preserve source/sha/sequence validation, cursor only after verified persistent write, no Tax fallback on denied/invalid/unavailable. No new Cloud/CSS code this session; no deployment, merge, new ZIP/CRX/APK, package SHA or Drive cleanup. Existing prior 16/16 mock checks remain prior-session evidence. See AI Memory QA15-FOLLOWUP-3-20261128.md for next prompt.


## 2026-11-28 — QA15 continuation: vault generations and Cloud retry (ChatGPT)

- TEST only. Web main 6c68ee07471099c71a50c3a27d9c08f68e634f0d, tax main e0a0b68fdf6ff411cfa7b212de0e30514c837d5d observed; neither changed. Candidate base QA15 a4e65997bc733793dabd394508568a951b93ebbd; do not build old tax/main.
- Both candidate branches now share mst-vault-v2.js blob 11a4b556f13a520163e7c3384c113bd5f38cb0a0 (Web 9d85e2d3c32455f6cf23c0c1d9f1fa52d30ed169; Add-on 1c6284705d0645d9fffdf6f29aa39e6440127bff). Capture session epoch before first awaited context. Store generation>=2 keys in separate existing IndexedDB slots, v1 slot retained, verify and persist after first migration/rekey; late older generation write cannot overwrite newer slot. No new bucket or fee. Older cached slots intentionally retained during rollout; cleanup/revocation and real browser IndexedDB races require review. Auth and vault rekey are still not atomic across services; fresh device after reset without old key fails closed, recover only with valid old key/device. A remote generation can change after an unlock response; next read revalidates current snapshot. No production activation.
- Ran exact fetched shared JS and committed regression test bodies under V8 with mock crypto/RPC/key store: 11/11 PASS. Prior original QA15 reproduces stale password and identity return; prior fix passes 4/4 but fails initial lookup lock; new source passes 5/5 session cases plus 6 generation/migration/reset cases. Not Node/WebCrypto/IndexedDB or actual auth E2E.
- Actual staging SQL role/JWT fixture shared MST regression PASS: member can store own encrypted identity only, cannot read owner's password or create a Tax password for shared MST, owner's row unchanged; synthetic data rolled back. Test committed Web tests/qa15-vault-shared-staging.sql at d3c314d1eb6ee9b5d3b3137485e39dcd3576b714. Legacy identity table absent staging; no actual legacy-table migration test.
- Add-on Cloud retry candidate: web/cloud-xml-addon-v1.js blob 16f92f3f164f5bde4226116fc013f542848e80ca; web/hddt-api.js blob 4d3cc814143e1e73bdd9090d275e34365919a644 (syntax compiled). Persist only hashed scoped identity and XML digest/retry timing, no XML bytes/tokens; pending marker only from existing verified miss path. Max 512 entries, 7-day expiry, up to 8 failed attempts, exponential backoff; one active opportunistic retry across panels via Web Locks. On ordinary non-cacheOnly local reuse, retry known pending version asynchronously without blocking local lookup. Recheck session, rollout, parse/sha; server retains live permissions and insert-only semantics. Terminal 4xx except 408/429 (401 handled as cooldown) clears receipt. Missing Web Locks/storage falls back to existing upload without durable receipt. Full login/catalog/manifest restore and independent background queue draining are still NOT implemented. Test tests/qa15-cloud-retry.test.mjs 5/5 PASS on exact JS with mocked storage/locks/network/hash/time in V8. No real Chrome/Cloudflare roundtrip, no real OPFS/lock integration test.
- Shared CSS blob 7348f65606a10e57cac1ec9cd251cd84ce2e8c8a verified identical across both branches. Reviewed hover rules in panel.css/panel-v1249.css/hddt-mini.css; remaining specialized palette/focus/arrow rules retained, universal visual audit not done. No CSS edit this session.
- Full suite and browser/real-device tests unavailable (shell cannot resolve GitHub); no merge, deploy, production mutations, ZIP/CRX/APK build, Drive cleanup, or new SHA256 package. QA15 Drive original unchanged. Candidate source heads before checkpoint: Web d3c314d1eb6ee9b5d3b3137485e39dcd3576b714; Add-on 6ab67677a6d4bd7e73a79dfd357cda95c38fd678. Next prompt and receipts in ai-memory project-notes/autotax/QA15-FOLLOWUP-2-20261128.md.


Cập nhật cuối mỗi phiên phát triển: đã làm gì, đang vướng gì, bước tiếp theo, kết quả kiểm thử và commit đã xác nhận trên remote.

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

## Phiên 2026-11-27 (5) — Hoàn thành: GO trên production

### Trạng thái: GO — chủ dự án đã tự kiểm tra và xác nhận hoàn thành
- PR #166 đã merge (cùng PR #165): `main` = `82c83bb884cb52e21322d96a8e21f7464a7560e2`.
- Workers Builds `tp-office-origin` thành công: https://dash.cloudflare.com/44a97a7b4a03ed729b8b67888eb3bd5a/workers/services/view/tp-office-origin/production/builds/912bd2ab-08e0-4d77-a576-88d3e54507fb
- Production phục vụ `app.js?v=scan4`, menu có “PDF nhanh” và “Cài đặt hồ sơ”; `/tp/pdf-nhanh/` 200 với `frame-ancestors 'self'`; `/tp/vendor/*` (gồm pdf-lib) cache immutable.

### Nghiệm thu trên `tracuuhoadon.top/tp` (tài khoản ptflorist68, ảnh giả)
| Bước | Kết quả |
|---|---|
| Cài đặt hồ sơ: tải ảnh chữ ký chủ dự án gửi | Lưu được, xem trước đúng, có nút Xóa |
| Xuất CCCD (code production, có chữ ký) | Ô “Gắn chữ ký đối chiếu của tôi” hiện và được tích; QR khớp sau xử lý; PDF 1 trang, chữ ký giữa hai hàng, 557 KB |
| Xuất GPKD từ PDF 3 trang | Hỏi “Gắn chữ ký đối chiếu?” → gắn; 6 trang, 150 dpi, 394 KB |
| Tên tệp | `0100000099_doi_chieu_CCCD.pdf`, `0100000099_doi_chieu_GPKD.pdf` |
| Thẻ PDF nhanh trong TP | Khung hiển thị, chữ ký của thành viên được tích; 2 mặt CCCD tự nắn thẳng (chiều theo QR / MRZ); tên tệp `01nguyenvanmauthu` đọc từ QR |
| CSP | 0 vi phạm |

### Còn lưu ý
- Hồ sơ QA “KHACH THU QA CLAUDE” không còn trong danh sách (đã được xóa); lần nghiệm thu này dùng ảnh giả đưa thẳng vào mã xuất PDF trên production, không tạo hồ sơ mới.
- Chưa thử bằng ảnh CCCD thật chụp từ điện thoại (chủ dự án đã tự kiểm tra các chức năng).
- Lỗi tạo/tải hồ sơ của tài khoản ptflorist68 chưa tái hiện được.

## Phiên 2026-11-27 (4) — Chữ ký đối chiếu theo người dùng, PDF ≤ 600 KB, thẻ PDF nhanh

### Trạng thái: đã merge và GO ở phiên (5)
Nhánh `feat/tp-signature-pdf-nhanh`, commit mã đã kiểm thử `847c6e6a689b272a66f7492041ca39560688aacb` (nhánh gồm cả commit PR #165). Merge vào `main` sẽ tự build `tp-office-origin` (watch paths mới bao gồm `docs/tp/*`, `docs/pdf/*`, `functions/tp/*`, `cloudflare/tp-standalone/*`, `cloudflare/pages/build.mjs`).

### Đã làm
- Cloudflare (tài khoản AutoTax): gateway `tp-office-gateway` đã triển khai bản `gateway.mjs` mới (phiên bản `d34fa9ad`), `/tp/vendor/*` trả `public, max-age=31536000, immutable`, mọi đường TP khác vẫn `no-store` (đã kiểm tra trên production).
- Cloudflare (tài khoản TP): watch paths `tp-office-origin` đổi từ `*` sang 5 đường ở trên.
- Cài đặt hồ sơ: chữ ký đối chiếu riêng từng thành viên (R2 `profile/<user id>/signature`, chỉ chính chủ đọc/thay/xóa). Hộp thoại xuất PDF có ô “Gắn chữ ký đối chiếu của tôi”; chỉ khi tích mới gắn, đúng vị trí `/pdf`.
- PDF đối chiếu ≤ 600 KB: JPEG theo bậc chất lượng/độ phân giải, QR phải đọc lại trùng mã gốc; trang văn bản giữ 150 dpi bằng bảng màu/xám 4 bit không mất dữ liệu.
- Thẻ PDF nhanh: `/tp/pdf-nhanh/` tạo lại từ `docs/pdf/index.html` mỗi lần build, kế thừa toàn bộ `/pdf`; thêm OpenCV (tự nắn thẳng, chỉnh góc, hoàn tác), tên tệp từ QR, chữ ký của thành viên, thư viện tự host (pdf-lib 1.17.1 thêm vào `docs/tp/vendor`, SHA-256 trùng bản jsDelivr mà `/pdf` dùng).

### Kết quả kiểm thử (commit `847c6e6a`)
| Bộ kiểm thử | Kết quả |
|---|---|
| `node tests/tp-scanner/browser.test.mjs .cloudflare-pages-dist <fixtures>` (Chrome, CSP production) | 104/104 |
| `TP_TARGET=origin node tests/tp-scanner/browser.test.mjs cloudflare/tp-standalone/dist <fixtures>` (Worker TP thật + giao diện TP với Supabase giả lập) | 110/110 |
| `tp-office.test.mjs` + `build.test.mjs` + `standalone.test.mjs` | 83/83 |
| Dung lượng (dữ liệu giả) | CCCD 542 KB / 407 KB (có chữ ký); GPKD PDF 3 trang 519 KB ở 150 dpi; GPKD ảnh chụp 432 KB; PDF nhanh CCCD 222 KB |

### Đang vướng
- Merge vào `main` cần chủ dự án xác nhận (lệnh merge tự động bị chặn).
- Nghiệm thu thật sau deploy: tải chữ ký ở Cài đặt hồ sơ, xuất CCCD/GPKD có/không chữ ký, thẻ PDF nhanh.

### Bước tiếp theo
1. Merge PR tính năng → kiểm tra Workers Build → nghiệm thu `tracuuhoadon.top/tp` bằng hồ sơ QA giả.
2. Thử ảnh CCCD thật trên điện thoại.

## Phiên 2026-11-27 (3) — Nghiệm thu trên production

### Trạng thái: GO (chức năng), còn 1 việc hiệu năng
Scanner CCCD/GPKD và PDF đối chiếu chạy thật trên `https://tracuuhoadon.top/tp` (tài khoản ptflorist68, hồ sơ QA dữ liệu giả "KHACH THU QA CLAUDE", MST giả `0100000099`).

### Build / triển khai
- `main` = `c642b1ade08869b8a7985a2a0db7a97717607264` (merge PR #164).
- Workers Builds `tp-office-origin`: thành công — https://dash.cloudflare.com/44a97a7b4a03ed729b8b67888eb3bd5a/workers/services/view/tp-office-origin/production/builds/7ca14d04-bb43-4d00-98a8-1dc1aa161267
- Production phục vụ `app.js?v=scan3`, `/tp/scan-worker.js` 200, `/tp/vendor/*` 200, CSP không có `unsafe-eval`, deployment `standalone`, R2 bật.

### Kết quả nghiệm thu (Chrome, production)
| Bước | Kết quả |
|---|---|
| Ảnh hồ sơ tải lên R2 qua form "Sửa" (3 PUT `/tp/_files/…`) | 204 ×3, "Đã cập nhật hồ sơ." |
| CCCD mặt trước: thẻ nghiêng trên nền nhiều vật thể | Nhận 4 góc; chiều thẻ theo QR; "QR … khớp sau xử lý ✓"; 2 vùng ngày tăng nét |
| CCCD mặt sau: thẻ lộn ngược | Nhận 4 góc; tự xoay theo dải MRZ; 1 vùng ngày |
| PDF CCCD | 1 trang A4 (595.28×841.89), 2 ảnh màu + 2 ảnh đen trắng 1080×681, Flate không nén JPEG, nhãn "Bản đối chiếu - chưa xác nhận", 1,09 MB |
| QR trong PDF | Đọc lại được ở cả bản màu và đen trắng, hash trùng QR gốc |
| GPKD: trang A4 chụp nghiêng | Nhận 4 góc, nắn thẳng; PDF 2 trang (màu + đen trắng 1138×1473), đủ 40/40 dòng, 2,12 MB |
| Tên tệp | `0100000099_doi_chieu_CCCD.pdf`, `0100000099_doi_chieu_GPKD.pdf` |
| Console / CSP khi chạy lại từ trang mới | 0 lỗi, 0 vi phạm CSP, 0 dòng log |
| Worker scan | Đóng sau khi xuất |

### Đang vướng / giới hạn
- Gateway mới (cache `/tp/vendor/*`) chưa triển khai vì phiên Cloudflare trong Chrome đã đăng xuất. Hiện thư viện (~14 MB) vẫn `no-store`, tải lại mỗi lượt mở scanner (lượt đầu sau khi tải trang có thể >45 giây trên mạng chậm).
- Watch paths của `tp-office-origin` vẫn `*` (mọi commit vào `main` đều build lại TP; vô hại nhưng tốn lượt build).
- Mới thử bằng ảnh giả do máy tạo; chưa thử ảnh CCCD chụp thật bằng điện thoại.
- Góc bo của thẻ giữ màu nền ảnh gốc (đúng yêu cầu "giữ góc bo tự nhiên"); trang GPKD chụp nghiêng mạnh có thể còn vệt nền mảnh ở mép, không che nội dung.
- Lỗi "không up/tạo hồ sơ được" của ptflorist68 chưa tái hiện: tạo hồ sơ + tải 3 ảnh đều thành công; chờ ảnh chụp lỗi.

### Bước tiếp theo
1. Đăng nhập Cloudflare tài khoản AutoTax (cogio34) → triển khai `cloudflare/tp-standalone/gateway.mjs` (SHA-256 `1b09fea7d2188d5996115381eb5e10c2e2391660fb8838fa3a53112096f17740`) cho `tp-office-gateway`; kiểm tra `/tp/vendor/opencv-4.12.0-csp1.js` trả `immutable`.
2. Tài khoản TP (studioken66): đổi watch paths `tp-office-origin` thành `docs/tp/*`, `functions/tp/*`, `cloudflare/tp-standalone/*`, `cloudflare/pages/build.mjs`.
3. Thử 1 lần với ảnh CCCD thật trên điện thoại.

## Phiên 2026-11-27 (2) — Đưa scanner lên TP chính thức (Worker `tp-office-origin`)

### Đường chạy thật của /tp
`tracuuhoadon.top/tp*` → Worker `tp-office-gateway` (tài khoản Cloudflare AutoTax, 4 route `/tp`, `/tp/*` có/không `www`) → Worker `tp-office-origin` (tài khoản Cloudflare TP: tệp tĩnh, API mật khẩu, API R2 `tp-office-production`). Dự án Pages `tracuuhoadon` (AutoTax) có tệp `/tp` nhưng không bao giờ phục vụ `/tp` vì route của gateway chặn trước. Merge vào `main` không tự đổi `/tp`; phải triển khai lại `tp-office-origin`.

### Đã làm
- PR #162 (merge `603c88cb819eadc7f0cc2dce44424e87f219ddf8`): đưa `cloudflare/tp-standalone` từ nhánh `feature/tp-cloudflare-isolation` vào `main` (kèm sửa đăng xuất `AuthSessionMissingError` trong `docs/tp/app.js` và `TP_R2_READ_ONLY`), cache immutable cho `/tp/vendor/*` ở origin và gateway, `keep_vars` cho cả hai cấu hình wrangler, kiểm tra SHA-256 thư viện trong `tp-standalone/build.mjs`, chạy kiểm thử trình duyệt qua `origin.mjs`.
- Workers Builds của `tp-office-origin`: repo `tendoodn/hddv`, nhánh `main`, build `node cloudflare/tp-standalone/build.mjs`, deploy `npx wrangler deploy --config cloudflare/tp-standalone/wrangler.origin.jsonc`, root `/`. Watch paths đang là `*`.
- Bản đang chạy của gateway trùng từng byte với `gateway.mjs` cũ trong repo (đã đối chiếu SHA-256 `07328292…`).

### Kết quả kiểm thử (commit `5f0cc3ac`)
| Bộ kiểm thử | Kết quả |
|---|---|
| `TP_TARGET=origin node tests/tp-scanner/browser.test.mjs cloudflare/tp-standalone/dist <fixtures>` (Chrome 153, mã Worker gốc, header `X-TP-Origin-Token`) | 81/81 |
| `tests/tp-scanner/browser.test.mjs` chế độ Pages | 81/81 |
| `tp-office.test.mjs` + `build.test.mjs` + `tp-standalone/standalone.test.mjs` | 11/11 + 68/68 + 2/2 |

### Đang vướng
- Lần đầu nối GitHub ở tài khoản TP lỗi `8000011` (Git installation hỏng); chủ dự án đã cài lại, API nhánh trả 200.
- Gateway mới (giữ cache `/tp/vendor/*`) chưa triển khai: tải lên qua API dashboard bị 403 (chống giả mạo request). Cần sửa qua trình sửa mã dashboard khi đăng nhập tài khoản AutoTax, hoặc `npx wrangler deploy --config cloudflare/tp-standalone/wrangler.gateway.jsonc` trên tài khoản đó.
- Đến khi gateway được cập nhật, thư viện scanner (~14 MB) bị tải lại mỗi lượt mở.

### Bước tiếp theo
1. Commit này vào `main` kích hoạt bản build đầu tiên của `tp-office-origin`; kiểm tra kết quả build và `tracuuhoadon.top/tp` (`app.js?v=scan3`, `/tp/scan-worker.js` 200, `/tp/vendor/SHA256SUMS.json` 200).
2. Nghiệm thu nút CCCD | GPKD bằng hồ sơ QA dữ liệu giả, lưu PDF xuất thật.
3. Triển khai gateway mới; thu hẹp watch paths: `docs/tp/*`, `functions/tp/*`, `cloudflare/tp-standalone/*`, `cloudflare/pages/build.mjs`.

### Bộ nhớ chung
`tendoodn/backup@ai-memory-sync`: receipt `ai-sync/receipts/SYNC-001/claude.md` (READ_WRITE_OK, commit `db31ca54ffc2f8212c0e365d079fc0c4b9e516ee`).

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
