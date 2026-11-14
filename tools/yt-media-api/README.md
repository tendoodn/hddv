# AutoMedia /yt — website MP3/MP4 độc lập, không Chrome Add-on

## Trạng thái thực tế

Trang công khai tại https://tracuuhoadon.top/yt/ (Cloudflare Pages) là giao diện HTML/JS miễn phí.
Trang không tự chạy yt-dlp hoặc FFmpeg: để dán link YouTube/Zing và tải thật, cần một tiến trình API online.
Người dùng cuối chỉ sử dụng web. Chỉ quản trị viên chạy dịch vụ xử lý ở PC hoặc máy chủ riêng.
Không kết nối với tài khoản AutoTax, Supabase, thanh toán hay các gói hóa đơn.

## Thành phần

- `docs/yt/index.html` + `docs/yt/app.js` + `docs/yt/config.js`: nhập link, lấy metadata, chọn MP3 128/192/320kbps hoặc MP4 theo nguồn, tiến trình và link tải file.
- `app.py`: FastAPI + yt-dlp, xác thực host nguồn, giới hạn video, job IDs, FFmpeg, TTL xóa tệp.
- `requirements.txt`: FastAPI, Uvicorn, yt-dlp[default] bao gồm yt-dlp-ejs.
- `windows/start-server.cmd`, `windows/start-tunnel.cmd`: bộ chạy trên Windows.
- `docs/yt/AutoMedia-Server-Windows.zip`: bundle triển khai được phát hành bằng Cloudflare Pages.
- `Dockerfile`, `compose.yml`: tùy chọn Docker/Linux.

## Chạy miễn phí trên Windows

1. Tải và giải nén `https://tracuuhoadon.top/yt/AutoMedia-Server-Windows.zip`.
2. Cài Python 3.12+, Node.js 22+ và FFmpeg (cần ffmpeg.exe trong PATH).
3. Chạy `start-server.cmd`. Lần đầu sẽ tạo virtualenv và cài các package từ PyPI.
4. Kiểm tra `http://127.0.0.1:8000/api/health` trả JSON với `status: ok`, `service: AutoMedia`.
5. Trên cùng máy, vào `https://tracuuhoadon.top/yt/`; trong ô máy xử lý nhập `http://127.0.0.1:8000`, bấm Kết nối.
6. Nếu Chrome từ chối truy cập localhost từ web HTTPS, dùng `start-tunnel.cmd` để lấy URL HTTPS tạm thời `https://*.trycloudflare.com` rồi nhập vào ô máy xử lý.

Lưu ý: Quick Tunnels là URL tạm thời phục vụ phát triển/thử nghiệm; người có URL có thể truy cập API và dùng tài nguyên máy.
Để phục vụ người truy cập internet lâu dài, cấu hình một **Named Cloudflare Tunnel** với `media-api.tracuuhoadon.top` tới `http://127.0.0.1:8000`. Khi đã xác minh API online, đặt `window.AUTOMEDIA_API_BASE = "https://media-api.tracuuhoadon.top";` trong `docs/yt/config.js` để tất cả người dùng web tự kết nối. Không đổi DNS hoặc tạo Worker trước khi chủ tài khoản cấp quyền. Áp dụng WAF/rate-limit/auth trước khi công khai API.

## Chạy Docker/Linux

```bash
cd tools/yt-media-api
docker compose up -d --build
curl http://127.0.0.1:8000/api/health
```

Backend chạy loopback, không mở trực tiếp cổng 8000 trên Internet. Đặt phía sau Cloudflare Tunnel hoặc reverse proxy HTTPS đã kiểm soát.

## API

- `GET /api/health` kiểm tra sẵn sàng
- `POST /api/info` nhận `{"url":"https://www.youtube.com/watch?v=..."}`, trả metadata và độ phân giải có sẵn
- `POST /api/jobs` nhận `{"url":"...","kind":"mp3","quality":192}` hoặc `{"url":"...","kind":"mp4","quality":720}`
- `GET /api/jobs/{id}` tiến trình
- `GET /api/jobs/{id}/file` file kết quả sau khi trạng thái ready

## Giới hạn và bảo mật

- yt-dlp cần runtime JavaScript như Node.js và yt-dlp-ejs để xử lý nhiều challenge YouTube năm 2026; FFmpeg cần thiết để ghép hoặc chuyển đổi MP3/MP4.
- Việc phân tích/tải có thể thất bại khi nền tảng thay đổi định dạng, giới hạn địa lý, rate limit hoặc CAPTCHA. Không vượt DRM, nội dung VIP/riêng tư hay kiểm soát truy cập.
- Rate limit ở ứng dụng chỉ là tuyến phòng vệ cơ bản. Công khai cho Internet cần chặn lạm dụng, authentication và giám sát lưu lượng.
- Quick Tunnel không nên dùng làm production; máy chủ phải bật để có người tải được.
- Website dùng Cloudflare Pages riêng lẻ **không phải** một dịch vụ tải YouTube/Zing đang hoạt động, nếu API chưa được triển khai.
- Gói ZIP, frontend và API được kiểm tra cấu trúc/cú pháp nhưng **chưa có bài test tải nội dung YouTube/Zing thật** trong môi trường triển khai.

Tài liệu: https://github.com/yt-dlp/yt-dlp ; https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/
