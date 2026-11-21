# AutoTax Web / Lite — 1.3.0.1 (source candidate)

Ứng dụng chính thức theo nhánh nguồn Web: [tracuuhoadon.top](https://tracuuhoadon.top), chạy Cloudflare Pages từ `tendoodn/hddv/main`. Việc merge GitHub không đủ chứng minh Cloudflare production đã triển khai.

## Các trang

- `/`: Web đầy đủ, chọn MST/ngày/mua vào/bán ra, bộ nhớ cục bộ, tải Excel, XML, HTML, PDF.
- `/lite/`: tối ưu điện thoại/PWA; không có nút Trang chủ hay liên kết logo về Web đầy đủ, còn nút Bản Đầy Đủ trong sidebar.
- `/signin/`: tài khoản AutoTax; phân biệt mật khẩu AutoTax và mật khẩu Cổng Thuế.
- `/admin/`: quản trị, quyền truy cập riêng.
- `/web/account-embedded.html`: mô-đun nội bộ tài khoản/nhóm/tin nhắn được nhúng vào Web/Lite sau xác thực.
- `/user` và mọi `/user/*`: ngừng hoạt động; xử lý HTTP 404 bằng Cloudflare Pages Functions.
- `/gioi-thieu/`, `/chinh-sach-bao-mat/`, `/pdf/`, `/hddt/`, `/mst`.

## Quy tắc PDF không được hồi quy

1. **PDF gốc**: tệp gốc do nhà phát hành cung cấp, byte PDF thật; không gọi bản dựng là gốc.
2. Nếu không lấy được gốc: **PDF dựng AutoTax có sẵn**; không chỉnh mẫu, chữ ký hoặc watermark bởi thay đổi giao diện.
3. **Không** lấy PDF Cổng Thuế làm phương án dự phòng.
4. Trong `PDF.zip`, **mỗi hóa đơn đúng một tệp**; gốc có thì thay PDF dựng, không xuất cả hai.
5. Nút PDF gốc từng dòng mở popup Add-on trực tiếp; không tự mở viewer chi tiết hóa đơn.

## Dữ liệu cục bộ và phiên

Danh sách hóa đơn và các bản chi tiết/XML được lưu ở những lớp IndexedDB khác nhau, phân theo tài khoản và MST. Có thể xem lại PDF khi đủ chi tiết/XML đã lưu, kể cả khi không còn phiên Cổng Thuế. Danh sách tóm tắt **không tự bảo đảm đủ dữ liệu** để dựng PDF. Đổi MST khôi phục danh sách gần nhất trên thiết bị thuộc tài khoản đó; không tải lại nếu đã có cache hợp lệ.

## Bản nguồn 1.3.0.1

- Nút sáng/tối nằm dưới nút tải Extension trong sidebar, cùng kích thước với các nút cạnh đó.
- Popup QR thanh toán tự ôm nội dung và phóng ảnh QR theo chiều cao khả dụng.
- Popup PDF Web/Lite cùng màu chủ đề, gần tràn khung với khoảng cách cạnh 2px.
- Điện thoại: chữ giảm thêm, Zalo thu gọn 50%, menu avatar/bánh răng căn lại.
- Thay nội dung giới thiệu và chính sách bảo mật.
- `docs/version.json`: nguồn `1.3.0.1`, trạng thái phát hành **NO-GO** cho đến khi Cloudflare và thiết bị được xác nhận.

## Build và kiểm thử

```bash
node --test cloudflare/pages/build.test.mjs
node cloudflare/pages/build.mjs --mode=production
```

Cloudflare Pages output: `.cloudflare-pages-dist`. Không thay DNS hoặc các tệp PDF mẫu để sửa giao diện.

Android `android-lite/app/build.gradle` có `versionName 1.3.0.1`, `versionCode 1300100`; **chỉ là nguồn**, không có tuyên bố APK đã ký hoặc cài đè thành công.

## Bảo mật

Supabase mới: `lggtdlxztweyyzdcjkbg`. Không đưa mật khẩu Thuế ở dạng rõ, khóa giải mã hoặc PDF nhà phát hành qua Supabase; bảo vệ dữ liệu hóa đơn theo tài khoản và MST. Hỗ trợ: [Zalo 0393906086](https://zalo.me/0393906086).

## Release gate

Không báo GO hoặc “hoàn thành” cho các thay đổi giao diện, PDF gốc hay APK nếu chưa có kiểm thử thực tế bằng dữ liệu/tệp xuất từ máy người dùng.
