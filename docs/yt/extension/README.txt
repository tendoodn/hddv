# AutoMedia Companion — Chrome Manifest V3
Tiện ích độc lập, không kết nối tài khoản AutoTax và không dùng máy chủ.
Tính năng: quan sát URL media trên trang YouTube/Zing đã phát, liệt kê loại và chất lượng, chỉ tải những URL trực tiếp mà Chrome chấp nhận.
Không theo dõi nội dung tab khác ngoài các domain đã khai báo. Không thu thập cookie hay dùng quyền debugger; chỉ lưu tạm URL media trong chrome.storage.session.

## Cài thử
1. Mở chrome://extensions, bật Developer mode.
2. Chọn Load unpacked và trỏ vào thư mục chứa manifest.json.
3. Mở YouTube/Zing MP3, phát nội dung bạn có quyền lưu; bấm biểu tượng AutoMedia Companion để quét nguồn.
4. Chọn một URL trực tiếp. Các luồng HLS/DASH/Range phân đoạn bị từ chối.

CẢNH BÁO: Link YouTube có chữ ký thường chỉ tồn tại trong thời gian ngắn, nhiều luồng tách âm/video hoặc chỉ là phân đoạn. Extension không bảo đảm tải MP4 hoàn chỉnh, không ghép hình/tiếng, và không tải nội dung DRM/riêng tư/trả phí. Để mã hóa audio thành MP3, chọn tệp đã tải trong /yt.

Chỉ sử dụng cho nội dung được phép tải. Mã viết mới, không dùng lại mã nguồn Savior.
