# AutoTax · Tra cứu MST (bản web độc lập)

Trang tra cứu mã số thuế chạy hoàn toàn bằng tệp tĩnh: **không npm, không build, không khoá bí mật**.
Xuất phát từ tiện ích “Tra cứu MST + Tự điền mã xác nhận”, nay tách thành web app riêng, giữ giao diện
kiểu Zaka và đổi thương hiệu sang **AutoTax**.

---

## 1. Có gì trong gói

```
index.html                 Trang chính (đặt ngay gốc /mst)
manifest.webmanifest       PWA: cài lên PC / điện thoại
sw.js                      Service Worker: cache giao diện + tài nguyên
ocr-frame.html             Cầu OCR dùng chung (addon gọi vào đây)
_headers                   Gợi ý header cache cho Cloudflare Pages
assets/
  app.css  app.js  config.js
  worker/ocr.worker.js     Bộ đọc CAPTCHA chạy trong Web Worker
  lib/ort.wasm.min.js      ONNX Runtime Web
  lib/ort-wasm-simd-threaded.mjs / .wasm
  lib/xlsx.full.min.js     Xuất Excel
  model/common.onnx        Model đọc CAPTCHA (offline)
  model/charset.json
  icons/                   Icon PWA + favicon
backend/
  functions/mst/api/[[path]].js   Proxy Cloudflare Pages (tuỳ chọn)
  functions/mst/api/_core.js
  node-proxy.js                   Proxy Node.js (tuỳ chọn, cho VPS)
```

Tổng dung lượng khoảng 25 MB, phần lớn là model OCR + wasm. **Không có khoá bí mật nào trong gói.**

---

## 2. Triển khai lên `https://tracuuhoadon.top/mst`

### 2.1 Chép tệp

Giải nén gói này vào `docs/mst/` của repo `tendoodn/hddv`:

```
docs/mst/index.html
docs/mst/assets/...
docs/mst/sw.js
docs/mst/ocr-frame.html
docs/mst/manifest.webmanifest
```

### 2.2 Bỏ trang cũ cùng đường dẫn

Repo đang có `docs/mst.html` — Cloudflare Pages sẽ ưu tiên tệp này cho đường dẫn `/mst`,
khiến trang mới không hiện. Đổi tên hoặc xoá nó (nên giữ một bản dự phòng):

```bash
git mv docs/mst.html docs/_legacy/mst.html      # hoặc: git rm docs/mst.html
```

Không đụng tới bất kỳ trang AutoTax nào khác (trang chủ, `/hoadon`, `/tra-cuu`… đều giữ nguyên).

### 2.3 Bật proxy (khuyến nghị, không bắt buộc)

Proxy giúp trang gọi nguồn dữ liệu qua đường dẫn **cùng gốc** `/mst/api/*`, không vướng CORS và
không lộ địa chỉ broker ra phía trình duyệt.

```bash
mkdir -p functions/mst/api
cp docs/mst/backend/functions/mst/api/_core.js        functions/mst/api/_core.js
cp 'docs/mst/backend/functions/mst/api/[[path]].js'   'functions/mst/api/[[path]].js'
```

Sau khi deploy, kiểm tra: `https://tracuuhoadon.top/mst/api/health` → `{"ok":true,...}`.

> Không bật proxy vẫn chạy được **khi trang nằm trên `tracuuhoadon.top`**: trang tự gọi trực tiếp
> broker AutoTax Edge (broker chỉ cho phép đúng origin này).

### 2.4 Header cho Service Worker (để PWA + offline hoạt động ở đường dẫn `/mst`)

Cloudflare Pages chỉ đọc `_headers` ở **gốc thư mục output**. Gộp nội dung `docs/mst/_headers`
vào `docs/_headers` (nếu chưa có thì tạo), tối thiểu hai dòng sau:

```
/mst/sw.js
  Service-Worker-Allowed: /mst
  Cache-Control: no-cache
```

Nếu bỏ qua bước này, trang vẫn chạy bình thường; chỉ phần “cài như app” và offline có thể không bật
ở đúng đường dẫn `/mst` (khi đó Service Worker chỉ phủ `/mst/`).

### 2.5 Không cần

- Không cần `npm install`, không cần build lại.
- Không cần Add-on, Render, máy chủ AI: OCR chạy trong trình duyệt.

---

## 3. Nguồn dữ liệu và cơ chế xác minh

| Nhóm kết quả | Nguồn | Ghi chú |
|---|---|---|
| **Nguồn API** | AutoTax Edge broker (XInvoice được cấp phép) | Trả nhanh, không cần CAPTCHA |
| **Cổng DN** | `tracuunnt.gdt.gov.vn/tcnnt/mstdn.jsp` | CAPTCHA do cổng cấp, **cổng xác minh** |
| **Cổng TNCN** | `tracuunnt.gdt.gov.vn/tcnnt/mstcn.jsp` | Như trên |

- Một MST được tra ở **cả hai cổng**; kết quả mỗi cổng lưu thành **nhóm riêng** — không nhóm nào
  ghi đè nhóm nào. Một MST vừa có người nộp thuế vừa có TNCN sẽ hiện **cả hai dòng**.
- MST 13 số (chi nhánh) được tra theo MST gốc 10 số ở cổng thuế, nhưng vẫn giữ nguyên mã 13 số
  trên kết quả và trên tệp xuất.
