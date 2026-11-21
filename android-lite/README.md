# AutoTax Android Full / Lite — 1.3.0.1

**Trạng thái nguồn: QA/NO-GO; chưa tuyên bố APK 1.3.0.1 đã được ký, cài đè hay nghiệm thu.**

Mã nguồn: \`android-lite/\`, Android Gradle Plugin 8.7.3, compileSdk 35, targetSdk 35, Java 17.

## Hai ứng dụng độc lập

- **AutoTax Full**: package \`top.tracuuhoadon.autotaxlite.full\`, mở \`https://tracuuhoadon.top/\`.
- **AutoTax Lite**: package \`top.tracuuhoadon.autotaxlite\`, mở \`https://tracuuhoadon.top/lite/\`.

Hai package có **bộ nhớ riêng**. Đăng nhập/chọn MST, IndexedDB và WebView Cache của Full/Lite không chia sẻ trực tiếp với nhau. Nâng cấp APK cùng package và **cùng khóa ký Android** mới giữ nguyên dữ liệu trên máy.

## Lưu file, ảnh và dữ liệu cục bộ

1. Trang Web gọi \`window.AutoTaxDownloadFolder.save/saveRootFile/saveRootArchive\` rồi \`window.AutoTaxNativeDownloads.saveBlob\` do APK tiêm vào. Cầu nối JS chỉ hoạt động khi URL top-frame là HTTPS \`tracuuhoadon.top\`, có nonce cho lệnh native.
2. PDF, ZIP, Excel, XML, PNG hoặc ảnh tải về được stream theo từng khối 48 KiB, hạn mức 128 MiB/tệp. Không dùng \`DownloadManager\` cho \`blob:\`; không gửi nội dung PDF lên Supabase.
3. Tệp luôn được giữ trong thư mục riêng \`getFilesDir()/AutoTaxDownloads/\` của APK trước. Người dùng có thể chọn SAF folder để xuất, mặc định xuất qua MediaStore ra \`Downloads/AutoTax/\` hoặc \`Pictures/AutoTax/\` (Android 10+). Với Android cũ, dùng hộp chọn lưu hệ thống.
4. Nút nổi **Tệp đã lưu** mở danh sách lưu trong APK ngay cả khi mất mạng. Có thể xuất lại hoặc xóa bản lưu; ảnh PNG/JPEG/WebP có xem trước từ bộ nhớ riêng, xử lý ảnh lớn bằng downsampling.
5. IndexedDB/WebView DOM Storage lưu cache hóa đơn và chi tiết hóa đơn theo tài khoản/MST **trong sandbox của từng APK**, không phụ thuộc bộ nhớ PWA của Chrome. Chỉ có dữ liệu chi tiết/XML đầy đủ mới đủ để dựng PDF khi chưa đăng nhập lại Cổng Thuế.
6. Chế độ \`android:allowBackup="false"\` bảo vệ không tự đưa dữ liệu ứng dụng vào sao lưu hệ thống. **Gỡ cài đặt APK sẽ xóa dữ liệu riêng**; hãy xuất tệp ra thư mục ngoài trước khi gỡ. Android không có quyền truy cập toàn bộ bộ nhớ máy.

## Kiểm thử

\`\`\`sh
node --test android-lite/native-storage-v1301.test.mjs
\`\`\`

Sau khi build, cần nghiệm thu trên máy Android thực tế:

- Đăng nhập, tra cứu và lưu danh sách MST A; khởi động lại ứng dụng, bảo đảm danh sách còn.
- Tải Excel/XML/PDF.zip, xác minh tệp nguyên vẹn, thực sự xuất hiện trong Downloads/AutoTax.
- Chụp Nhanh PDF thành PNG, lưu vào Pictures/AutoTax và xem từ **Tệp đã lưu**.
- Ngắt mạng, mở **Tệp đã lưu** và xem lại ảnh; thử khôi phục hóa đơn đã có chi tiết trong cache.
- Chuyển MST B không lấy nhầm cache MST A. Kiểm tra Full/Lite tách biệt và quyền app.
- Cập nhật APK bằng đúng khóa ký cũ, xác minh dữ liệu app còn sau update.

## Đóng gói và ký

Nguồn versionName: \`1.3.0.1\`, versionCode \`1300100\`. Build hai flavor \`fullRelease\` và \`liteRelease\`; nếu không có Gradle wrapper, dùng Gradle 8.9, Android SDK API 35/Build Tools. ZIP khóa ký của chủ dự án phải có đúng keystore cũ để APK cài đè, không tạo khóa mới thay thế.

Có script đóng gói độc lập Actions/Vercel đi kèm báo cáo nguồn \`build_autotax_1.3.0.1.py\`; script luôn xác minh extension ID trước ký CRX và xác minh APK bằng \`apksigner verify\`. Từ chối tuyên bố hoàn thành khi chưa có kiểm thử Android và PDF.zip thực tế.
