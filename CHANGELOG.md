# CHANGELOG — tendoodn/hddv

Ghi theo phiên phát triển, mới nhất ở trên. Mỗi phiên ghi: việc đã làm, phần còn vướng, bước tiếp theo, kiểm thử, SHA.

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
- GitHub Actions bị chặn do thanh toán; Vercel giới hạn build; chưa có quyền Supabase thật.

Tiếp theo
- Codex thực hiện `reports/codex-prompt-r138.md`.
