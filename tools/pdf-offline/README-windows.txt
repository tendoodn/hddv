AUTOTAX PDF 1.2.30.4 - WINDOWS OFFLINE
====================================
Khong can Internet, Python, Node.js, npm hay quyen Administrator de SU DUNG.

1. Giai nen AutoTax-PDF-Windows-Offline.zip (giu nguyen thu muc).
2. Bam dup start-windows.bat.
3. Trinh duyet tu mo http://127.0.0.1:8080/
4. Bam Ctrl+C trong cua so de dung.

Windows 10/11 co Windows PowerShell 5.1 tich hop.
Doi cong: mo Command Prompt, chay:
  set AUTOTAX_PDF_PORT=9090
  start-windows.bat

Tinh nang: cat dung vien, xoay trai/phai 90 do tren tung anh,
ghep PDF A4 doc/ngang, doc PDF goc, PDF vector khi co the,
OCR ten (vie + eng) va xuat anh PNG.
Du lieu xu ly trong trinh duyet. May chu chi nghe 127.0.0.1,
khong chia se qua mang LAN va khong truyen tai du lieu len Internet.

Bao gom PDF.js + pdf.worker, PDF-lib, Tesseract.js,
Tesseract WASM, cac mo hinh OCR vie/eng, CMaps/fonts.
Thu vien duoc tai luc DONG GOI; khong tai luc SU DUNG.
Kiem tra SHA256SUMS.txt va thu muc licenses/.

Neu Chromium/Chrome chan nhap file qua file://, luon
mo http://127.0.0.1:8080/ thay vi double click index.html.
