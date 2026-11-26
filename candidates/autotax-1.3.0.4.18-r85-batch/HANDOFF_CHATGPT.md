# Bàn giao AutoTax .18 và luồng nhập hàng Tendoo R85

## Prompt để dán vào ChatGPT

> Tiếp tục phát triển ứng viên AutoTax trong `candidates/autotax-1.3.0.4.18-r85-batch/extension` trên nhánh `feat/autotax-4-18-r85-batch` của `tendoodn/tax`. Bản bàn giao cũng có ở `tendoodn/hddv`. Dùng `.18` làm nền cho giao diện và các chức năng ngoài nhập hàng. Đối chiếu luồng nhập hàng với `AutoTax_1.3.0.4_ShareMST_R85_TEST.zip`. Đọc phần nguyên nhân, các quy tắc cần giữ và cách kiểm thử ở dưới trước khi sửa. Với yêu cầu mới, hãy tái hiện lỗi bằng dữ liệu thử, xác định điểm chuyển trạng thái trong service worker, thêm ca kiểm thử hồi quy và chạy lại cả nhập đơn lẫn nhập hàng loạt. Cuối cùng nêu tệp đã đổi, kết quả kiểm thử và bước cần nghiệm thu trên Tendoo thật.

## Cập nhật đối soát vòng đời Tendoo

Bản này đưa **Hồ sơ MST** lên trước **Chế độ sử dụng**. Trạng thái Ticket, phiếu nháp và phiếu đã nhập có nút thao tác riêng. Khi tra cứu lại kỳ cũ, Add-on đọc lại API theo ID đã ghi, kể cả khi danh sách hóa đơn lấy từ bộ nhớ cục bộ. Nếu mất phản hồi khi tạo phiếu, Add-on thử ghép từ đúng Ticket và đúng phiếu Tendoo. Nếu API chưa trả đủ chứng cứ, giữ trạng thái chờ đối soát và khóa tạo lại. Nếu mất phản hồi sau PUT, đọc lại đúng mã phiếu để nhận trạng thái Tendoo đã lưu.

Phần đồng bộ liên máy dùng tài liệu [PROMPT_CODEX_CLOUD.md](PROMPT_CODEX_CLOUD.md) để bàn giao cho phiên phụ trách cloud. Bản này đã có luồng đọc lại API cùng nhật ký cục bộ.

## Nguồn và vị trí triển khai

- Nền ứng viên là `AutoTax_1.3.0.4.18_R85_API_NEW_UI.zip`. Phần xử lý nhập đơn dùng R85 từ `AutoTax_1.3.0.4_ShareMST_R85_TEST.zip`. Các mô-đun R85 đã trùng byte ở hai bản và vẫn dùng chung, gồm dựng PNG, phân tích tiền và thuế, xác minh SKU, nhà cung cấp, cùng bộ kiểm tra kết quả của phiếu NH.
- `extension/tendoo-ai-core.js` điều phối một hóa đơn từ xác minh phiên, dựng PNG, trích xuất, kiểm tra SKU đến phiếu NH. `extension/tendoo-direct-api.js` thực thi qua service worker. `extension/tendoo-import-batch.js` quyết định hóa đơn nào đủ điều kiện gọi luồng R85 và phân loại kết quả. `extension/panel.js` kết nối nút nhập đơn và hàng loạt với các mô-đun này.
- Đây là thư mục ứng viên đầy đủ để cài unpacked. Cấu trúc ZIP yêu cầu `manifest.json` ngay ở gốc khi giải nén. Giữ ID và thông tin phiên bản manifest theo bản `.18` đã cung cấp. PNG gửi vào R85 dùng lại mẫu tên `KYHIEU_SO_MST_PNG_Dung_Lai.png` của bản `.4`.

## Nguyên nhân đã xác định trong mã nguồn

