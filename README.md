# AutoTax V1.2.3 — Nguồn chính thức

Dự án AutoTax bản phát hành **1.2.3**. Repository private này là nguồn chuẩn để bảo trì Web, Lite, Add-on, Android và Supabase.

## Thành phần

- `official/`: Chrome Add-on AutoTax V1.2.3.
- `docs/`: Website `tracuuhoadon.top`, gồm Web đầy đủ, Lite, User/Admin và các trang dịch vụ.
- `android-lite/`: Android WebView shell, build hai flavor **AutoTax** và **AutoTax Lite**.
- `addon-portal/supabase/`: migrations, Edge Functions và tài liệu vận hành backend.
- `tests/v32/`: regression tests cho đăng nhập, gói, quota, Team Mode, CAPTCHA, xuất dữ liệu và các luồng dùng chung.
- `auth/email-templates/`: mẫu email xác thực/khôi phục AutoTax.

## Điểm chính của V1.2.3

- Cài Web/PWA bằng **native browser install prompt**; không còn popup hướng dẫn giả khi trình duyệt chưa cấp quyền cài.
- Ẩn nút cài ứng dụng khi đã chạy trong PWA hoặc APK.
- Đồng bộ logo AutoTax trên Web, Lite, Add-on, PWA và Android.
- Lite dùng trình xem hóa đơn tối ưu cho màn hình điện thoại và bảng danh sách có trạng thái “Đã nhập” lưu cục bộ.
- APK không có native header, có thanh điều hướng 4 mục: Tra cứu HĐĐT, Tra cứu MST, Báo giá HĐĐT, Tài khoản.
- Đã loại bỏ hoàn toàn đường dẫn `/user/`. Thông tin tài khoản, nhóm và tin nhắn được hiển thị trong sidebar của Web/Lite; trang thành phần nội bộ `web/account-embedded.html` không có chế độ truy cập độc lập.
- Web/Lite/Add-on giữ chung logic đăng nhập, CAPTCHA, quyền MST và cache hóa đơn.
- Luồng PDF nguồn do AutoTax phụ trách ưu tiên **nhà phát hành → cổng hoadondientu/CQT**. Không thay đổi renderer PDF riêng.

## Bảo mật

- Mật khẩu cổng Thuế được mã hóa cục bộ; kho đồng bộ chỉ lưu ciphertext.
- Phiên AutoTax Web ↔ Add-on được đồng bộ trên cùng trình duyệt qua bridge cục bộ.
- Không đưa khóa giải mã hoặc mật khẩu Thuế plaintext lên Supabase.

## Phát hành

Chrome Add-on:
- ZIP: `AutoTax.1.2.3.zip`
- CRX chỉ phát hành khi đóng gói bằng đúng khóa ký hiện hành để giữ nguyên Extension ID.

Android:
- AutoTax: flavor `full`
- AutoTax Lite: flavor `lite`
- versionName `1.2.3`, versionCode `1230`

Web Pages được đồng bộ từ nguồn private sang `tendoodn/hddv`.

## Ghi chú vận hành

Không xóa migrations/backend đang dùng chỉ vì advisor báo unused. Không thay đổi luồng PDF dựng nếu không có yêu cầu riêng của chủ dự án.


### Điều hướng APK V1.2.3

- APK **AutoTax** mở trang tra cứu đầy đủ `/`; APK **AutoTax Lite** mở `/lite/`.
- Không hiển thị header Web hoặc nút cài ứng dụng bên trong APK.
- Footer native có 4 nút: **Tra cứu HĐĐT · Tra cứu MST · Báo giá HĐĐT · Tài khoản**.
- Báo giá HĐĐT mở `/hddt/?autotax_panel=hddt` và tự bật thẻ HĐĐT Viettel.
- Khi ở trang tra cứu trong APK, **Gia hạn / Cấp phép quản lý MST** chuyển sang trang tài khoản trong cùng WebView.
- Khi ở trang tài khoản trong APK, nút quay lại tra cứu của Web bị ẩn vì đã có footer native.
- Web/PWA chỉ hiện **Cài Apps** khi trình duyệt thực sự phát sự kiện cài PWA; không dùng popup hướng dẫn giả.
