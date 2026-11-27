# Nhật ký AutoTax Cloud XML

## 2026-11-28 · Bật catalog/meta Worker production và hiện giá Cloud trực tiếp

- Triển khai Worker theo cấu hình `717770e`, lịch backfill mỗi giờ, giữ purge tắt. Web tự nạp hai gói hợp lệ ở bảng mua gói, bỏ nút và dòng MST lặp. [Checkpoint](CHECKPOINT.md) · [Kết quả](TEST-RESULTS.md)

## 2026-11-27 · Mở gói Cloud XML Web

- Thêm checkout SePay 10.000đ/30 ngày và 79.000đ/365 ngày cho 1 GB XML theo MST. Sau thanh toán hợp lệ, quyền và dấu chọn luồng Web xuất hiện trong cùng giao dịch. Sức chứa tự cộng theo vault được xác minh. Thông báo khôi phục ghi rõ trạng thái trên thiết bị đang mở. [Checkpoint](CHECKPOINT.md) · [Test](TEST-RESULTS.md)

## 2026-11-27 · Cloud XML nhận phiên đăng nhập dài

- Sửa Pages và Grant Worker dùng cùng giới hạn kích thước bearer, giữ kiểm Auth/MST. Đã triển khai production và đồng bộ mã về nhánh phát triển. [Checkpoint](CHECKPOINT.md) · [Kết quả](TEST-RESULTS.md)

## 2026-11-27 · Phát hành Web Cloud XML theo từng MST

- Đã triển khai Web và ba Worker riêng, giữ kiểm quyền trực tiếp và dung lượng 1 GB theo MST. Kích hoạt cho MST đầu tiên do chủ dự án chỉ định. Cờ build mặc định tắt và production bật qua cấu hình Pages. Gói tra cứu hiện hành và luồng PDF tiếp tục hoạt động, checkout XML chưa mở. [Checkpoint](CHECKPOINT.md) · [Kết quả thử](TEST-RESULTS.md)

## 2026-11-27 · Kiểm quyền Cloud theo MST trên staging thật