1. **Lô dừng vì một hóa đơn cần xử lý riêng.** Vòng lặp `.18` đợi trạng thái `IMPORTED` trước khi sang hóa đơn sau. Thiếu SKU có thể khiến lô đợi tới khi phiên hết hạn, còn `DRAFT_SAVED`, thiếu chi tiết và kết quả chưa xác minh có thể dừng cả lô. Bản này ghi kết quả riêng từng hóa đơn rồi chuyển sang hóa đơn kế tiếp. Thay đổi phiên, MST hoặc cửa hàng sẽ dừng lô.
2. **Nút tiếp tục phiếu NH có hai điểm gãy.** Điều kiện `disabled` từng khóa `ORDER_READY` ngay cả khi phiếu có `poId` và chưa có `apiAttempt`. Ngoài ra, `autotax-ai-resume-existing-nh` đã có handler trong `tendoo-direct-api.js` nhưng thiếu trong bộ định tuyến từ Side Panel ở `background.js`. Bản này nối cả hai, cho phép tiếp tục trên chính `poId` cũ khi đủ điều kiện.
3. **Sự kiện cập nhật có thể tự kích hoạt thêm lượt đối soát.** Trước đây giao diện gọi `decorate` khi nhật ký đổi. `decorate` có thể hỏi worker đối soát, rồi worker lại ghi vào cùng nhật ký. Bản này cho `decorate` đọc trạng thái sẵn có khi xử lý sự kiện lưu, và giữ đối soát từ xa khi mở danh sách.
4. **Khóa lô chưa đồng bộ với nhập đơn giữa các cửa sổ.** Cả hai thao tác cùng dùng Web Locks trong bản này. Các lần cập nhật nhật ký từ Side Panel và worker dùng chung một khóa, để hai hóa đơn xử lý đồng thời khỏi ghi đè trạng thái của nhau. Bộ điều phối cũng kiểm tra lịch sử XLSX cũ nhằm giữ khóa đối với phiếu nháp, phiếu đã nhập hoặc lần ghi chưa xác minh.

## Quy tắc cần giữ khi phát triển

- Gọi `AutoTaxAiCore.start` cho cả nhập đơn và từng hóa đơn trong lô. Mọi lần ghi kho đi qua mã R85 trong service worker. Lô xử lý tuần tự theo tài khoản, MST và cửa hàng đã xác minh lúc bắt đầu. Nút Dừng cho phép lượt hiện tại trả kết quả trước khi ngừng gửi hóa đơn tiếp theo.
- Giữ `autotax_ai_ticket_jobs_v1` và các khóa theo tài khoản, MST, hóa đơn. Dữ liệu cũ vẫn đi qua cùng bước kiểm tra. Mọi cập nhật mục trong nhật ký đi qua `AutoTaxAiJournal.update`. Chỉ tính `IMPORTED` sau xác nhận từ Tendoo. `DRAFT_SAVED`, thiếu SKU và kết quả chưa xác minh có trạng thái riêng.
- Giữ `ticketId`, `poId`, `createNhAttempt` và `apiAttempt` khi lần gửi chưa rõ kết quả. Đối soát đúng phiếu trước khi mở khóa. Chỉ tiếp tục phiếu `ORDER_READY` qua API phục hồi khi có `poId` và chưa có `apiAttempt`. Nếu trước đó thiếu liên kết, người dùng mở ticket, liên kết SKU và bấm **Tạo phiếu nhập** trên Tendoo.
- Khi thêm thông điệp giữa giao diện và worker, kiểm tra cả ba điểm `sendMessage`, router `background.js`, và handler `onAction`. Khi thay đổi UI hoặc polling, thử lại việc mở chi tiết và cập nhật tab sau khi một tác vụ hoàn tất.
- Giữ giao diện `.18` ngoài màn hình nhập hàng. Tác vụ trong lô đưa kết quả vào danh sách và chỉ mở Sổ nhập hàng một lần sau khi tất cả hóa đơn đã nhập thành công nếu người dùng bật tùy chọn mở đơn.

## Kiểm thử và đóng gói

Từ gốc kho, chạy Node.js 22 trở lên.

```sh
node --test candidates/autotax-1.3.0.4.18-r85-batch/tests/*.test.mjs
find candidates/autotax-1.3.0.4.18-r85-batch/extension -name '*.js' -print0 | xargs -0 -n 1 node --check
```

Cài `candidates/autotax-1.3.0.4.18-r85-batch/extension` qua `chrome://extensions` → **Load unpacked**. Trên cửa hàng kiểm thử, xác nhận nhập đơn, lô hỗn hợp, tick/bỏ chọn, dừng giữa hai hóa đơn, mở lại ticket thiếu SKU, tiếp tục phiếu NH đã tạo, đối soát phiếu nháp và khôi phục sau khi Chrome đóng. Kiểm tra một phiếu nháp và một lần ghi chưa xác minh vẫn giữ khóa sau khi quét lại hoặc mở thêm cửa sổ.

Tạo ZIP ứng viên từ commit đã kiểm tra bằng lệnh sau.

```sh
git archive --format=zip \
  --output=AutoTax_1.3.0.4.18_R85_BATCH.zip \
  HEAD:candidates/autotax-1.3.0.4.18-r85-batch/extension
unzip -t AutoTax_1.3.0.4.18_R85_BATCH.zip
```

Kết quả xác nhận tại thời điểm bàn giao gồm kiểm thử tự động và chạy giao diện trong Chromium với dữ liệu và API Chrome mô phỏng. Nghiệm thu với hóa đơn và API Tendoo thật cần thực hiện trên cửa hàng kiểm thử.
