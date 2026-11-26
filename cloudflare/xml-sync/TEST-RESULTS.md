# Kết quả thử AutoTax Cloud XML

## 2026-11-27 · Chuẩn bị pilot hai thiết bị

- Kiểm tra staging Supabase bằng truy vấn hẹp theo tài khoản thử và MST đã được cấp. Xác nhận email, phiên hiện tại và một hồ sơ MST. Sau khi cấp quyền thử tạm và xác minh lại SQL, tài khoản có quyền đúng MST. Phép kiểm tra một MST khác trả về từ chối.
- Chạy `node --experimental-transform-types --input-type=module` gọi `deriveInvoice()` và `invoiceIdentity()` của repo để kiểm tra XML giả lập. Kết quả hợp lệ, 269 byte gốc và 187 byte gzip. Đọc lại object thử từ R2 riêng tư, bytes gzip khớp. D1 trả revision 1 có ngày lập. Đây là dữ liệu do quản trị staging chuẩn bị. Đường tải lên từ trình duyệt vẫn chưa được thử trong phiên này.
- Lệnh `node --test --test-isolation=none cloudflare/pages/build.test.mjs cloudflare/pages/cloud-xml-web.test.mjs cloudflare/pages/payment-polling.test.mjs cloudflare/pages/pdf-source.test.mjs cloudflare/pages/sold-xml-hkd-regression.test.mjs` đạt 132/132 cục bộ, gồm hồi quy PDF.
- Pages báo `success` cho preview `0459337a-3ff6-49c0-9464-b2486d69f16c` tại SHA `8a42e4e23ed9c3b90ec8c1d080cc600eb13b8315`. So sánh với SHA code `d9e8e633f30d6decb8e5f2d37f814a9c78f4ef10` cho thấy chỉ `CHECKPOINT.md` khác. HEAD chưa có Access trả HTTP 302. [Preview staging](https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev/) · [CI đúng SHA triển khai](https://github.com/tendoodn/hddv/runs/140225680651)
- Quyền chỉ đọc hết hạn lúc 07:44:36 ngày 27/11/2026 theo giờ Việt Nam. Hạn mức lưu của kho thử là 16 KiB, ngân sách lưu staging đã mở ở 64 KiB. D1 cho phép thêm 16 yêu cầu và tối đa 8 lượt đọc R2 qua Worker. Không có hạn mức ghi mới cho người dùng. Hai thiết bị thật, dữ liệu IndexedDB sau tải lại và đóng pilot chờ xác minh.
