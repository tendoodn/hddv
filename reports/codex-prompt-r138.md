# Prompt phiên Codex R138 — Tối ưu tốc độ & sửa chèn lấp `/`, `/lite`, `/gioi-thieu`

> Dán nguyên văn phần dưới vào Codex. Repo chính: `tendoodn/hddv` (Web). Repo phụ: `tendoodn/tax` (Add-on, chỉ phần mã dùng chung ở gói 7).

---

Bạn là kỹ sư frontend/hiệu năng cho AutoTax (Web: https://tracuuhoadon.top, Cloudflare Pages build từ `tendoodn/hddv/main`, thư mục nguồn `docs/`, build bằng `node cloudflare/pages/build.mjs`). Trước khi làm, đọc `README.md`, `CHECKPOINT.md`, `reports/audit-r138-20261127.md`.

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
5. Làm trên nhánh mới từ `main` mới nhất, mỗi gói việc một commit, mở PR (draft). Không push thẳng `main`.

## Gói việc (làm theo thứ tự, mỗi gói tự kiểm thử xong mới sang gói sau)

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

### Gói 7 — `/gioi-thieu` nhẹ và dùng chung bộ cảnh (P4)
- Tách 179 KB data-URI (logo SVG base64 lặp) thành file ảnh/SVG dùng chung; tách 116 KB CSS + 24 KB JS nội tuyến thành file có hash.
- Hai trang đang dùng hai bản bộ cảnh khác nhau: `/signin` dùng `/signin/r28/desktop-cinematic-scenes-v5.*` (được `build.mjs` khóa SHA theo R28/R44), `/gioi-thieu` dùng `/assets/desktop-cinematic-scenes-v5.*`. Hỏi chủ dự án chọn bản chuẩn trước khi gộp; không đổi chuyển động đã duyệt.
- `content-visibility:auto` + `contain-intrinsic-size` cho các cảnh ngoài màn hình; giảm `backdrop-filter`/blur (39 phần tử) trên máy không có GPU hoặc `prefers-reduced-transparency`.
- Nghiệm thu: HTML `/gioi-thieu/` < 60 KB; desktop render phần mềm ≥ 30 FPS; điện thoại không đổi hình.

### Gói 8 — Mã dùng chung Web ↔ Add-on (P5, repo `tendoodn/tax`)
- `tax/docs/` là bản sao Web cũ: 58 file trùng tên khác nội dung với `hddv/docs`/`tax/official` → CI `AutoTax shared runtime parity` đỏ. Chọn một nguồn sự thật (đề xuất: `tax/shared/` cho module chung, sync sang `official/web/` và `hddv/docs/web/` bằng `scripts/sync-runtime-core.mjs`), xóa hoặc tự sinh `tax/docs/`.
- Side panel Add-on nạp 32 script ≈ 967 KB lúc mở (`web/pdf.js` 251 KB, `captcha-svg-templates.js` 159 KB, `report.js` 77 KB…): nạp lười như gói 4.
- Đồng bộ phiên bản: `official/manifest.json` = 1.3.0.3 nhưng README/`description` = 1.3.0.1.
- Nghiệm thu: `node scripts/sync-runtime-core.mjs --check` và `node scripts/verify-shared-runtime-contract.mjs` pass.

### Gói 9 — Supabase (P6, chỉ làm khi có quyền DB thật)
- Chạy Supabase advisors (security + performance) trên `lggtdlxztweyyzdcjkbg` và lưu kết quả.
- Migration mới (đánh số kế tiếp, một nơi duy nhất): `alter policy` 7 policy trong `001_addon_license_portal.sql` (dòng 144–155) dùng `(select auth.uid())` và `(select public.addon_is_admin())`, giữ nguyên ngữ nghĩa.
- Lập bảng Edge Function đang deploy (`supabase functions list`) và xóa bản sao không deploy (`autotax-web-gateway`, `autotax-mst-lookup`, `autotax-sepay-v200`, `autotax-admin-delete-account` có 2–3 bản khác nhau).
- Không chạy lệnh phá dữ liệu; migration phải có cách hoàn tác.

## Cách kiểm thử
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
2. Ghi kết quả kiểm thử (số pass/fail từng lệnh ở trên, số đo perf trước/sau), link CI/CD (check run Cloudflare Pages, GitHub Actions nếu chạy được), **SHA đã kiểm thử** và **commit mới nhất đã xác nhận trên remote** (`git ls-remote origin <nhánh>`).
3. Web: ghi link preview Cloudflare của nhánh (`https://<hash>.tracuuhoadon.pages.dev` từ check run "Cloudflare Pages: tracuuhoadon"). Add-on/APK chỉ đóng gói khi hạng mục được phép: kèm phiên bản, SHA-256, link tải; theo `tax/.gitignore`, gói cài chỉ đưa lên thư mục Google Drive đã chỉ định (không commit ZIP/CRX/APK vào Git). Nếu không đóng gói được thì ghi rõ lý do (hiện tại: GitHub Actions bị chặn do thanh toán, Vercel bị giới hạn số lần build).