- Cơ chế xác minh giữ nguyên: mã CAPTCHA luôn do cổng sinh ra và cổng kiểm tra; trang chỉ đọc ảnh
  và gửi mã trả lại cổng.
- Nếu CAPTCHA sai, cổng trả lại đúng form tra cứu **không kèm câu báo lỗi** — trang nhận diện
  trường hợp này là “sai mã” (không phải “không có dữ liệu”) và đổi mã khác.

### Dừng ngay khi có kết quả

- Mỗi cổng: cổng trả dữ liệu (kể cả rỗng) là **dừng**, không đọc thêm CAPTCHA, không thử lại.
- Mỗi MST: tra xong hai cổng là dừng, không quét lại.
- Nguồn báo giới hạn lượt (429): chờ và thử lại trong hạn mức; quá hạn mức thì **tự dừng cả lượt**
  và giữ nguyên kết quả đã có, kèm nút **Tiếp tục**.

---

## 4. Tuỳ chọn trên trang

- **Đối chiếu Cổng Thuế**: `Đủ 2 cổng` (mặc định) · `Cổng chính` (nhanh, ít CAPTCHA) · `Tắt`.
- **Tự đọc CAPTCHA (OCR)**: bật/tắt. Tắt thì trang hiện ảnh để nhập tay.
- **Dừng ngay khi có kết quả**: bật (mặc định) thì mỗi cổng chỉ thử tối đa 2 lần; tắt thì thử nhiều hơn.
- **Sáng / tối**: theo hệ thống, hoặc chọn tay trong Cài đặt.
- **Xuất Excel / CSV / Sao chép / In**: nút ở thanh kết quả.

---

## 5. Quyền riêng tư và bộ nhớ đệm

- Kết quả tra cứu **chỉ nằm trong bộ nhớ tab**; đóng tab là mất. Không ghi vào `localStorage`.
- `sessionStorage` chỉ lưu **danh sách mã vừa tra** (tối đa 10) để bấm tra lại; có nút **Xoá**.
- `localStorage` chỉ lưu **tuỳ chọn giao diện** (sáng/tối, chế độ đối chiếu).
- Cache Storage: giao diện, model OCR, wasm, thư viện. **Không cache phản hồi API**
  (`/mst/api/*` bị Service Worker bỏ qua hoàn toàn).
- Ảnh CAPTCHA chỉ được đọc trong trình duyệt; không gửi tới dịch vụ OCR nào.

---

## 6. Kiểm thử đã chạy trước khi bàn giao

- Tải trang, không lỗi JavaScript; sáng/tối; PC 1280×1000 và mobile 390×844 (không tràn ngang).
- Tra 1 MST và tra lô 3 MST (gồm 10 số, 13 số): hiển thị đúng 3 nhóm, không ghi đè.
- OCR: đọc CAPTCHA thật, lưu model/wasm vào Cache Storage, lần sau dùng lại cache.
- Nhập CAPTCHA tay khi tắt OCR; bấm **Dừng** giữa lô; **Tiếp tục** sau khi bị giới hạn lượt.
- Xuất `.xlsx` (mở được bằng Excel/LibreOffice), `.csv` (UTF-8 BOM, không lỗi font), sao chép TSV.
- Service Worker: cài, cache shell, tải lại trang khi **ngoại tuyến** vẫn mở được.
- Không có dữ liệu cá nhân trong `localStorage`.

---

## 7. Xử lý sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Trang trắng, `/mst` vẫn ra trang cũ | Chưa đổi tên `docs/mst.html` (mục 2.2) |
| “Nguồn đang giới hạn lượt” | Cổng/broker giới hạn theo IP dùng chung. Chờ vài phút, bấm **Tiếp tục** |
| Không có nhóm “Cổng DN / Cổng TNCN” | Broker chưa cấu hình API key, hoặc bị 429; vẫn dùng được **Nguồn API** |
| Không cài được PWA | Thiếu header `Service-Worker-Allowed` (mục 2.4), hoặc đang mở ở đường dẫn khác `/mst` |
| OCR chậm lần đầu | Đang tải model (~14 MB) vào Cache Storage; lần sau tức thì |
| Muốn xoá cache | Cài đặt → “Xoá bộ nhớ đệm tài nguyên” |

---

## 8. Tiện ích đi kèm (tệp riêng)

`AutoTax_MST_Addon_v3.1.zip` — bản extension tinh gọn (~90 KB, không nhúng model):

- Tra trực tiếp Cổng Thuế bằng quyền extension: không CORS, không cần proxy.
- Mỗi MST lấy **cả người nộp thuế và TNCN**, giữ riêng từng nhóm.
- **Bộ đọc CAPTCHA tải từ chính repo `/mst`** (`/mst/ocr-frame.html` + `assets/worker`, `assets/model`).
- Tự điền CAPTCHA trên trang thuế, tuỳ chọn tự bấm nút; **dừng ngay khi trang đã có kết quả**.
- Xuất Excel không cần thư viện ngoài.

Cài: `chrome://extensions` → bật Developer mode → *Load unpacked* → chọn thư mục đã giải nén.

---

Nguồn dữ liệu chính thức: Cục Thuế — `tracuunnt.gdt.gov.vn`.
