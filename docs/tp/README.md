# TP Office (độc lập AutoTax)

URL sau khi merge và Cloudflare Pages build: https://tracuuhoadon.top/tp/

## Phân tách tuyệt đối

- Code riêng: `docs/tp/index.html`, `docs/tp/style.css`, `docs/tp/app.js`, `docs/tp/config.js`.
- Database riêng: **Supabase project qzqpsnbdyyginlplhacd**, tên project `HSTP` theo thông tin chủ dự án cung cấp. Không sửa/đọc Supabase AutoTax.
- Auth riêng, người dùng TP không dùng tài khoản/gói/hạn mức/extension AutoTax.
- Chỉ chia sẻ đường dẫn domain vì tất cả mã tĩnh được đưa qua Cloudflare Pages tại `docs/`. Không import CSS/JS/service worker của AutoTax.
- Giữ `main` ổn định; branch này chỉ là candidate, không phải đã lên live.

## Kích hoạt (bắt buộc)

1. Đăng nhập đúng Supabase project **qzqpsnbdyyginlplhacd** bằng tài khoản có quyền Owner hoặc Developer.
2. Chạy `supabase/tp/001_tp_office.sql` **chỉ trong SQL Editor của project trên** (không chạy trong AutoTax).
3. Vào Project Settings > API Keys và sao chép **publishable key** của project, đặt biến `TP_SUPABASE_PUBLISHABLE_KEY` trong môi trường Cloudflare Pages tương ứng để build chèn vào cấu hình. Không chép service_role hoặc secret key vào code.
4. Trong Supabase Authentication > URL Configuration, thêm redirect `https://tracuuhoadon.top/tp/` và URL preview tương ứng. Cấu hình email xác nhận.
5. Tạo 2 tài khoản thử nghiệm khác email, xác nhận email. Tài khoản trưởng nhóm tạo nhóm, mời email CTV. CTV đăng nhập, nhận lời mời.
6. Test matrix: CTV tạo/sửa/xóa lúc pending; trưởng nhóm bấm Đã đấu nối, xác nhận ngày theo múi giờ Việt Nam; CTV bị cấm thay đổi sau đó ở UI **và REST/RLS**; trưởng nhóm chỉnh ngày, tiền đã thu, xoá; CTV không thấy hồ sơ người khác; báo cáo công nợ và ngày hết hạn chính xác.
7. Chỉ sau QA đạt, merge vào `main` và xác minh deploy Cloudflare Pages trên domain. Nút dự án chỉ phục vụ staging cho đến lúc đó.

## Schema và phân quyền

- `tp_groups`: nhóm, người tạo là leader.
- `tp_members`: mỗi tài khoản chỉ được vào một nhóm; role leader hoặc collaborator.
- `tp_invites`: trưởng nhóm mời qua email, CTV xác nhận bằng RPC `tp_accept_invite`.
- `tp_records`: Tendoo/CKS 1/2/3 năm; Sinvoice 300–20000 tờ; amount/paid_amount; pending/connected.
- Trigger server tự tính ngày đấu nối theo `Asia/Ho_Chi_Minh` tại thời điểm trưởng nhóm đổi trạng thái; trưởng nhóm mới sửa được ngày này sau đó.
- PostgreSQL RLS lọc nhóm, người tạo; trigger bảo vệ các trường quan trọng. Không dựa vào ẩn nút giao diện.
- Công nợ = tổng giá trị - đã thu (hồ sơ pending cũng được tính); báo cáo hết hạn áp dụng Tendoo/CKS đã đấu nối. Sinvoice theo số tờ, không tự đoán hạn sử dụng.
- Dữ liệu CCCD được phân quyền tại máy chủ, giao diện chỉ hiện 4 số cuối trong danh sách; không ghi CCCD vào logs.

## Giới hạn ở bản v1

- Đã hỗ trợ tài khoản, nhóm, mời CTV, hồ sơ, đấu nối, tiền đã thu tổng, bảng công nợ, báo cáo hết hạn.
- Thanh toán được lưu dạng số `paid_amount` hiện hành (không có lịch sử giao dịch từng lần).
- CTV xem hồ sơ của chính mình. Mỗi tài khoản một nhóm.
- Cần kiểm thử trên project thực; chưa tuyên bố production ready khi chưa chạy migration + tích hợp key + kiểm thử thực tế.

## HTML + JavaScript + Rust