- Nghiệm thu cờ eligibility staging riêng và phiên Auth thật với tài khoản giả lập. Hạn mức kiểm quyền tách khỏi hạn mức XML. Đã đóng lượt thử và ghi bằng chứng HTTP, SQL, hồi quy PDF cùng kết quả hai thiết bị. [Checkpoint](CHECKPOINT.md) · [Kết quả thử](TEST-RESULTS.md) · [Commit mã](https://github.com/tendoodn/hddv/commit/19f308caf5883d6f343d1e2e2f96f9fcfecaf1bf)

## 2026-11-27 · Ngân sách kiểm quyền MST riêng cho Web XML

- Thêm một lượt kiểm lịch sử Cloud mỗi lô Web production. Kiểm quyền dùng giới hạn D1 riêng, giữ lượt tra cứu thường ngay cả khi hạn mức XML bằng 0. [Checkpoint](CHECKPOINT.md) · [Kết quả thử](TEST-RESULTS.md)

## 2026-11-27 · Xác minh MST chưa từng có Cloud trong ứng viên production

- Thêm cờ build production mặc định tắt và kiểm lịch sử Cloud ở Supabase/D1 để Web giữ tra cứu thường đúng phạm vi. [Kết quả thử](TEST-RESULTS.md)

## 2026-11-27 · Kiểm tra ứng viên phát hành Web với main đang chạy

- Diễn tập tích hợp và build cục bộ trên main production hiện hành. Ghi các phần còn thiếu để kích hoạt Web XML, gồm cấu hình build, RPC quyền Cloud theo MST và binding Pages/Worker production. [Checkpoint](CHECKPOINT.md) · [Kết quả thử](TEST-RESULTS.md)

## 2026-11-27 · Xác nhận khôi phục và tải lại trên hai thiết bị thật

- Staging dùng một XML giả lập với quyền chỉ đọc. Máy tính và điện thoại đều xác nhận khôi phục, tải lại dùng bản đã lưu và một thiết bị báo thiếu quyền sau thu hồi. Đã đóng pilot, đưa hạn mức về 0 và dọn fixture. Phiên ghi bằng chứng và tài liệu nghiệm thu. [Checkpoint](CHECKPOINT.md) · [Kết quả thử](TEST-RESULTS.md)

## 2026-11-27 · Thử lại khi ngắt giữa dữ liệu XML hoặc manifest

- Web phân biệt phản hồi bị ngắt giữa chừng với nội dung sai. Khi có mạng lại, Web giữ XML đã xác minh, chỉ tải XML còn thiếu và cập nhật con trỏ khi hoàn tất trang. [Commit mã](https://github.com/tendoodn/hddv/commit/3c240d7bc29a11e085bdc170e50e6ee2f31ef651) · [Kết quả thử](TEST-RESULTS.md)

## 2026-11-27 · Tiếp tục khôi phục XML khi có mạng lại

- Web pilot chờ khi offline và dùng lại con trỏ đã lưu khi kết nối trở lại. Giới hạn một lần thử sớm sau lỗi kết nối, giữ thời gian chờ với lỗi máy chủ và từ chối quyền. Đã xác minh 0 lượt Thuế trong phép thử Chromium có ngắt/nối mạng. [Commit mã](https://github.com/tendoodn/hddv/commit/65b82486bbc88ebc556b976f2d9a3f71c7df633a) · [Kết quả thử](TEST-RESULTS.md)

## 2026-11-27 · Kiểm tra đăng nhập trước lượt thử hai thiết bị

- Bổ sung bước xác minh email đặt lại và đăng nhập trên hai thiết bị trước khi mở lượt thử. Lượt thử staging lần này kết thúc ở callback `localhost:3000`. Đã thu hồi quyền tạm, trả hạn mức về 0 và xác minh lại preview đóng lượt thử. Phiên cập nhật tài liệu và staging. [Checkpoint](CHECKPOINT.md) · [Kết quả thử](TEST-RESULTS.md) · [Runbook](STAGING-RUNBOOK.md)

## 2026-11-27 · Trạng thái khôi phục XML trên Web pilot

- Hiển thị kết quả của lượt khôi phục XML dưới **Nguồn XML ưu tiên**, theo tài khoản và MST hiện tại. Hai khung máy tính/điện thoại Chromium đã kiểm tra các trạng thái khôi phục, tải lại và thu hồi. [Commit mã](https://github.com/tendoodn/hddv/commit/ebf6ed2d02c5a5bf266a2f365bba745c77f153ef) · [Kết quả thử](TEST-RESULTS.md)

## 2026-11-27 · Gắn lượt đọc SHA với nguồn kho từ manifest

- Pages chuyển tiếp `source` cho lượt đọc XML theo SHA. Worker kiểm tra grant và nguồn trước khi truy cập đối tượng. Trình duyệt yêu cầu header xác nhận để ghi IndexedDB và cursor. Đã kiểm thử kho đổi nhưng giữ cùng SHA, kể cả hóa đơn bán ra thiếu người mua. [Commit mã](https://github.com/tendoodn/hddv/commit/c315beca530d59c5d5ef4747baf858e404923d2a) · [Kết quả thử](TEST-RESULTS.md)

## 2026-11-27 · Đổi kho XML khi đang đồng bộ

- Ghi nguồn và thế hệ chuyển kho cùng giao dịch IndexedDB áp dụng XML. Chặn bản ghi và cursor từ lượt đọc đã cũ sau khi kho mới được xác nhận. Kiểm tra lại nguồn trước khi dùng Cloud 404 để quyết định gọi Cổng Thuế. [Commit mã](https://github.com/tendoodn/hddv/commit/4ff43ae852225b55e221b31b5f2c83a28230f4f0) · [Checkpoint](CHECKPOINT.md) · [Kết quả kiểm thử](TEST-RESULTS.md)

## 2026-11-27 · Đồng bộ revision qua các định danh tương đương

- Dùng chung khóa IndexedDB cho các phiên bản XML Cloud đã xác minh có cùng định danh, kể cả số hóa đơn đệm 0 và MST chi nhánh có dấu gạch. Bản khôi phục nền đến trễ không thay bản có sequence cao hơn từ cùng kho. Kiểm thử Web/PDF qua 136 ca và kiểm tra Chromium cục bộ. [Commit mã](https://github.com/tendoodn/hddv/commit/e91d624a01b708cfb1b3183d0781c0f33af4677c) · [Checkpoint](CHECKPOINT.md) · [Kết quả kiểm thử](TEST-RESULTS.md)

## 2026-11-27 · Kiểm thử khôi phục sau tải lại trang

- Xác minh hai hồ sơ Chromium độc lập lưu XML và cursor vào IndexedDB, tải lại trang không tải lại XML khi nội dung không đổi và nhận đúng bản cập nhật khi D1 có revision mới. Worker từ chối yêu cầu khác tài khoản, khác MST hoặc đã thu hồi quyền. Dùng Workerd, D1/R2 cục bộ và XML giả lập. Nghiệm thu hai thiết bị thật vẫn chờ. [Kết quả kiểm thử](TEST-RESULTS.md) · [Checkpoint](CHECKPOINT.md)

## 2026-11-27 · Đăng nhập bằng username trên Web staging

- Thêm mã Edge Function vào nhánh phát triển và cho phép chính xác origin preview trong dự án Supabase staging. Đăng nhập username hợp lệ qua staging, mật khẩu sai trả 401 và origin ngoài cấu hình trả 403. [Commit mã](https://github.com/tendoodn/hddv/commit/9b71be7e9eb60b9035696e9d1207b3628f56f00e)
- Tắt lượt thử XML đã hết hạn, thu hồi quyền thử và dọn fixture XML. Nghiệm thu khôi phục trên hai thiết bị thật còn chờ lượt thử mới. [Checkpoint](CHECKPOINT.md) · [Kết quả kiểm thử](TEST-RESULTS.md) · [Preview bảo vệ](https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev/)

## 2026-11-27 · Pilot Web staging hai thiết bị

- Chuẩn bị một XML giả lập ở R2 riêng tư, có revision đã đọc lại trong D1. Mở quyền chỉ đọc có thời hạn cho một tài khoản thử trên một MST. Giới hạn thêm tối đa 16 yêu cầu Worker trong lượt thử.
- Triển khai lại bản Web trên alias staging có Cloudflare Access. SHA triển khai `8a42e4e23ed9c3b90ec8c1d080cc600eb13b8315` có cùng mã chạy với SHA đã kiểm thử `d9e8e633f30d6decb8e5f2d37f814a9c78f4ef10`. [Preview](https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev/) · [CI](https://github.com/tendoodn/hddv/runs/140225680651)
- Lượt phục hồi trên thiết bị thật đang chờ kết quả. Xem bằng chứng và cách đóng pilot trong tài liệu cùng thư mục. [Kết quả kiểm thử](TEST-RESULTS.md) · [Checkpoint](CHECKPOINT.md)
