# AutoTax — Quản lý và tra cứu hóa đơn điện tử

![Logo AutoTax](docs/favicon.svg)

**AutoTax V1.2.3 · Public Web Runtime**

AutoTax hỗ trợ quản lý tài khoản và hồ sơ MST, tra cứu hóa đơn mua vào/bán ra, xuất dữ liệu và làm việc trên Web, Lite, Chrome Add-on và Android.

## Tính năng chính

- Quản lý MST 10 số, chi nhánh 13 số và CCCD/MST 12 số theo quyền sử dụng.
- Tra cứu hóa đơn điện tử và hóa đơn máy tính tiền theo khoảng ngày.
- Xuất Excel, XML, HTML và các dữ liệu phục vụ đối chiếu/nhập kho.
- Quản lý gói MST, số tờ và Combo; ghi nhớ hóa đơn đã đọc để tránh trừ lượt lặp.
- Team Mode: nhóm, thành viên, phân quyền MST/số tờ và lịch sử sử dụng.
- Đồng bộ SKU và xuất dữ liệu nhập kho MISA/Tendoo.
- PDF nguồn do AutoTax phụ trách theo thứ tự **nhà phát hành → cổng hoadondientu/CQT**.
- PWA dùng hộp thoại cài ứng dụng native của trình duyệt.
- Android có hai bản: **AutoTax** và **AutoTax Lite**.

## Điểm mới V1.2.3

- Đồng bộ logo AutoTax trên Web, Lite, Add-on, PWA và Android.
- Nút **Cài Apps** chỉ xuất hiện khi trình duyệt thực sự hỗ trợ cài PWA; khi đã chạy trong PWA/APK thì nút được ẩn.
- Lite tối ưu trình xem hóa đơn cho màn hình điện thoại.
- APK bỏ native header và dùng footer 4 mục: Tra cứu HĐĐT, Tra cứu MST, Báo giá HĐĐT, Tài khoản.
- Trang `/user/` khi chưa đăng nhập chuyển về trang chủ thay vì 404.
- Cải thiện luồng đăng nhập, CAPTCHA và tra cứu trên Web/Lite/Add-on.
- Bộ cài Chrome và APK 1.2.3 được phát hành tại thư mục Drive chính thức.

## Liên kết

- [Tra cứu hóa đơn Web](https://tracuuhoadon.top/)
- [AutoTax Lite](https://tracuuhoadon.top/lite/)
- [Tài khoản AutoTax](https://tracuuhoadon.top/user/)
- [Tra cứu MST](https://tracuuhoadon.top/mst)
- [Thiết bị & HĐĐT Viettel](https://tracuuhoadon.top/hddt)
- [Bộ cài AutoTax](https://drive.google.com/drive/folders/1q8l5pDqb0UzxFF2ma7Nm6KQyGX9UB0WF)

## Liên hệ

- Zalo / hỗ trợ chính: **0393906086**
- Email: **lienhe@tracuuhoadon.top**
- Email phụ: **ptflorist68@gmail.com**

Copyright © 2026 AutoTax - Phương Thảo Florist. All rights reserved.

## Cấu trúc phát hành

Repository public này chỉ giữ tài nguyên Web tĩnh cần thiết cho GitHub Pages. Mã nguồn Add-on, Android, Auth và backend được bảo trì trong repository private `tendoodn/tax`.
