# AutoTax Rust/WASM — nhánh thử nghiệm

Mục đích: chuyển **một điểm xử lý dữ liệu nặng** trên Web (lọc/sắp xếp hàng nghìn hóa đơn theo ngày) sang Rust/WASM mà **không đổi** HTML/CSS, đăng nhập, giới hạn gói, dữ liệu Thuế, Add-on, PDF gốc/dựng, IndexedDB hoặc luồng Supabase.

Tham chiếu phương pháp: [rust-anything](https://github.com/tendoodn/rust-anything). Bộ công cụ này **không tự dịch** toàn bộ ứng dụng. Cần ghi nhận hành vi JS cũ, viết Rust từng phần, đối chiếu và benchmark trước khi dùng thực tế. Không dùng lệnh record/replay trên tác vụ gọi API thật hoặc ghi Supabase production.

## Build (máy có Rust)

```sh
rustup target add wasm32-unknown-unknown
cargo test --manifest-path rust/invoice-core/Cargo.toml
node --test rust/invoice-core/tests/reference.test.mjs
node scripts/build-rust-invoice-core.mjs
node --test cloudflare/pages/build.test.mjs
node cloudflare/pages/build.mjs --mode=staging
```

Build script sao chép WASM thành 'docs/rust-lab/pkg/autotax_invoice_core.wasm' để trình duyệt dùng; không thêm bước biên dịch Rust vào pipeline production. Tệp WASM là sản phẩm build độc lập; tuyệt đối không làm production lệ thuộc vào tệp chưa tạo.

## Kiểm thử

1. Mở bản staging của nhánh tại '/rust-lab/' và chạy 1.000/10.000/50.000 dòng giả lập.
2. Kiểm tra **thứ tự khớp** trước; mới sau đó so sánh thời gian JavaScript và WASM (trung vị 12 lượt).
3. Trên bản staging đã đăng nhập bằng tài khoản QA, thêm '?autotax_rust=1' để kích hoạt Rust cho danh sách từ 500 hóa đơn trở lên. Nếu chưa build/không tải được WASM/tự kiểm tra lệch, Web giữ luồng JavaScript cũ. Không gửi hóa đơn vào công cụ benchmark.
4. Đối chiếu trên Web: sắp xếp tăng/giảm; lọc mua vào/bán ra/tất cả; phân trang; tick chọn; xuất ZIP/Excel/PDF phải có cùng phạm vi. Lite chưa được chuyển trong đợt này vì ngày ký phụ thuộc bộ cache chi tiết.
5. Chỉ cân nhắc mở mặc định sau khi có kết quả benchmark trên máy thực tế, kiểm thử chức năng và PDF.zip do người dùng xuất. **Không merge main / không phát hành production trong thử nghiệm**.

## Kiến trúc

- 'rust/invoice-core/src/lib.rs': bộ máy Rust lọc/sắp xếp **chỉ trả về chỉ số dòng**, không sửa hóa đơn.
- 'docs/web/rust-invoice-core.mjs': lớp cầu nối WebAssembly và parity self-test. Thời gian hóa đơn vẫn được tính bằng hàm 'issueTime' JS cũ, tránh thay đổi cách phân tích ngày.
- 'docs/web/web-results.js': tải lõi bằng opt-in; nếu không có lõi Rust hoặc nhỏ hơn 500 dòng thì dùng hàm sắp xếp JS cũ.
- 'docs/rust-lab/index.html': kiểm thử độc lập với dữ liệu giả.
- Không làm sai định dạng 'PDF.zip': **nếu có PDF gốc nhà phát hành, thay PDF dựng; không xuất cả hai; không sử dụng PDF Cổng Thuế dự phòng; không sửa mẫu PDF dựng.**

## Trạng thái

Nguồn nhánh thử nghiệm: chưa có bằng chứng Cargo/WASM compile tại môi trường kết nối này; cargo test, đối chiếu WASM và benchmark trình duyệt cần chạy ở môi trường có toolchain Rust. Không được đánh dấu GO khi chưa xác minh.
