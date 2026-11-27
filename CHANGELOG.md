# CHANGELOG — tendoodn/hddv

Ghi theo phiên phát triển, mới nhất ở trên. Mỗi phiên ghi: việc đã làm, phần còn vướng, bước tiếp theo, kiểm thử, SHA.

## R138-AUDIT lượt 2 — 27/11/2026 20:40 (Claude)
**Loại:** tài liệu; không đổi mã chạy.

Đã làm
- Theo quyết định chủ dự án: bỏ GitHub Actions khỏi quy trình (Web: Cloudflare Pages; Add-on: môi trường Codex/ChatGPT; APK: Vercel).
- Prompt Codex thêm **gói 0 – quy tắc "Tạo nhanh hồ sơ" MST** (cột Kích hoạt trống = không cấp; chỉ cấp tối đa số MST còn lại của gói theo thứ tự dòng; phần vượt tạo hồ sơ nhưng không cấp; hỏi cấp quyền khi đăng nhập sau).
- Gói 7 viết lại: giữ `/signin`; `/gioi-thieu` = `/signin` bỏ phần đăng nhập, một nguồn duy nhất.
- Đã nối Supabase thật và chạy advisors: không có lỗi RLS initplan (bỏ phát hiện cũ về 7 policy); 9 khóa ngoại thiếu index; 12 index chưa dùng; leaked-password protection tắt; mọi RPC admin đều kiểm tra quyền.

Kiểm thử
- Preview Cloudflare `e813b34` success: https://audit-r138-web-perf-ui.tracuuhoadon.pages.dev
- Không chạy lại test (không đổi mã); kết quả lượt 1 vẫn áp dụng.

Còn vướng
- Chưa truy cập được `tendoodn/backup` (bộ nhớ chung) từ phiên Claude.

## R138-AUDIT — 27/11/2026 (Claude)
**Loại:** kiểm toán, không đổi mã chạy, không ảnh hưởng production.

Đã làm
- Thêm `reports/audit-r138-20261127.md`: lỗi giao diện/chèn lấp, nguyên nhân chậm, mã trùng, SQL, phương án tối ưu P0–P6 cho `/`, `/lite/`, `/gioi-thieu/`.
- Thêm `reports/codex-prompt-r138.md`: 9 gói việc cho Codex kèm tiêu chí nghiệm thu và nghĩa vụ cuối phiên.
- Thêm `tools/qa/ui-audit.mjs` (chồng lấn, cắt chữ, tràn ngang, nút nhỏ, hoạt ảnh vô hạn, FPS; 6 khổ gồm PWA standalone), `tools/qa/perf-probe.mjs` (CPU ×4), `tools/qa/serve.py`. Thư mục `tools/` không nằm trong `docs/` nên không được phát hành lên web.
- Thêm `CHECKPOINT.md`, `CHANGELOG.md`.

Phát hiện chính
- Lỗi JS mỗi lần tải `/`, `/lite/`: `password-toggle.js` truyền Event vào `attach()`.
- Chèn lấp: chữ "Tải Extension Chrome" bị cắt; Zalo đè góc header trên mobile/tablet; `/gioi-thieu` header che hero (390px), rail 01–09 và thẻ demo đè chữ (768px); sidebar đóng vẫn focus được.
- Tốc độ `/`: 80 request, 26 CSS (4.504 `!important`), 48 script đồng bộ ~1,09 MB; ~629 KB module PDF/issuer nạp sớm; 3 MutationObserver quét toàn trang; service worker không cache hiệu quả; `/gioi-thieu` HTML 366 KB (179 KB data-URI).
- Mã trùng: 58 file lệch giữa hddv/tax; 40 file phát hành nhưng không dùng.

Kiểm thử (SHA `4bb811f`)
- `build.test.mjs` 68/68 pass; build production OK; toàn bộ test 150/236 pass (79 fail, 7 cancelled).

Còn vướng
- (lượt 1) Vercel giới hạn build; lúc đó chưa có quyền Supabase thật.

Tiếp theo
- Codex thực hiện `reports/codex-prompt-r138.md`.