- Giao diện dùng HTML/CSS/JavaScript độc lập với AutoTax; source Rust là `tp-rust/src/lib.rs`.
- Hàm tính khoản nợ, cộng thời hạn theo năm (xử lý ngày 29/02) và số ngày còn hạn được định nghĩa bằng Rust và kết nối qua `docs/tp/engine.js`.
- Muốn chạy bản WASM: cài toolchain Rust, chạy `bash tp-rust/build.sh`, nghiệm thu `docs/tp/engine.wasm`, sau đó đổi `wasmAvailable: true` trong `docs/tp/config.js`.
- Bản hiện tại **chưa có binary WASM đã biên dịch**, nên JavaScript fallback đang dùng để tính toán; không tuyên bố Rust đang chạy trên website.
- Build Cloudflare không tự yêu cầu Rust để không ảnh hưởng tuyến AutoTax. Trạng thái production chỉ thay đổi sau khi build Rust, cấu hình Supabase riêng và QA.

## Quản lý hồ sơ theo MST, CCCD 2 mặt và GPKD

- Có thẻ **Hồ sơ theo MST**: mỗi MST / số định danh 10, 12 hoặc 13 số gom các hồ sơ Tendoo/Sinvoice/CKS, tổng doanh thu, công nợ và số hồ sơ; lọc theo MST và tạo hồ sơ mới có MST điền sẵn.
- Trong form có trường MST bắt buộc với hồ sơ mới. Hồ sơ trước nâng cấp có thể chưa có MST; trưởng nhóm/CTV chỉnh khi còn quyền.
- Hai vùng chọn tài liệu: **CCCD (mặt trước + mặt sau)** và **GPKD (ảnh JPG/PNG/WEBP hoặc PDF)**. CCCD chỉ nhận ảnh JPG/PNG/WEBP. Tối đa 10 MiB/tệp; kiểm tra chữ ký file ở client.
- Tài liệu được tải vào bucket **private** `tp-private-files` trên đúng Supabase TP; mỗi hồ sơ có khóa đường dẫn `group_id/record_id/cccd_front`, `.../cccd_back`, `.../gpkd`, thay bản cũ bằng bản mới.
- Quyền xem: trưởng nhóm xem hồ sơ cả nhóm, CTV chỉ xem hồ sơ của mình. Quyền thay/gỡ: trưởng nhóm hoặc CTV khi hồ sơ của mình **chưa đấu nối**. Storage RLS xét quyền tại thời điểm từng thao tác; UI không tạo URL công khai.
- Tải xem tài liệu bằng `storage.download()` có JWT và object URL tạm trong trình duyệt; không xuất `getPublicUrl()` hay liên kết ký công khai. Khi xóa hồ sơ, client thử xóa tất cả tài liệu trước rồi mới xóa bản ghi để tránh file mồ côi.
- Chạy thêm migration `supabase/tp/002_tp_mst_private_documents.sql` **sau** `001_tp_office.sql` trên chính project `qzqpsnbdyyginlplhacd`, tuyệt đối không chạy trên AutoTax.
- Kiểm tra QA bổ sung: hai user khác nhóm không xem/mở/đọc được CCCD/GPKD; CTV sau xác nhận không thay/xóa được file; file >10MiB và giả MIME bị từ chối; ba khóa tài liệu map đúng MST/hồ sơ; test reset phiên và xóa hồ sơ có file.

## Cột PDF: scan CCCD / GPKD và PDF đối chiếu

