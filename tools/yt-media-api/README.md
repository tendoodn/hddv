# AutoMedia /yt — API tách biệt, không đụng Supabase hoặc hóa đơn

## Kiến trúc
- UI tĩnh: `docs/yt/index.html` → Cloudflare Pages `https://tracuuhoadon.top/yt/`.
- API độc lập: Python FastAPI + yt-dlp + yt-dlp-ejs + Node 24 + FFmpeg; không chạy trong Cloudflare Pages/Worker.
- Giới hạn: chỉ nhận HTTPS từ danh sách YouTube / Zing MP3; một nội dung/lần; video tối đa 2 giờ và tệp tối đa 500 MiB; tối đa 2 tác vụ đồng thời; file tự dọn sau 30 phút.
- MP3: 128/192/320 kbps **bitrate đầu ra**; không làm nguồn phát chất lượng thấp thành lossless. MP4: độ phân giải nguồn cho phép, ghép audio/video bằng FFmpeg.
- Chỉ tải nội dung tự sở hữu, được cho phép hoặc thuộc trường hợp được pháp luật cho phép. Không truy cập nội dung riêng tư, DRM hay gói trả phí.
- API chưa triển khai thì UI hiện trạng thái "Chưa kết nối máy chủ" thật; **không giả lập tải**.

## Chạy backend trên máy Linux/VPS riêng
```sh
cd tools/yt-media-api
docker compose up -d --build
curl http://127.0.0.1:8000/api/health
```

Máy chủ cần Docker/Compose và dung lượng RAM/ổ đĩa đủ cho 2 phiên FFmpeg. Container chỉ mở port loopback 127.0.0.1:8000, không public HTTP trực tiếp. Dùng Cloudflare Tunnel hoặc reverse proxy HTTPS riêng do chủ website quản lý, ví dụ `https://media-api.example.com` → `http://127.0.0.1:8000`.

## Kết nối frontend
Sau khi xác minh API HTTPS hoạt động, sửa `docs/yt/config.js`:
```js
window.AUTOMEDIA_API_BASE = "https://media-api.example.com";
```

Đồng bộ `ALLOWED_ORIGINS` với tên miền website gốc. Đặt WAF/rate-limit, bảo vệ backend khỏi lạm dụng băng thông; có thể cần tài khoản, captcha, hạn mức theo IP. CORS **không phải** cơ chế xác thực. Không chuyển token / cookie đăng nhập YouTube/Zing lên server.

## Kiểm thử bắt buộc
1. `/api/health` trả `{"status":"ok",...}`.
2. Dán URL của video/bài hát **do bạn sở hữu hoặc có quyền tải**, bấm Phân tích, thấy metadata đúng.
3. Chọn MP3 128/192/320, kiểm tra file thực tế và nghe thử.
4. Chọn MP4 chỉ với video có luồng hình, thử 360p/720p/1080p nếu nguồn có; mở và kiểm tra cả tiếng và hình.
5. URL ngoài YouTube/Zing, URL nội bộ `127.0.0.1`, playlists, nội dung riêng tư đều bị từ chối.
6. Kiểm tra tải trên Android/iOS, CORS đúng origin, giới hạn job và file tự hết hạn.

**Chưa kiểm chứng trực tuyến:** cần VPS/API đã triển khai và URL nội dung hợp lệ để chạy end-to-end. YouTube/Zing thay đổi extractor, có thể cần cập nhật yt-dlp; không cam kết mọi liên kết đều tải được.

## Lưu ý pháp lý
Điều khoản YouTube và Zing MP3 có các giới hạn tải/sao chép lại nội dung; website chỉ sử dụng cho nội dung được phép. Cần kiểm tra điều khoản mới nhất trước khi mở công khai hoặc thương mại hóa.

## Cloudflare Pages + Workers Containers (ưu tiên triển khai /yt)
Cloudflare Pages của AutoTax tiếp tục phục vụ giao diện \`docs/yt/\` từ \`main\`; chỉ API \`https://tracuuhoadon.top/yt/api/*\` được Worker mới bắt và chuyển vào Container. **Không thay thế Pages project \`tracuuhoadon\`, không đổi DNS, không di chuyển Supabase.**

Kiến trúc:
\`\`\`
https://tracuuhoadon.top/yt/             -> Cloudflare Pages (HTML/CSS/JS)
https://tracuuhoadon.top/yt/api/health   -> Worker autotax-yt-media
                                           -> Durable Object (single instance)
                                           -> Cloudflare Container (Python + Node + FFmpeg)
\`\`\`

Yêu cầu bắt buộc: **Cloudflare Workers Paid + Containers**, quyền deploy Worker/Container vào cùng Cloudflare account và zone \`tracuuhoadon.top\`, và Docker để build image. Workers Free / Pages riêng không thể chạy yt-dlp+FFmpeg cho tác vụ dài.

**Lệnh triển khai trên môi trường đã đăng nhập Cloudflare:**
\`\`\`sh
cd tools/yt-media-api
docker info
npx wrangler@4 login
npx wrangler@4 deploy
curl -fsS https://tracuuhoadon.top/yt/api/health
\`\`\`
Wrangler sẽ build và đẩy Docker image lên Cloudflare Containers. Worker route trong \`wrangler.jsonc\` giới hạn đúng \`tracuuhoadon.top/yt/api/*\`, không đụng các route AutoTax khác. Ban đầu Container cold start có thể mất vài giây và chưa sẵn sàng ngay.

**Kiểm tra sau triển khai:**
- \`/yt/\` trả HTML của AutoMedia, các nút không đứt CSS/JS.
- \`/yt/api/health\` trả JSON \`service=AutoMedia,status=ok\`.
- Phân tích URL kiểm thử có quyền sở hữu; tải MP3 và MP4 thực; mở và kiểm tra nội dung có âm/hình.
- Trình duyệt Android, lỗi 429, TTL xóa tệp, logs và chi phí Containers.

**Chi phí & vận hành:** Workers Containers là gói trả phí, có tính tài nguyên vCPU/RAM/đĩa/băng thông. Cấu hình giới hạn một tác vụ đồng thời, video một giờ, tệp tối đa 200 MB và thời hạn tải 10 phút để giảm lạm dụng; số lượng và giá có thể đổi. Muốn mở rộng cần ngân sách, Cloudflare WAF rate limit, cảnh báo chi phí và chính sách sử dụng. **Chỉ triển khai sau khi chủ tài khoản xác nhận có gói Paid và quyền truy cập.**

**Fallback:** nếu API chưa chạy, trang tĩnh \`/yt/\` hiển thị thông báo đang thiếu máy chủ; không ghi nhận tải thành công giả.
