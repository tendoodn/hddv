# AutoTax PDF offline v1.2.30.4 — Windows và Linux/LAN

Hai gói thực sự độc lập khi **sử dụng**: không tải thư viện hay dữ liệu OCR từ Internet. Máy dùng để **đóng gói** cần có Internet một lần để tải dependency/npm và dữ liệu huấn luyện OCR.

## Bộ Windows
- `AutoTax-PDF-Windows-Offline.zip`: giải nén rồi nhấp đúp `start-windows.bat`.
- Dùng Windows PowerShell 5.1 có sẵn trên Windows 10/11 (máy chủ `127.0.0.1:8080` viết bằng TcpListener). Không cần cài Python/Node.
- Chỉ cho phép truy cập từ chính máy Windows. Mọi thao tác sửa PDF được thực hiện trong trình duyệt.

## Bộ Linux LAN
- `AutoTax-PDF-Linux-LAN.zip`: giải nén, chạy `chmod +x start.sh && ./start.sh`.
- Yêu cầu Python 3 có sẵn trên máy Linux làm máy chủ; mặc định lắng nghe `0.0.0.0:8080` cho thiết bị trong cùng mạng LAN.
- Có thể giới hạn máy chủ: `BIND=127.0.0.1 ./start.sh`; đổi cổng `PORT=9090 ./start.sh`.
- Không đưa máy chủ này ra Internet vì không có hệ thống tài khoản hay xác thực.

## Build độc lập với GitHub Actions
Trên một máy Linux/macOS/WSL **có Internet trong lúc build** và có `bash`, Node.js 20+, npm, Python 3, curl, zip, unzip, chạy:

```bash
bash tools/pdf-offline/build.sh
```

Kết quả ở `dist-pdf/` gồm hai ZIP và `SHA256SUMS.txt`. Build tải đúng các phiên bản PDF.js 3.11.174, pdf-lib 1.17.1, Tesseract.js 5.1.1, Tesseract core 5.0.0 cùng dữ liệu vie/eng. Các ZIP chứa CMaps, fonts, WASM và giấy phép đi kèm. Không cần GitHub Actions nếu muốn tự đóng gói.

Chạy `cd dist-pdf && sha256sum -c SHA256SUMS.txt` để kiểm tra gói tải về. HTML trong mỗi ZIP có thêm `SHA256SUMS.txt` xác thực các tài nguyên thư viện.

## Các lỗi đã giải quyết
- Xoay trực tiếp 90° trái/phải ở cả 3 chế độ; lưu dữ liệu ảnh xoay rồi mới dựng PDF.
- Giữ nguyên vùng cắt khi không điều chỉnh; cắt thực dùng PNG không mất dữ liệu.
- Không ép ảnh thành tỉ lệ CCCD làm mất nội dung; giữ tỉ lệ và bù giấy trắng.
- Khôi phục `pdf-lib.min.js` còn thiếu trong gói cũ để có thể xuất trang PDF gốc/vector khi tương thích.
- Tự chứa PDF.js worker, CMaps/fonts, Tesseract.js core/WASM và ngôn ngữ vie/eng.

**Kiểm chứng:** bước build xác nhận sự hiện diện/thực chất các tệp, cấm script CDN, kiểm thử ZIP và SHA-256. Vẫn cần kiểm thử trực tiếp bằng PDF mẫu trên Windows/Linux để xác nhận trải nghiệm thực tế.