- Mỗi hàng có cột **PDF** với hai nút **CCCD | GPKD**; các cột CC MT, CC MS, GPKD giữ nguyên. Ảnh đọc qua đúng tuyến đã phân quyền như nút "Xem" (trưởng nhóm: cả nhóm; CTV: hồ sơ của mình). Tệp gốc trong kho riêng tư không bị sửa.
- Xử lý hoàn toàn trên máy người dùng: `scan-worker.js` chạy **OpenCV.js 4.12.0** (WebAssembly) trong Web Worker; worker bị tắt sau mỗi lượt để giải phóng toàn bộ bộ nhớ WASM. Không API trả phí, không gửi ảnh ra ngoài, không ghi log nội dung giấy tờ.
- Quy trình CCCD: nhận diện 4 góc (Canny → findContours → approxPolyDP, tinh chỉnh góc bằng khớp đường từng cạnh, kiểm độ phủ mép) → kéo chỉnh góc nếu cần → getPerspectiveTransform/warpPerspective về tỷ lệ 85,60 × 53,98 mm (giữ góc bo) → tự xác định chiều theo QR đọc được hoặc dải MRZ (có nút Xoay 180°) → đo độ nét (cảnh báo chụp lại) → dò mẫu `dd/mm/yyyy` để chọn vùng ngày sinh / ngày cấp / ngày hết hạn (chạm để bật/tắt, có thể khoanh thêm) → tăng nét giới hạn ±22 mức (GaussianBlur + unsharp + CLAHE) **chỉ trong vùng ngày**; vùng chạm QR bị từ chối; QR được đọc lại sau xử lý, nếu không khớp thì giữ ảnh chưa tăng nét. Hộp thoại hiển thị ảnh trước và sau.
- GPKD: ảnh chụp được nắn phối cảnh, tỷ lệ giấy tính theo Zhang–He và chốt về A4 khi gần; PDF nhiều trang (tối đa 30) render bằng **PDF.js 4.6.82** tự host.
- PDF theo đúng bố cục `/pdf`: CCCD một trang A4 (2 mặt màu trên, 2 mặt đen trắng dưới); GPKD mọi trang bản màu rồi bản đen trắng. Tên tệp `MST_doi_chieu_CCCD.pdf`, `MST_doi_chieu_GPKD.pdf`.
- Mỗi tệp tối đa **600 KB**: ảnh chụp nén JPEG, hạ chất lượng rồi độ phân giải theo từng bậc đến khi vừa; trang GPKD dạng văn bản (PDF điện tử) dùng bảng màu ≤ 256 màu / xám 4 bit không mất dữ liệu nếu nhỏ hơn JPEG, nên giữ nguyên 150 dpi. Mã QR CCCD phải đọc lại được và trùng mã gốc sau khi nén (không thì giữ bậc chất lượng cao hơn). Nếu tài liệu quá nhiều trang không thể xuống 600 KB, TP Office báo dung lượng thực tế.
- Chữ ký đối chiếu: mỗi thành viên tải ảnh chữ ký riêng ở **Cài đặt hồ sơ** (xử lý trên máy: cắt khoảng trắng, nền trong suốt; lưu R2 tại `profile/<user id>/signature`, API chỉ cho chính chủ đọc/thay/xóa, tối đa 2 MB, chỉ PNG/JPG/WEBP). Khi xuất, hộp thoại có ô **“Gắn chữ ký đối chiếu của tôi”**; chỉ khi ô này được tích, chữ ký được đặt đúng vị trí của `/pdf` (CCCD: giữa hai hàng; GPKD: cuối các trang đen trắng) thay cho nhãn "Bản đối chiếu - chưa xác nhận". Chưa có chữ ký thì PDF chỉ có nhãn đó.

## PDF nhanh

- Thẻ **PDF nhanh** trong menu TP mở `/pdf/` (khung cùng nguồn, giữ nguyên phiên làm việc khi chuyển thẻ; có nút “Mở tab riêng”).
- Trang được **tạo lại từ `docs/pdf/index.html` ở mỗi lần build** (`cloudflare/tp-standalone/pdf-nhanh.mjs`), nên kế thừa toàn bộ chức năng `/pdf` (Đối chiếu CCCD, Đối chiếu giấy tờ, Tạo & ghép PDF, cắt, xoay, kéo thả, dán ảnh, ZIP). Bộ chuyển chỉ: tách script nội tuyến ra tệp cùng nguồn (CSP TP), dùng pdf-lib 1.17.1 / PDF.js 4.6.82 tự host thay CDN, PDF.js không dùng eval, bỏ khung trang AutoTax (chân trang, PWA, chống chuột phải…), giới hạn 600 KB. Nếu `/pdf` đổi mà một điểm neo không còn khớp đúng 1 lần, build dừng.
- OpenCV (`docs/pdf/opencv-addon.js`): ảnh mới thêm ở chế độ CCCD và giấy tờ được tự nắn thẳng (4 góc, phối cảnh, tỷ lệ thẻ, chiều theo QR/MRZ); nút **✨ OpenCV** mở lại ảnh gốc trong hộp thoại kéo góc + kéo từng cạnh ngang/dọc + xem trước; **↺ Ảnh gốc** để hoàn tác. Tên tệp CCCD đọc từ mã QR (thay OCR Tesseract tải từ CDN). Chữ ký là chữ ký của thành viên ở Cài đặt hồ sơ (không còn chữ ký chung), có ô bật/tắt.
- Thư viện tự host trong `docs/tp/vendor/` (khóa phiên bản, SHA-256 trong `SHA256SUMS.json`, `build.mjs` dừng nếu sai). OpenCV.js gốc dùng `new Function` nên bị CSP `/tp` chặn; `scripts/patch-tp-opencv.mjs` thay 4 hàm sinh mã động bằng closure tương đương (không nới CSP). Kiểm chứng: `bash scripts/prepare-tp-opencv.sh --verify`.
- Kiểm thử trình duyệt: `python3 tests/tp-scanner/make_fixtures.py /tmp/fx` (ảnh giả lập) rồi `node tests/tp-scanner/browser.test.mjs .cloudflare-pages-dist /tmp/fx` sau khi build.

## Giấy tờ trên Cloudflare R2 Standard

