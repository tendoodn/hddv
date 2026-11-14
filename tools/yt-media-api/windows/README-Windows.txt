AutoMedia Web-only Server — Windows
===================================
Muc tieu: Khong can Chrome Add-on. Chi can web /yt va mot may chay API.

Yeu cau:
- Windows 10/11 (64-bit), Python 3.12+, Node.js 22+, FFmpeg.
- Cai nhung cong cu tu trang chinh thuc: python.org, nodejs.org, ffmpeg.org.
- Tuy chon: Cloudflare cloudflared, de chia se web tren Internet ma khong can VPS/Worker Paid.

Cach chay:
1. Giai nen AutoMedia-Server-Windows.zip vao 1 thu muc bat ky, vi du C:\AutoMediaServer.
2. Cai Python, Node.js, FFmpeg. Mo Command Prompt moi va thu:
   py --version
   node --version
   ffmpeg -version
3. Double-click start-server.cmd (lan dau tai package tu PyPI, can Internet).
4. Kiem tra http://127.0.0.1:8000/api/health, can nhan JSON status ok, service AutoMedia.
5. Tren may chinh, mo https://tracuuhoadon.top/yt/ va nhap:
   http://127.0.0.1:8000
   Bam Ket noi, dan link Youtube/Zing minh co quyen tai, chon MP3/MP4.

Truy cap tu may khac (thu nghiem):
6. Cai cloudflared va chay start-tunnel.cmd khi server dang bat.
7. Copy dia chi https://...trycloudflare.com duoc in ra va dan vao o API cua /yt.
   URL se thay doi khi dong/moi tunnel. Khong chia se voi nguoi khong tin cay.
8. De website cho tat ca nguoi truy cap hoat dong on dinh 24/7, cau hinh
   Cloudflare Named Tunnel + subdomain media-api.tracuuhoadon.top tro ve 127.0.0.1:8000
   va bat may chu xu ly lien tuc. Khong can Add-on cho nguoi dung.

Luu y:
- Quick Tunnel CHI cho dev/test, khong de public production (Cloudflare khuyen nghi Named Tunnel).
- Khong tai duoc moi link; nguon co the gioi han quyen, DRM, captcha, signature.
- Chi tai noi dung co quyen; khong dua cookie/token tai khoan YouTube len website.
- Moi client truy cap qua tunnel co the tieu thu tai nguyen PC: dung Cloudflare WAF,
  gioi han nguoi dung va theo doi logs neu mo cong khai.
- Khi giai nen, nen scan ma nguon va chay tren tai khoan Windows khong admin.
- Module giao dien phia web https://tracuuhoadon.top/yt/ khong can cai Chrome Extension.
- Khi dung chi can dong 2 cua so lenh. Du lieu tai trong C:\Users\...\AppData\Local\Temp,
  tu dong don sau 10 phut.
