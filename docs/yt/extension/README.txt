# AutoMedia Companion v0.2.0 — thử nghiệm HLS miễn phí

Bản này nâng cấp từ v0.1.0, là tiện ích Chrome Manifest V3 độc lập với AutoTax.

## Có thể làm
- Quan sát URL media khi người dùng mở và phát nội dung trên YouTube/Zing trong tab được cấp quyền.
- Tải tệp media đơn lẻ khi URL nguồn và Chrome cho phép.
- Phát hiện các playlist HLS .m3u8 không mã hóa, đọc danh sách chất lượng, tải phân đoạn VOD và ghép cục bộ bằng Offscreen Document.
- Xuất video transport stream thành .ts, hoặc giữ cấu trúc fragmented MP4 .mp4 nếu playlist có EXT-X-MAP. Không đổi codec.
- Chuyển các tệp âm thanh đã có thành MP3 128/192/320 kbps trong trang /yt.

## Hạn chế bắt buộc
- Không tải DRM, AES-128 encrypted HLS, nội dung riêng tư, video VIP hoặc nội dung không được phép.
- Chỉ hỗ trợ HLS VOD ENDLIST, một luồng hình+tiếng hoặc âm thanh, không hỗ trợ nguồn âm thanh tách rời (tránh file MP4 không tiếng).
- Không ghép DASH YouTube, không tự động lấy URL YouTube từ link trang, không vượt chữ ký URL; URL có thể hết hạn.
- HLS BYTERANGE, discontinuity, low-latency, live và playlist lồng nhau chưa hỗ trợ.
- HLS tối đa 400 phân đoạn và 120 MB để tránh hết RAM. .ts không phải .mp4: phát bằng VLC hoặc ứng dụng hỗ trợ định dạng TS.
- Việc tải tùy thuộc phản hồi của nguồn, không được khẳng định thành công chỉ vì Chrome nhận yêu cầu.
- HLS xử lý trong Offscreen, không cần Worker Cloudflare, VPS hay FFmpeg server.

## Cài
1. Tải /yt/automedia-companion.zip và giải nén.
2. Mở chrome://extensions -> Developer mode -> Load unpacked -> chọn thư mục chứa manifest.json.
3. Phát nội dung mà bạn sở hữu/có quyền lưu trên trang được hỗ trợ, rồi mở popup Extension hoặc /yt -> Quét lại.
4. Với HLS, bấm Xem chất lượng HLS, chọn mức có thể tải, chờ ghép và kiểm tra Chrome Downloads.
5. Nếu hiện 'không hỗ trợ' thì URL này không thuộc loại có thể tải hoàn chỉnh; không tự ý mở rộng quyền truy cập.

Mã AutoMedia tự viết. Thiết kế tham khảo công khai từ Media Bridge (MIT):
https://github.com/jvillegasd/media-bridge
Và tài liệu Chrome Offscreen:
https://developer.chrome.com/docs/extensions/reference/api/offscreen