- Tạo bucket Standard riêng tư cho TP Office Preview và một bucket riêng cho Production khi được duyệt. Không bật `r2.dev` hoặc domain công khai cho bucket.
- Cloudflare Pages → `tracuuhoadon` → Settings → Bindings, gắn bucket vào đúng môi trường bằng tên `TP_DOCUMENTS`. Trong Variables and secrets của cùng môi trường, đặt `TP_R2_ENABLED=true` và giữ `TP_SUPABASE_PUBLISHABLE_KEY` của HSTP. Redeploy môi trường đó để build tạo cấu hình tương ứng.
- Khi bật R2, giấy tờ mới và bản thay thế ghi vào R2. Giấy tờ đã lưu trong Supabase Storage vẫn xem được. API TP xác thực phiên HSTP và áp dụng quyền hồ sơ trước khi thao tác R2. Duyệt hồ sơ cũ bằng bộ lọc **Tạo trước ngày** trong **Hồ sơ đăng ký**, sau đó dùng **Xóa** và xác nhận từng hồ sơ. Xóa qua TP Office để dọn giấy tờ ở cả hai kho. Không đặt chính sách xóa tự động theo tuổi bucket.
- Nếu chưa bật biến môi trường, TP Office dùng Supabase Storage. Sau khi đã ghi giấy tờ vào R2, cần giữ binding và cờ bật để tiếp tục xem và xóa giấy tờ đó.

- Máy chủ giới hạn bucket TP Office ở 9,5 GB (9.500.000.000 byte). Mỗi lần ghi tính tổng kích thước đối tượng qua danh sách phân trang và chỉ tính phần chênh khi thay tệp. Tải lên và xóa đi qua cùng khóa ghi. Các ứng dụng khác hoặc tải thẳng từ dashboard không chịu ngưỡng này, nên dùng bucket riêng của TP Office.
- Nếu Cloudflare dừng yêu cầu đột ngột và các thao tác ghi tiếp tục báo đang bận, kiểm tra đối tượng khóa `_tp/quota-write-lock`. Chỉ xóa khóa thủ công sau khi xác nhận không còn yêu cầu ghi hoặc xóa nào đang chạy.

## Bàn giao công nợ và MySign trường học

- HSTP `qzqpsnbdyyginlplhacd` cần hai migration `20261125161237_tp_collections.sql` rồi `20261125161352_tp_mysign.sql` trong thư mục `supabase/tp`.
- Công nợ khách hàng = tổng giá trị hồ sơ theo MST trừ đã thu. Tiền còn phải bàn giao = tiền CTV đã thu trừ tiền trưởng nhóm đã nhận. Trưởng nhóm nhập các số lũy kế khi sửa hồ sơ. CTV nhận hồ sơ do trưởng nhóm giao hoặc tự gửi hồ sơ mới. Hồ sơ cũ giữ nguyên số đã thu, quản lý có thể gán CTV nếu có căn cứ. Gán CTV chỉ cấp quyền xem tổng số tiền, giấy tờ gốc vẫn theo quyền hồ sơ.
- MySign dùng bucket R2 của môi trường TP Office, chung ngưỡng 9,5 GB. Trưởng nhóm xem trường trong nhóm, CTV xem và cập nhật giấy tờ của trường do mình tạo. Mỗi trường có Phụ lục, Phiếu yêu cầu, QĐ HT và nhiều bộ CCCD của thầy cô. Tên và số điện thoại ở HSTP, tệp gốc ở R2 riêng tư. Nút **Gỡ** giấy tờ giải phóng phần dung lượng của tệp.

## Mật khẩu TP Office

- Người dùng đã đăng nhập có thể chọn **Đổi mật khẩu** và xác nhận mật khẩu hiện tại. **Quên mật khẩu?** gửi email khôi phục HSTP về đúng địa chỉ `/tp/` được cho phép.
- Trưởng nhóm có thể chọn **Nhóm & thành viên → Cấp mật khẩu tạm** cho từng CTV. Mật khẩu do trưởng nhóm nhập, gửi riêng cho CTV. Không có mật khẩu mặc định trong mã nguồn. Sau khi đăng nhập, CTV phải đặt mật khẩu mới và đăng nhập lại. HSTP chặn dữ liệu TP, RPC và giấy tờ với các phiên cũ và phiên mở bằng mật khẩu tạm.
- Để bật cấp mật khẩu tạm, chạy `supabase/tp/20261125165956_tp_temporary_passwords.sql` **chỉ trên HSTP qzqpsnbdyyginlplhacd**, sau các migration Bàn giao và MySign. Lưu khóa quản trị Auth của chính HSTP vào **Cloudflare Pages → Variables and secrets** dưới dạng **Secret** tên `TP_SUPABASE_AUTH_ADMIN_KEY` trong đúng môi trường. Không đưa giá trị khóa vào Git, nội dung chat hoặc biến cấu hình trình duyệt. Redeploy rồi chạy QA với tài khoản CTV thử riêng.
