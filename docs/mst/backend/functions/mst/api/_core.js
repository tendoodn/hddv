/* AutoTax MST — lõi proxy dùng chung cho Cloudflare Pages Function và Node.
 * ------------------------------------------------------------------
 * Mục đích: trang web /mst gọi nguồn dữ liệu qua đường dẫn CÙNG GỐC
 * (/mst/api/rpc) để không vướng CORS và không lộ bất kỳ khoá bí mật nào.
 *
 * - Chỉ chuyển tiếp tới ĐÚNG một điểm cuối đã cấp phép (AutoTax Edge broker).
 * - Không mở relay tới URL tuỳ ý, không nhận URL từ phía client.
 * - Không ghi log dữ liệu tra cứu, không lưu nội dung phản hồi.
 * ------------------------------------------------------------------
 */

export const BROKER_URL =
  "https://lggtdlxztweyyzdcjkbg.supabase.co/functions/v1/autotax-mst-lookup";

/** Các thao tác được phép chuyển tiếp (đúng hợp đồng của broker). */
export const ALLOWED_OPS = new Set([
  "capabilities",
  "personal_lookup",
  "official_captcha",
  "official_lookup",
]);

const MAX_BODY = 16 * 1024;
const MAX_CODES = 20;
const UPSTREAM_TIMEOUT = 25000;

/** Kiểm tra + thu gọn payload trước khi gửi lên broker. */
export function sanitizePayload(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("bad_payload");
  }

  // Tra cứu theo lô: { codes: [...] }
  if (Array.isArray(raw.codes)) {
    const codes = raw.codes
      .slice(0, MAX_CODES)
      .map((c) => String(c == null ? "" : c).trim())
      .filter((c) => /^\d{10}(-?\d{3})?$|^\d{12}$/.test(c));
    if (!codes.length) throw new Error("invalid_tax_code");
    return { codes };
  }

  // Thao tác đơn: { op, ... }
  const op = String(raw.op || "");
  if (!ALLOWED_OPS.has(op)) throw new Error("op_not_allowed");
  const out = { op };

  if (op === "personal_lookup" || op === "official_lookup") {
    const id = String(raw.identifier == null ? "" : raw.identifier).trim();
    if (!/^\d{10}(-?\d{3})?$|^\d{12}$/.test(id)) throw new Error("invalid_tax_code");
    out.identifier = id;
  }
  if (op === "official_captcha" || op === "official_lookup") {
    const kind = String(raw.kind || "");
    if (kind !== "business" && kind !== "personal") throw new Error("invalid_kind");
    out.kind = kind;
  }
  if (op === "official_lookup") {
    const captcha = String(raw.captcha == null ? "" : raw.captcha).trim().slice(0, 12);
    const session = String(raw.session == null ? "" : raw.session).slice(0, 2048);
    if (!captcha || !session) throw new Error("captcha_required");
    out.captcha = captcha;
    out.session = session;
  }
  return out;
}

/** Gọi broker phía máy chủ (không lộ endpoint/không vướng CORS). */
export async function callBroker(payload, attempt = 0) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT);
  try {
    const res = await fetch(BROKER_URL + "?forceFunctionRegion=ap-southeast-1", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://tracuuhoadon.top",
        "User-Agent": "AutoTax-MST-Proxy/1.0",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error("upstream_invalid_json");
    }
    if (!res.ok) {
      const err = new Error(data && data.error ? data.error : "upstream_http_" + res.status);
      err.status = res.status;
      throw err;
    }
    return { status: 200, data };
  } catch (e) {
    // Broker thỉnh thoảng đóng kết nối ở request đầu tiên (upstream GDT chậm).
    // Thử lại đúng một lần để người dùng không thấy lỗi vặt.
    const msg = String((e && e.message) || e);
    const transient = /body from connection|ECONNRESET|socket hang up|fetch failed|network/i.test(msg);
    if (transient && attempt < 1) {
      await new Promise((r) => setTimeout(r, 600));
      return callBroker(payload, attempt + 1);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Xử lý một request proxy (dùng chung cho Pages Function và Node server). */
export async function handleRpc(request) {
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });

  if (request.method !== "POST") return json({ success: false, error: "method_not_allowed" }, 405);

  const len = Number(request.headers.get("content-length") || 0);
  if (len > MAX_BODY) return json({ success: false, error: "payload_too_large" }, 413);

  let raw;
  try {
    raw = await request.json();
  } catch (e) {
    return json({ success: false, error: "bad_json" }, 400);
  }

  let payload;
  try {
    payload = sanitizePayload(raw);
  } catch (e) {
    return json({ success: false, error: String(e.message || e) }, 400);
  }

  try {
    const upstream = await callBroker(payload);
    return json(upstream.data, 200);
  } catch (e) {
    const err = String(e && e.message ? e.message : e);
    const status = e && (e.status === 429 || e.status === 503) ? 429 : 502;
    return json({ success: false, error: err }, status);
  }
}

export function handleHealth() {
  return new Response(
    JSON.stringify({ ok: true, service: "autotax-mst-proxy", version: "1.0.0" }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
