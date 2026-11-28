# PROMPT CODEX — Hoàn thành và đóng gói Add-on AutoTax chính thức (sau R138) — 28/11/2026

Dán nguyên văn cho Codex. Repo chính: `tendoodn/tax` (Add-on, thư mục nguồn `official/`). Repo Web: `tendoodn/hddv` (chỉ đọc để đối chiếu, không sửa trừ khi ghi rõ).

## 0. Bắt buộc trước khi làm
- Đọc bộ nhớ chung `tendoodn/backup`, nhánh `ai-memory-sync`, thư mục `ai-sync/`: `rules.md`, `tasks/ADDON-OFFICIAL.md` (file này), `receipts/R138/claude.md`, `tasks/ADDON-CLOUD-CHOOSE.md`. Ghi receipt claim `receipts/ADDON-OFFICIAL/codex.md` trước khi sửa.
- Không dùng GitHub Actions (bỏ qua mọi check Actions như "qa", "browser"). Add-on build/đóng gói trong môi trường Codex/ChatGPT. APK qua Vercel (không thuộc phiên này).
- Không đưa Cloud XML lên Add-on (chủ dự án đã tạm bỏ 27/11). Không đổi mẫu PDF dựng, không dùng PDF CQT làm PDF chính, PDF gốc trước rồi mới tới PDF dựng.
- Không force push, mỗi việc một commit, PR rồi mới merge. Không ghi bí mật/mật khẩu/khóa vào Git, log hay chat.

## 1. Hiện trạng đã có (không làm lại)
- Web (hddv main, 28/11): R138 gói 0–5, 7, 9 xong; gói 6 phần CSS xong. Bảng test cũ lỗi: `hddv/reports/r138-legacy-test-failures.txt` (42 test, không phải lỗi mới).
- `tax` main `7e68581`: gói 8 phần đồng bộ — `node scripts/sync-runtime-core.mjs --check` PASS.
- `node scripts/verify-shared-runtime-contract.mjs` còn lỗi phiên bản: `official/manifest.json` version `1.3.0.3` / version_name `1.3.0.3.a`; `docs/version.json`, README, `manifest.description` còn ghi `1.3.0.1`.
- PR đang mở ở `tax`: #79 "Add-on: nút Tra cứu" (`feat/addon-tra-cuu`, chữ "Tìm kiếm"→"Tra cứu" cho khớp Web), #78 CHECKPOINT/CHANGELOG (draft), #77 1.3.0.3.b tên file tải về (draft), #76/#75 OTP email (draft), #74 chia sẻ MST độc lập (draft), #72 bảo vệ trang (open), #70/#54/#53 NO-GO/thử nghiệm.

## 2. Việc cần làm (theo thứ tự)
1. **Chốt phạm vi phát hành.** Liệt kê PR #72–#79 kèm khuyến nghị gộp/không gộp và lý do (rủi ro, đã test chưa). Hỏi chủ dự án **một lần, gộp các câu hỏi**, rồi làm theo trả lời. Mặc định nếu không có trả lời: gộp #79 (đã kiểm), #78 (tài liệu); không gộp các bản NO-GO/thử nghiệm.
2. **Chốt phiên bản** (ví dụ `1.3.1.0`, hỏi trong bước 1): cập nhật đồng loạt `official/manifest.json` (version, version_name, description), `docs/version.json`, README, `official/index.html` (chuỗi `V<version>`), `official/autotax-contract.js`; chạy `node scripts/sync-runtime-core.mjs --write` rồi `--check`, `node scripts/verify-shared-runtime-contract.mjs` phải PASS. Nếu Web hddv cũng phải hiển thị số phiên bản mới (contract dùng chung) thì đồng bộ `hddv/docs/autotax-contract.js` qua PR riêng ở hddv.
3. **Nạp lười side panel** (R138 gói 8 còn lại, ưu tiên nhẹ RAM): side panel đang nạp 32 script ≈ 967 KB lúc mở (`web/pdf.js` 251 KB, `captcha-svg-templates.js` 159 KB, `report.js` 77 KB…). Làm như Web `hddv/docs/web/pdf-stack-v1.js`: bộ PDF và bộ xuất chỉ nạp khi bấm Xem/PDF gốc/xuất (giữ đúng thứ tự), nạp sẵn khi rảnh; CAPTCHA templates nạp khi cần giải CAPTCHA. Kiểm: Xem PDF, PDF gốc, xuất ZIP/Excel/XML, Tra cứu có CAPTCHA tự động vẫn chạy; đo dung lượng JS lúc mở side panel trước/sau.
4. **Đồng bộ hành vi Web đã chốt 28/11** (chỉ phần không dùng Cloud): nút "Tra cứu"; tag đỏ "HĐ thiếu XML"; quy tắc Tạo nhanh hồ sơ MST nếu Add-on có tính năng nhập file (dùng `createGrantBudget`/`planQuickGrants` của `hddv/docs/web/mst-quick-excel-v1.js`). Không đưa "Chọn" đọc Cloud lên Add-on.
5. **Kiểm thử trong môi trường Codex:** `node scripts/verify-current-release.mjs`, `node scripts/verify-shared-runtime-contract.mjs`, `node scripts/verify-official-security-v12418.mjs`, các test `*.test.mjs` liên quan; nạp unpacked `official/` vào Chrome thật: đăng nhập, Tra cứu 1 MST, Xem PDF, PDF gốc, xuất ZIP có PDF, đăng xuất. Ghi số pass/fail thật, không báo PASS khi chưa chạy.
6. **Đóng gói chính thức:** tạo ZIP (và CRX nếu đủ khóa ký — khóa không được đưa vào Git/chat), ghi phiên bản, SHA-256, kích thước, link tải trên thư mục Google Drive chủ dự án chỉ định (không commit ZIP/CRX vào Git, theo `tax/.gitignore`). Không đóng gói được thì ghi rõ lý do.
7. **Gói 6 còn lại (hddv, có thể làm sau Add-on):** 42 test trong `hddv/reports/r138-legacy-test-failures.txt` — chuyển sang kiểm hành vi (DOM id/route/cache/PDF rules) hoặc xóa có ghi lý do trong CHANGELOG; giữ nguyên các kiểm bảo mật/PDF/TP. Một số lỗi do thay đổi có chủ đích 28/11: Zalo dưới thanh đầu trang (không còn ở mép trên), logo v14 thu nhỏ từ v13 (SHA v13 vẫn giữ cho og:image/signin), `/gioi-thieu` sinh từ `/signin`.

## 3. Cuối phiên (bắt buộc)
- `CHECKPOINT.md` + `CHANGELOG.md` ở repo đã sửa: việc đã làm, phần vướng, bước tiếp theo, lệnh test + kết quả, SHA đã test, commit mới nhất trên remote (`git ls-remote`).
- Gói cài: phiên bản, SHA-256, link tải (hoặc lý do chưa có).
- Receipt `ai-sync/receipts/ADDON-OFFICIAL/codex.md` + cập nhật `ai-sync/tasks/ADDON-OFFICIAL.md` cho phiên sau; đọc lại remote xác nhận đã ghi.
