# Backend proxy cho `/mst` (tuỳ chọn)

Trang web gọi nguồn dữ liệu qua **một đường dẫn cùng gốc**:

| Đường dẫn | Việc |
|---|---|
| `GET  /mst/api/health` | Kiểm tra proxy đã bật |
| `POST /mst/api/rpc` | Chuyển tiếp yêu cầu tra cứu tới AutoTax Edge broker |

## Vì sao cần

- Trình duyệt không gọi thẳng được một số nguồn (CORS, cookie phiên).
- Giữ địa chỉ broker ở phía máy chủ, phía client chỉ thấy `/mst/api/rpc`.
- **Không chứa khoá bí mật.** Broker tự xác thực bằng cấu hình của nó.

## Cách 1 — Cloudflare Pages Function (khuyến nghị)

```
functions/mst/api/[[path]].js   ← sao từ backend/functions/mst/api/
functions/mst/api/_core.js
```

Deploy xong kiểm tra `https://<domain>/mst/api/health`.

## Cách 2 — Node.js (VPS riêng)

```bash
node backend/node-proxy.js --port 8787 --static ./docs
```

Sau đó trỏ `/mst/api/` của web server (nginx/caddy) về `http://127.0.0.1:8787/mst/api/`.

## Cách 3 — Không dùng proxy

Trang tự phát hiện `/mst/api/health` không có và gọi trực tiếp broker.
Cách này **chỉ chạy khi trang nằm trên `tracuuhoadon.top`** (broker giới hạn origin).

## Hợp đồng dữ liệu

```jsonc
// tra theo lô
{ "codes": ["075182007153", "0101243150-001"] }
// → { "data": [ { "mst": "...", "name": "...", "address": "...", "office": "...", "status": "..." } ] }

// CAPTCHA của cổng
{ "op": "official_captcha", "kind": "business" | "personal" }
// → { "image": "data:image/png;base64,...", "session": "..." }

// tra tại cổng (cổng xác minh CAPTCHA)
{ "op": "official_lookup", "kind": "business", "identifier": "075182007153",
  "captcha": "abc12", "session": "..." }
// → { "found": true, "record": { "name": "...", "address": "...", "office": "...", "status": "..." } }

// năng lực nguồn
{ "op": "capabilities" }
```

Proxy chỉ cho phép đúng các thao tác trên, tối đa 20 mã mỗi lô, không nhận URL từ client,
không ghi log dữ liệu tra cứu.
