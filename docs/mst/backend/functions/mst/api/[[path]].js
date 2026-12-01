/* AutoTax MST — Cloudflare Pages Function
 * ------------------------------------------------------------------
 * Vị trí đặt file trong repo:
 *   functions/mst/api/[[path]].js
 *   functions/mst/api/_core.js
 *
 * Sau khi deploy, trang /mst gọi:
 *   GET  /mst/api/health   -> kiểm tra proxy đã bật
 *   POST /mst/api/rpc      -> chuyển tiếp yêu cầu tra cứu (cùng gốc, không CORS)
 *
 * Không chứa khoá bí mật. Không lưu dữ liệu tra cứu.
 * ------------------------------------------------------------------
 */

import { handleRpc, handleHealth } from "./_core.js";

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const path = url.pathname.replace(/\/+$/, "");

  if (path.endsWith("/health")) {
    if (context.request.method !== "GET") {
      return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }
    return handleHealth();
  }

  if (path.endsWith("/rpc")) {
    return handleRpc(context.request);
  }

  return new Response(JSON.stringify({ ok: false, error: "not_found" }), {
    status: 404,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
