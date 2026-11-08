# AutoTax Android V1.2.3

Android WebView shell cho hai phiên bản:

- **AutoTax** (flavor `full`) mở `https://tracuuhoadon.top/`.
- **AutoTax Lite** (flavor `lite`) mở `https://tracuuhoadon.top/lite/`.

## V1.2.3

- Bỏ native header; WebView sử dụng toàn bộ vùng nội dung phía trên footer.
- Footer native có đúng 4 mục: Tra cứu HĐĐT, Tra cứu MST, Báo giá HĐĐT, Tài khoản.
- Báo giá HĐĐT mở `/hddt/?autotax_panel=hddt` và tự chuyển sang bảng giá HĐĐT Viettel.
- User-Agent chứa `AutoTaxApp/1.2.3 Full|Lite` để Website ẩn nút cài Apps, nút Bản rút gọn và điều chỉnh điều hướng nội bộ.
- Logo dùng cùng biểu tượng AutoTax A + dấu check màu xanh với Web/Add-on.
- HTTPS only; không bỏ qua lỗi SSL; không xin quyền microphone/camera/location.
- Đây là APK debug-signed để cài nội bộ, không phải khóa Play Store release.

Build:
```bash
gradle --no-daemon -p android-lite :app:assembleLiteDebug :app:assembleFullDebug
```

Output:
- `android-lite/app/build/outputs/apk/lite/debug/app-lite-debug.apk`
- `android-lite/app/build/outputs/apk/full/debug/app-full-debug.apk`
