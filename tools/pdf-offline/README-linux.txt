AUTOTAX PDF 1.2.30.4 - LINUX LAN OFFLINE
========================================
Mang Internet KHONG can khi SU DUNG; thu vien PDF/OCR da dong goi.
Yeu cau: Linux co Python 3 va trinh duyet (tren may LAN bat ky).

1. Giai nen AutoTax-PDF-Linux-LAN.zip
2. cd AutoTax-PDF-Linux-LAN
3. chmod +x start.sh
4. ./start.sh
5. Truy cap http://IP-MAY-LINUX:8080 tu cac thiet bi cung LAN.

Lay IP: hostname -I
Doi cong: PORT=9090 ./start.sh
Chi truy cap cuc bo: BIND=127.0.0.1 ./start.sh
Bam Ctrl+C de dung.
Cai dich vu tu khoi dong: xem autotax-pdf.service.example.

Tinh nang: cat dung vien, xoay tung anh trai/phai 90 do,
PDF A4 doc/ngang, OCR vie+eng, doc va xuat PDF, xuat PNG.
Da kem PDF.js, PDF-lib, Tesseract.js/WASM, traineddata, CMaps/fonts.

Luu y: Cong 8080 mac dinh nghe 0.0.0.0 de dung trong LAN.
Khong mo cong nay len Internet va khong su dung trong LAN khong tin cay.
Tep nguoi dung duoc xu ly trong trinh duyet; may chu chi phuc vu
tep thu vien tinh, khong cung cap API tai tep PDF len may chu.
