# Excel / PDF / XML — nguồn chuẩn AutoTax tại hddv

Giữ hai repository `tendoodn/hddv` (Web/Lite và nguồn chuẩn) và `tendoodn/tax` (Add-on). Không gộp auth, tra cứu Thuế, Cloud, Tendoo, giao diện, DB, hay quy trình phát hành. Không thêm network dependency khi chạy Add-on. Không GitHub Actions, không tự build/deploy.

## Nguồn duy nhất để sửa nghiệp vụ chung

| Nghiệp vụ | Nguồn chuẩn trong hddv | Tệp Add-on tạo từ nguồn chuẩn |
|---|---|---|
| Excel | `docs/web/report.js`, `docs/web/xlsx.js`, `docs/web/zip.js` | `official/web/report.js`, `xlsx.js`, `zip.js` |
| PDF dựng | `docs/web/pdf.js`, `docs/web/fonts/pdf-*.ttf` | `official/web/pdf.js`, font local |
| XML | đoạn parser/normalization trong `docs/web/hddt-api.js`, `docs/xml-columns-v128.js`, `docs/xml-columns-v129.js` | đoạn parser trong `official/web/hddt-api.js`, hai module cột |

`manifest.json` khóa Git blob chính xác của từng đầu vào và đầu ra. Web base là commit cha `be9b6058`, nhưng report blob trong manifest bao gồm sửa lỗi chỉ số dòng tại commit chứa manifest. Không lấy Web `main` cũ hoặc `tax/docs/`. `tax` tiếp tục mang bản sao runtime để chạy offline: không tải JS từ Web khi chạy, không xóa tệp hiện dùng. Sửa source chung ở hddv, review và cập nhật lock/adapter có kiểm thử rồi tạo lại bản sao. Không đồng bộ tự động nếu SHA khác. Tệp font giống byte; không có bản font mới.

## Giữ phần riêng của nền tảng

- Excel giữ nguồn mới hơn từ Web (42 cột tổng hợp, 46 mặc định/62 chi tiết, mã hàng gốc, nhóm ngoại tệ, HĐKD); Add-on vẫn hỗ trợ lựa chọn tờ khai 01GTGT hiện có. Web tiếp tục không hiện tờ khai này. Sửa bug regex trùng `DSHHDVu[1]` với `HHDVu[2]`: chỉ match segment chính xác, đọc namespace đúng, không sửa tiền nguồn. Cả tổng cha và từng dòng con được giữ độc lập; không thêm cột 42/46/62, tổng cha chỉ ghi dòng đầu.
- PDF 9 layout chuẩn gồm biên lai tiếng Việt và màu đỏ đã duyệt, cùng nguồn Web. Overlay nhỏ được khóa bằng hash lưu giữ chính xác renderer Add-on hiện tại (font local, opt-in, và legacy fallback khác mẫu 11 dòng GTGT của Web). Web giữ toàn bộ bản mới hơn. Chưa tự đổi legacy Add-on; phải duyệt và test riêng nếu muốn bỏ khác biệt. Không sửa PDF gốc, ZIP selection, issuer resolver hoặc Tendoo AI PDF.
- XML lấy đoạn parser mới hơn của Web, có thêm `signatureXml` metadata thực tế. Ưu tiên tiền thuế trực tiếp của dòng, sau đó TTKhac của chính dòng; giá trị 0 không phải thiếu. Khi thực sự thiếu, giữ cơ chế ước tính lịch sử có cờ tthueTinh, không gán tổng cha vào dòng con. Giữ byte của toàn bộ phần truy xuất, kiểm tra quyền/cache, retry và archive bên ngoài parser Add-on. Không verify chữ ký PDF dựng; không thay đổi XML gốc. Chưa gộp bộ parser PDF nội bộ hay Mini/Tendoo adapters; tránh thay API của nền tảng.

## Đồng bộ và kiểm thử cục bộ (không đóng gói)

Dùng hai checkout/export được cấp quyền đúng SHA, có tệp theo manifest. Tạo thư mục output mới bên ngoài checkout. Python 3, không cần cài dependency cho bước generate.

```sh
python shared/invoice-runtime/sync-addon.py --web-root /path/to/hddv --addon-root /path/to/tax-baseline --output /path/to/new-candidate
python shared/invoice-runtime/test-local.py --web-root /path/to/hddv --addon-root /path/to/tax-baseline
```

Test cần Chromium, Playwright, PyMuPDF, openpyxl sẵn có; chỉ fixture giả, fetch font local, không dùng dữ liệu khách hàng. Generate chỉ tạo 10 tệp đã duyệt trong thư mục mới, không sửa checkout, không ZIP/CRX. Sau review diff, dùng hai tệp thay đổi thật (`report.js`, `hddt-api.js`) trên candidate riêng của tax; không overwrite A/B/main. Kiểm thử toàn bộ lại và nghiệm thu thật. Khi cập nhật source chung, phải cập nhật lock và offset/hash của overlay PDF từ diff reviewed (không force bỏ guard), thêm ca hồi quy và đối chiếu output trước/sau; khi đổi phiên bản report cần đồng bộ cache/lazy asset version trước rollout. Không tự triển khai.

Trạng thái TEST/NO-GO: đây là source-level synchronization giai đoạn đầu, không phải gộp repo, không phải full refactor thành library độc lập. Các adapter legacy, tên file/ZIP và truy xuất bên nền tảng giữ nguyên. Nghiệm thu thực tế, 20 lỗi hồi quy còn lại, P0/P1 gate, cache activation và build pause vẫn áp dụng.
