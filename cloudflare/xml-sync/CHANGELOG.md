# Nhật ký AutoTax Cloud XML

## 2026-11-27 · Đăng nhập bằng username trên Web staging

- Thêm mã Edge Function vào nhánh phát triển và cho phép chính xác origin preview trong dự án Supabase staging. Đăng nhập username hợp lệ qua staging, mật khẩu sai trả 401 và origin ngoài cấu hình trả 403. [Commit mã](https://github.com/tendoodn/hddv/commit/9b71be7e9eb60b9035696e9d1207b3628f56f00e)
- Tắt lượt thử XML đã hết hạn, thu hồi quyền thử và dọn fixture XML. Nghiệm thu khôi phục trên hai thiết bị thật còn chờ lượt thử mới. [Checkpoint](CHECKPOINT.md) · [Kết quả kiểm thử](TEST-RESULTS.md) · [Preview bảo vệ](https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev/)

## 2026-11-27 · Pilot Web staging hai thiết bị

- Chuẩn bị một XML giả lập ở R2 riêng tư, có revision đã đọc lại trong D1. Mở quyền chỉ đọc có thời hạn cho một tài khoản thử trên một MST. Giới hạn thêm tối đa 16 yêu cầu Worker trong lượt thử.
- Triển khai lại bản Web trên alias staging có Cloudflare Access. SHA triển khai `8a42e4e23ed9c3b90ec8c1d080cc600eb13b8315` có cùng mã chạy với SHA đã kiểm thử `d9e8e633f30d6decb8e5f2d37f814a9c78f4ef10`. [Preview](https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev/) · [CI](https://github.com/tendoodn/hddv/runs/140225680651)
- Lượt phục hồi trên thiết bị thật đang chờ kết quả. Xem bằng chứng và cách đóng pilot trong tài liệu cùng thư mục. [Kết quả kiểm thử](TEST-RESULTS.md) · [Checkpoint](CHECKPOINT.md)
