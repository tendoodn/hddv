# Prompt bàn giao cho Codex phụ trách cloud AutoTax

> Tích hợp đồng bộ trạng thái nhập hàng Tendoo theo thư mục `candidates/autotax-1.3.0.4.18-r85-batch` trên nhánh `feat/autotax-4-18-r85-batch` của `tendoodn/tax`. Bản đối chiếu nằm ở cùng nhánh trong `tendoodn/hddv`. Dùng luồng cloud hồ sơ MST hiện có của phiên bạn làm điểm tích hợp. Hoàn thiện backend và Add-on, kiểm thử hai máy dùng cùng tài khoản rồi đẩy phần tích hợp để ghép lại nhánh này. Đọc các yêu cầu bên dưới trước khi chọn schema hay quy tắc hòa giải.

## Phạm vi cloud

- Dùng bucket riêng tư hiện lưu hồ sơ MST của hệ thống hiện hành. Dành prefix hoặc đối tượng riêng cho nhật ký Tendoo, áp dụng quyền truy cập theo tài khoản AutoTax, MST và cửa hàng Tendoo đã xác minh. Mật khẩu cổng Thuế và định dạng mã hóa hồ sơ giữ trong luồng thông tin đăng nhập hiện tại. Bản ghi trạng thái chỉ chứa dữ liệu cần để đối soát đúng phiếu.
- Trạng thái theo khóa định danh hiện tại của `AutoTaxAiCore.identity(row, scope)`, thêm `tendooAccountId`, `storeId` và `businessId` vào phạm vi lưu cloud. Phân biệt máy khác của cùng tài khoản với một người khác được chia sẻ hồ sơ MST. Kiểm tra quyền với session ở máy chủ trước khi đọc và cập nhật từng đối tượng.
- Đồng bộ những trường cần thiết gồm khóa hóa đơn, loại tác vụ, `ticketId`, `poId` và `poCode`, trạng thái có bằng chứng, ý định thao tác, cờ chờ người dùng tạo phiếu, dấu vết lần gửi, thời điểm xác minh và phiên bản bản ghi. Với hủy phiếu đã thanh toán, giữ tham chiếu gốc cần đối soát trong dữ liệu được bảo vệ. Loại bỏ mật khẩu, bearer Tendoo, URL có chữ ký, PNG/XML và nội dung dòng hóa đơn khỏi bản ghi trạng thái. Nếu cần khôi phục tính giá, đọc lại nguồn đã được cấp quyền trên máy người dùng.

## Điểm ghép trong Add-on

1. `extension/tendoo-ai-journal.js` là cửa ghi nhật ký r85 `autotax_ai_ticket_jobs_v1`. Tích hợp hàng đợi đồng bộ bền vững sau khi ghi cục bộ. Bắt sự kiện từ cả Side Panel và service worker. Quy định nguồn của bản ghi tải về để lần merge cục bộ tránh phát sinh vòng lặp upload. Dùng cơ chế khóa hiện có của nhật ký khi merge theo khóa hóa đơn.
2. `extension/native-runner.js` gọi `AutoTaxAiCore.reconcileRows` sau khi có danh sách hóa đơn đã qua kiểm tra quyền và chạy cả với snapshot tra cứu cũ. `extension/panel.js` render lịch sử cục bộ ngay, nhận cập nhật từ storage và đối soát lại khi mở danh sách hoặc có mạng trở lại. Tải cloud theo đúng tập hóa đơn mua vào của kỳ đang mở, merge vào nhật ký rồi đọc API Tendoo đối với ID đã biết. Cho phép đọc theo lô nhỏ, hợp nhất truy vấn cùng khóa và chỉ trả trường cần hiển thị.
3. Trước khi thực hiện upload tạo ticket, POST tạo phiếu, PUT nhập hoặc lưu, PATCH hủy, hay POST hủy/xóa ticket, dùng một cơ chế nhận quyền xử lý nguyên tử cho đúng hóa đơn và cửa hàng. Sau khi đánh dấu đã gửi hoặc mất phản hồi, giữ dấu vết để máy khác chỉ GET đối soát. Hết thời hạn khóa máy đang mở chỉ cho nhận quyền tiếp theo nếu chứng minh yêu cầu trước chưa gửi. Không dùng thời điểm của máy khách một mình để quyết định bản ghi thắng khi xung đột. Dùng phiên bản phía máy chủ và cập nhật có điều kiện.
4. `TICKET_CREATED` cho biết Tendoo đã trả ID ticket. `LINKING_REQUIRED` chờ người dùng bổ sung SKU. Cờ `manualLinkRequired` phải giữ khi đã từng xác nhận thiếu liên kết. Lệnh tạo phiếu chỉ chạy sau thao tác **Tạo phiếu nhập** và worker kiểm tra đủ liên kết. `DRAFT_SAVED`, `IMPORTED` và `CANCELLED` cần bằng chứng đã lưu từ Tendoo. Khi hủy thành công lưu bản ghi hủy theo phiên bản, để thiết bị đến muộn khỏi khôi phục trạng thái nhập cũ.
5. Giữ lộ trình đọc dữ liệu lịch sử từ `autotax_demo_tendoo_draft_state_v10` cho phiếu XLSX cũ nếu kho cloud có hỗ trợ. Migration cần theo phiên bản, chống ghi trùng, và giữ khóa cũ khi thiếu định danh cửa hàng. Bản ghi chưa rõ kết quả phải hiện chờ đối soát trên cả hai máy.

## Kiểm thử trước khi gửi lại

- Máy A nhập chính xác hoặc lệch 1 đ. Máy B mở cùng hóa đơn và thấy tương ứng **Đã nhập hàng** hoặc **Đã lưu nháp**, kèm nút hủy đúng loại. Sau hủy đã xác nhận, máy B mở lại được **Nhập hàng**.
- Hai máy bấm nhập cùng hàng trong cùng cửa hàng. Chỉ một máy được gửi thao tác ghi tới Tendoo. Ngắt mạng ngay sau POST hoặc PUT, khởi động lại trình duyệt và đối soát ID đã ghi. Máy B hiện **Đã tạo Ticket** khi chỉ có ticket và hiện đúng nháp/nhập sau khi API xác nhận đúng phiếu.
- Hoàn thành hoặc hủy bên ngoài AutoTax trong lúc đóng Add-on. Khi tra cứu lại kỳ cũ, nhật ký cập nhật đúng từ API. Với phiếu trả tiền, yêu cầu bằng chứng hủy phiếu chi gốc trên đúng giao dịch để mở khóa nhập lại.
- Kiểm thử hai tài khoản, hai MST, hai cửa hàng, đổi phiên giữa chừng, thiếu SKU, phản hồi 401/403, bucket tạm lỗi và máy dùng bản ghi cũ hơn. Thử xung đột để đảm bảo bản ghi đồng bộ cũ khỏi ghi đè kết quả đã xác minh hoặc lần hủy mới.
- Chạy `node --test candidates/autotax-1.3.0.4.18-r85-batch/tests/*.test.mjs` ở gốc repo. Gửi lại link commit, migration, contract cloud, kết quả hai máy và cách ghép vào ứng viên. Tách cấu hình môi trường khỏi source ZIP.
