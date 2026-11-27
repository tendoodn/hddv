# Prompt phiên Codex R138 — Quy tắc hồ sơ MST nhanh, tối ưu tốc độ & sửa chèn lấp `/`, `/lite`, `/gioi-thieu`

> Dán nguyên văn phần dưới vào Codex. Repo chính: `tendoodn/hddv` (Web). Repo phụ: `tendoodn/tax` (Add-on, chỉ phần mã dùng chung ở gói 7).

---

Bạn là kỹ sư frontend/hiệu năng cho AutoTax (Web: https://tracuuhoadon.top, Cloudflare Pages build từ `tendoodn/hddv/main`, thư mục nguồn `docs/`, build bằng `node cloudflare/pages/build.mjs`). Trước khi làm: đọc bộ nhớ chung ChatGPT/Claude/Codex (repo `tendoodn/backup`, nhánh `ai-memory-sync`, thư mục `ai-sync/`: nhiệm vụ đang chờ, checkpoint mới nhất), rồi đọc `README.md`, `CHECKPOINT.md`, `reports/audit-r138-20261127.md`.

**Phối hợp:** biên bản bàn giao của Claude: `ai-sync/receipts/SESSION-20261127T134842Z-R138-WEB-AUDIT/claude.md`. Trước khi sửa, ghi receipt claim R138 của bạn. Nếu nhánh `feature/cloud-xml-sync` chưa merge vào `main`, không sửa chồng file của nhánh đó; làm gói 0 trước (chỉ chạm `docs/web/mst-quick-excel-v1.js`, `docs/web/query-controls-v1.js`, chữ trong hộp thoại `#atMstQuick`), các gói còn lại làm sau khi XML đã merge hoặc rebase lên `main` mới nhất.

**Hạ tầng build (chủ dự án xác nhận):** dự án **không dùng GitHub Actions** — bỏ qua mọi workflow trong `.github/` và không coi lỗi Actions là lỗi. Web build bằng Cloudflare Pages khi push nhánh; Add-on build trong môi trường Codex/ChatGPT; APK build qua Vercel. Mọi test chạy trực tiếp trong môi trường của bạn.

## Mục tiêu
Sửa lỗi giao diện chèn lấp và làm nhanh rõ rệt `/` (Web), `/lite/` (PWA), `/gioi-thieu/` **mà không đổi chức năng, dữ liệu hay giao diện đã duyệt** ngoài các lỗi được liệt kê.

## Phạm vi
- ĐƯỢC sửa: `docs/index.html`, `docs/lite/**`, `docs/gioi-thieu/**`, `docs/web/**` (trừ logic PDF nêu dưới), `docs/*.js|css` dùng bởi 3 trang này, `docs/sw.js`, `docs/lite/sw.js`, `docs/_headers`, `cloudflare/pages/**`, `tools/qa/**`, `tests/**`, `scripts/**`.
- KHÔNG đụng: `/tp`, `/baogia`, `/mst`, `/pdf`, `/k`, `/hddt` (`docs/tp/**`, `docs/baogia/**`, `docs/mst*`, `docs/pdf/**`, `docs/k/**`, `docs/hddt/**`, `functions/tp/**`, `tp-rust/**`, `supabase/tp/**`), DNS, `CNAME`, Cloudflare domain.
- `/signin` dùng chung bộ cảnh với `/gioi-thieu`: chỉ được thay đổi khi cần để hai trang dùng chung 1 bộ cảnh, và phải giữ nguyên hình ảnh/chuyển động hiện tại.

## Quy tắc bắt buộc (không được hồi quy)
1. Quy tắc PDF trong README: PDF gốc trước, PDF dựng AutoTax nếu không có, **không** dùng PDF CQT, mỗi hóa đơn đúng 1 file trong PDF.zip. **Không đổi byte** mẫu PDF, chữ ký, watermark, ảnh nhúng trong `docs/web/pdf.js` (212 KB base64 là ảnh mẫu) — chỉ được đổi **thời điểm nạp** file.
2. Không đưa mật khẩu Thuế, khóa giải mã hay PDF nhà phát hành lên Supabase. Không thêm secret vào mã.
3. Mỗi thay đổi CSS/JS phải bump `?v=` (hoặc tên file hash) ở **mọi** nơi tham chiếu, gồm `sw.js` và `lite/sw.js`.
4. Không báo GO/"hoàn thành" cho thay đổi giao diện khi chưa có kiểm thử thật; ghi rõ "chờ xác nhận thiết bị".
5. Làm trên nhánh mới từ `main` mới nhất (27/11 tối là `976ff2f`, các commit mới chỉ thuộc TP), mỗi gói việc một commit, mở PR (draft). Không push thẳng `main`.
6. Báo cáo, prompt và công cụ kiểm thử `tools/qa/` đang nằm ở nhánh `audit/r138-web-perf-ui` (PR #163, chỉ tài liệu). Bước đầu tiên: `git fetch origin audit/r138-web-perf-ui && git merge --no-ff origin/audit/r138-web-perf-ui` vào nhánh làm việc của bạn.

## Gói việc (làm theo thứ tự 0 → 9, mỗi gói tự kiểm thử xong mới sang gói sau)

### Gói 0 — Quy tắc "Tạo nhanh hồ sơ" MST (nghiệp vụ, làm trước)
File: `docs/web/mst-quick-excel-v1.js` (đọc Excel, cột D "Kích hoạt MST"), `docs/web/query-controls-v1.js` (`importQuick`, hộp thoại `#atMstQuick` trong `docs/index.html` và `docs/lite/index.html`). Máy chủ `public.addon_set_allowed_msts_v115` đã chặn vượt hạn mức (`mst_capacity_reached`) — giữ làm chốt chặn cuối, không sửa ngữ nghĩa.

Quy tắc:
1. **Cột D để trống = "Không kích hoạt"** (mặc định không cấp quyền). Hiện tại dòng trống cột D bị báo lỗi "Chọn Kích hoạt MST hoặc Không kích hoạt" → đổi thành tạo hồ sơ bình thường, không cấp quyền. Giá trị khác ngoài 2 lựa chọn và ô trống vẫn báo lỗi.
2. MST chưa cấp quyền: **không hỏi trong lúc nhập file**. Lần đăng nhập / lần tra cứu sau, app hỏi cấp quyền theo luồng hiện có (`docs/web/web.js` quanh dòng 642, 685–740: "Khi tra cứu MST đầu tiên, AutoTax sẽ hỏi cấp phép"). Kiểm tra luồng này thật sự hiện ra cho các MST tạo từ file với trạng thái chưa cấp.
3. **Không vượt số MST đã mua.** Trước vòng lặp, lấy hạn mức còn lại = số MST của gói đang hiệu lực − số MST đang được cấp quyền (dùng dữ liệu tài khoản hiện có, vd. `packages.mst.active_quantity` và `addon_list_my_mst_assignments`). Duyệt các dòng chọn "Kích hoạt MST" **theo thứ tự dòng trong file**: chỉ cấp cho đủ số còn lại; các dòng sau vẫn **tạo hồ sơ nhưng không cấp quyền** dù file ghi "Kích hoạt MST". Ví dụ: mua 5 MST, chưa cấp MST nào, file 6 dòng đều chọn kích hoạt → dòng 1–5 được cấp, dòng 6 không cấp.
4. Dòng bị bỏ qua (MST đã có, đã có mật khẩu trong kho) hoặc tạo lỗi **không** tiêu hạn mức.
5. Báo cáo từng dòng rõ ràng: "Đã tạo hồ sơ, đã cấp quyền" / "Đã tạo hồ sơ, không cấp quyền (để trống hoặc chọn Không kích hoạt)" / "Đã tạo hồ sơ, không cấp quyền vì đã dùng hết N MST của gói". Dòng vượt hạn mức **không** tính là lỗi hay "chưa hoàn tất". Dòng tổng: thêm "Đã cấp quyền X · Chưa cấp Y".
6. Nếu máy chủ vẫn trả `mst_capacity_reached` (vd. đổi gói giữa chừng): dừng cấp cho các dòng còn lại, ghi như mục 5, không xóa hồ sơ đã tạo.
7. Cập nhật chữ trong hộp thoại và file mẫu: "Để trống cột Kích hoạt MST = Không kích hoạt. Chỉ kích hoạt tối đa số MST còn lại trong gói; MST chưa kích hoạt có thể cấp quyền sau khi đăng nhập."
8. Tách phần quyết định thành hàm thuần (vd. `planQuickGrants(rows, remaining)`) và thêm test Node: cột D trống → không cấp; 5 hạn mức + 6 dòng kích hoạt → dòng 6 không cấp; dòng trùng không tiêu hạn mức; hạn mức 0 → không dòng nào được cấp. Add-on hiện chưa có tính năng này; nếu sau này thêm thì dùng chung hàm.
9. Bump `?v=` cho 2 file JS ở `index.html`, `lite/index.html`, `sw.js`, `lite/sw.js`.
- Nghiệm thu: test mới pass; thử tay với file 6 dòng trên tài khoản staging có gói 5 MST (Supabase `autotax-staging` `vzunqerkttcctnxzmfot`) — không dùng tài khoản khách thật.

### Gói 1 — Sửa lỗi JS (P0)
- `docs/password-toggle.js:32`: `DOMContentLoaded` đang truyền Event vào `attach(root)` → TypeError. Sửa thành `()=>attach()`. **Kiểm tra**: không ô mật khẩu nào có 2 nút mắt (ô đã có `.at-password-eye`, `.password-wrap`, `.at-edit-secret`, `.at-password-reveal` phải giữ nguyên), `#gdtPassword` vẫn bị bỏ qua.
- Nghiệm thu: console sạch lỗi trên `/`, `/lite/`, `/gioi-thieu/`, `/signin/` ở 6 khổ của `tools/qa/ui-audit.mjs`.

### Gói 2 — Chèn lấp giao diện (P0)
- `#extensionHeaderDownloadBtn` ("Tải Extension Chrome") bị cắt chữ ở desktop 1280/1440: cho phép xuống dòng hoặc rút nhãn, không cắt chữ.
- Sidebar đóng trên mobile/tablet: thêm `inert` (và `aria-hidden`) khi đóng, gỡ khi mở; nút mở/đóng vẫn hoạt động.
- `#autotaxZaloSlide`: không đè header ở 768/390/360 (đặt dưới header hoặc thu gọn khi cuộn).
- `/gioi-thieu` 390px: header dính không được che đầu hero (`padding-top`/`scroll-margin-top` bằng chiều cao header).
- `/gioi-thieu` 768px: rail 01–09 không đè thẻ demo; thẻ "Team workspace"/"PDF đúng nguồn", điện thoại demo không che chữ thật (chú thích "MINH HỌA GIAO DIỆN · SỐ LIỆU GIẢ LẬP", "Hóa đơn gần đây").
- Nghiệm thu: `tools/qa/ui-audit.mjs` báo `overlaps=0` (trừ cặp `input#webLoginPassword`/`button.at-password-eye` là thiết kế), `clipped=0`, `horizontalOverflow=false` cho 4 route × 6 khổ. Đính kèm ảnh trước/sau.

### Gói 3 — Bớt việc thừa trên luồng chính (P0)
- `docs/dialog-lock-v122.js`, `docs/app-runtime-v123.js`, `docs/password-toggle.js`: không quét toàn trang ở mỗi mutation. Chỉ xử lý `addedNodes` là element, gộp bằng `requestAnimationFrame`/microtask, hoặc dùng event delegation (`cancel`/`click` trên `document`, capture) thay vì gắn từng dialog.
- Hoạt ảnh vô hạn (`#atLiquidGlass`, LED `@keyframes atSidebarOriginalLedTravel` trên 5 nút, cảnh `/gioi-thieu`): tạm dừng khi `document.hidden`, khi `prefers-reduced-motion: reduce`, và với LED chỉ chạy khi `:hover`/`:focus-visible` (giữ nguyên màu, độ dày 1.5px, chu kỳ 3.8s khi chạy). Ưu tiên cách xoay bằng `transform` của pseudo-element thay vì đổi biến góc `conic-gradient` mỗi khung.
- Nghiệm thu: bảng 2.000 dòng giả lập trong `/` cuộn không có long task >50 ms do observer (đo bằng Performance panel hoặc PerformanceObserver), `runningAnimations` lúc đứng yên ≤1 trên desktop.

### Gói 4 — Nạp lười & thứ tự script (P1)
- Dùng `docs/web/lazy-modules-v130.js` để nạp **khi người dùng bấm PDF/Chụp nhanh/xuất lần đầu**: `web/pdf.js`, `web/issuer-reference-provider-registry.js`, `web/issuer-reference-core.js`, `web/issuer-standalone.js`, `web/issuer-pdf.js`, `web/pdf-source.js`, `web/pdf-preview-v120a.js`, `web/vinvoice-bridge.js`, `web/issuer-archive.js`, `web/zip.js`, `web/tendoo-import.js` (kiểm tra từng file có được gọi lúc khởi động không; file nào cần ngay thì giữ). Hiện trạng thái "Đang tải bộ PDF…" khi chờ.
- Các script còn lại: `defer` nếu không cần trước khi vẽ (giữ đồng bộ `auth-start-v19.js`, `theme-browser-v13.js`, `autotax-contract.js`, `mobile-rules-v126.js` ở `<head>`).
- Tự lưu `@supabase/supabase-js@2.76.1` (UMD) cùng origin (`docs/vendor/`), giữ fallback hiện có.
- Nghiệm thu: JS tải lúc mở `/` ≤ 500 KB thô; tải PDF.zip, PDF gốc qua Add-on, Excel/XML/HTML, Chụp nhanh vẫn chạy (kiểm bằng các test `scripts/qa-*.test.mjs` liên quan và thao tác tay).

### Gói 5 — Build gộp, cache dài hạn, service worker (P2)
- Thêm bước trong `cloudflare/pages/build.mjs` (Node 20, không npm): với mỗi trang `/`, `/lite/`, `/gioi-thieu/`, gộp CSS theo **đúng thứ tự hiện tại** thành 1 file `*.<hash>.css`, gộp JS đồng bộ thành gói `core`/`workspace` giữ đúng thứ tự thực thi; rút gọn an toàn (bỏ comment/khoảng trắng). Tên file có hash nội dung.
- `_headers`: file có hash → `Cache-Control: public, max-age=31536000, immutable`; HTML giữ `no-store`.
- `sw.js` và `lite/sw.js`: danh sách precache **sinh tự động** từ build (chỉ file trang đó dùng; bỏ `pdf-demo-*.jpg/png` của /signin khỏi cache workspace); file có hash dùng cache-first/stale-while-revalidate; navigation vẫn network-first; xóa cache cũ khi activate.
- Nghiệm thu: `/` ≤ 15 request lúc mở lần đầu; lần mở thứ hai (có SW) không tải lại file tĩnh; F5 sau khi deploy bản mới nhận bản mới (đổi hash).

### Gói 6 — Gộp CSS & thay kiểm thử ghim chuỗi (P3, có thể tách PR riêng)
- 26 file CSS + 19 khối `<style>` của `/` và `/lite/` (2.222 rule, 4.504 `!important`): gộp thành `tokens` (màu sáng/tối) + `layout` + `components`, gỡ rule bị đè hoàn toàn, giảm `!important`. Làm từng nhóm selector, so ảnh chụp trước/sau ở 6 khổ (sai khác pixel phải giải thích được).
- `cloudflare/pages/build.mjs` có 168 assert ghim chuỗi CSS/JS cụ thể: chuyển các assert về **hành vi** (DOM id tồn tại, route, cache, PDF rules) và kiểm thử ảnh/bố cục bằng `tools/qa/ui-audit.mjs`; giữ nguyên các assert bảo mật/PDF/TP.
- Sửa hoặc xóa test cũ: hiện 79/236 test fail, 7 cancelled. Mỗi test xóa phải ghi lý do trong CHANGELOG. Mục tiêu: toàn bộ test pass.
- Nghiệm thu: style recalc của `/` ở CPU ×4 ≤ 100 ms (`tools/qa/perf-probe.mjs`), không đổi giao diện ngoài lỗi đã liệt kê.

### Gói 7 — `/gioi-thieu` = `/signin` bỏ phần đăng nhập (P4)
**Chủ dự án đã chốt:** giữ nguyên `/signin` (bản chuẩn, không đổi). `/gioi-thieu` phải giống hệt `/signin` (cùng cảnh, cùng chuyển động, cùng nội dung) **trừ phần đăng nhập**: bỏ thẻ form đăng nhập/đăng ký/quên mật khẩu và script xác thực; chỗ đó thay bằng nút "Đăng nhập" dẫn tới `/signin/`.
- Không duy trì hai bản: sinh `/gioi-thieu/index.html` từ `/signin/index.html` lúc build (đánh dấu khối đăng nhập bằng comment/thuộc tính rồi cắt bỏ), hoặc dùng chung file CSS/JS. Xóa `/assets/desktop-cinematic-scenes-v5.*` và các bản cảnh cũ không còn trang nào dùng.
- `/gioi-thieu` không được nạp Supabase/auth script, không chuyển hướng khi đã/ chưa đăng nhập; giữ `canonical`, `title`, meta SEO của trang giới thiệu.
- Tách data-URI lặp (logo SVG base64) và CSS/JS nội tuyến lớn ra file có hash dùng chung cho cả hai trang (không đổi hình ảnh `/signin`; cập nhật assert khóa SHA trong `build.mjs` tương ứng và ghi lý do).
- `content-visibility:auto` + `contain-intrinsic-size` cho các cảnh ngoài màn hình; giảm `backdrop-filter`/blur (39 phần tử) khi `prefers-reduced-transparency` hoặc máy yếu — áp dụng cho cả hai trang, hình hiển thị bình thường không đổi.
- Sửa chèn lấp đã nêu ở gói 2 cho `/gioi-thieu` trên chính bộ cảnh dùng chung.
- Nghiệm thu: HTML `/gioi-thieu/` < 60 KB; desktop render phần mềm ≥ 30 FPS; điện thoại không đổi hình.

### Gói 8 — Mã dùng chung Web ↔ Add-on (P5, repo `tendoodn/tax`)
- `tax/docs/` là bản sao Web cũ: 58 file trùng tên khác nội dung với `hddv/docs`/`tax/official` → CI `AutoTax shared runtime parity` đỏ. Chọn một nguồn sự thật (đề xuất: `tax/shared/` cho module chung, sync sang `official/web/` và `hddv/docs/web/` bằng `scripts/sync-runtime-core.mjs`), xóa hoặc tự sinh `tax/docs/`.
- Side panel Add-on nạp 32 script ≈ 967 KB lúc mở (`web/pdf.js` 251 KB, `captcha-svg-templates.js` 159 KB, `report.js` 77 KB…): nạp lười như gói 4.
- Đồng bộ phiên bản: `official/manifest.json` = 1.3.0.3 nhưng README/`description` = 1.3.0.1.
- Nghiệm thu: `node scripts/sync-runtime-core.mjs --check` và `node scripts/verify-shared-runtime-contract.mjs` pass.

### Gói 9 — Supabase (P6)
- Advisors trên DB thật (27/11): không có lỗi RLS initplan; cần làm: index cho 9 khóa ngoại chưa có index (danh sách trong báo cáo mục 6), đánh giá 12 index chưa dùng (chỉ xóa khi chắc chắn), bật leaked-password protection (việc của chủ dự án trong Dashboard Auth — chỉ ghi hướng dẫn).
- Làm migration trên `autotax-staging` (`vzunqerkttcctnxzmfot`) trước, chạy lại advisors, rồi mới đề xuất áp dụng production; ghi vào một thư mục migration duy nhất.
- Lập bảng Edge Function đang deploy (`supabase functions list`) và xóa bản sao không deploy (`autotax-web-gateway`, `autotax-mst-lookup`, `autotax-sepay-v200`, `autotax-admin-delete-account` có 2–3 bản khác nhau).
- Không chạy lệnh phá dữ liệu; migration phải có cách hoàn tác.

## Cách kiểm thử (chạy trực tiếp, không qua GitHub Actions)
```bash
node --test cloudflare/pages/build.test.mjs
node cloudflare/pages/build.mjs --mode=staging
python3 tools/qa/serve.py .cloudflare-pages-dist 8787 &
npm i --no-save playwright@1 && npx playwright install chromium   # nếu máy chưa có; node_modules đã bị .gitignore
node tools/qa/ui-audit.mjs http://127.0.0.1:8787 ./qa-out        # ảnh + qa-out/report.json
node tools/qa/perf-probe.mjs http://127.0.0.1:8787               # số đo CPU x4
node --test cloudflare/pages/*.test.mjs tests/*.test.mjs scripts/*.test.mjs
```
Số mốc trước khi sửa (R137, 27/11/2026): `/` 80 request, ~1,55 MB thô; CPU ×4: script 199 ms, style 282 ms, tổng 1.376 ms; `/lite/` tổng 1.128 ms; `/gioi-thieu/` tổng 1.056 ms.
Ghi chú: `ui-audit.mjs` thay Supabase bằng bản giả offline để vẽ khung đã đăng nhập (không có dữ liệu thật). Kiểm thử thật trên máy người dùng vẫn bắt buộc trước khi báo GO.

## Cuối phiên (bắt buộc)
1. Cập nhật `CHECKPOINT.md` và `CHANGELOG.md` (ở cả repo nào đã sửa): việc đã làm, phần còn vướng, bước tiếp theo.
2. Ghi kết quả kiểm thử (số pass/fail từng lệnh ở trên, số đo perf trước/sau), link CI/CD (check run Cloudflare Pages, Vercel cho APK), **SHA đã kiểm thử** và **commit mới nhất đã xác nhận trên remote** (`git ls-remote origin <nhánh>`).
3. Web: ghi link preview Cloudflare của nhánh (`https://<hash>.tracuuhoadon.pages.dev` từ check run "Cloudflare Pages: tracuuhoadon"). Add-on/APK chỉ đóng gói khi hạng mục được phép: kèm phiên bản, SHA-256, link tải; theo `tax/.gitignore`, gói cài chỉ đưa lên thư mục Google Drive đã chỉ định (không commit ZIP/CRX/APK vào Git). Nếu không đóng gói được thì ghi rõ lý do. APK build qua Vercel (lần gần nhất báo `build-rate-limit`); Add-on build trong môi trường Codex/ChatGPT.
4. Ghi receipt vào bộ nhớ chung `tendoodn/backup` (nhánh `ai-memory-sync`, `ai-sync/`): tiến độ, commit, kết quả kiểm thử, lỗi tồn đọng, nhiệm vụ bàn giao.
