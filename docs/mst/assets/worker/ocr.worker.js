/* AutoTax MST — Web Worker đọc mã xác nhận (CAPTCHA)
 * ------------------------------------------------------------------
 * - Model ONNX chạy hoàn toàn trong máy người dùng (onnxruntime-web / WASM).
 * - Tài nguyên (model, wasm, charset) lấy từ Cache Storage: có cache thì dùng,
 *   thiếu thì tải về rồi lưu lại cho lần sau.
 * - Không gửi ảnh CAPTCHA đi đâu. Không gọi dịch vụ OCR bên ngoài.
 * ------------------------------------------------------------------
 */
"use strict";

const ASSET_BASE = "/mst/assets";
const CACHE_NAME = "autotax-mst-assets-v1";

const MODEL_URL = ASSET_BASE + "/model/common.onnx";
const CHARSET_URL = ASSET_BASE + "/model/charset.json";
const WASM_URL = ASSET_BASE + "/lib/ort-wasm-simd-threaded.mjs".replace(".mjs", ".wasm");
const ORT_URL = ASSET_BASE + "/lib/ort.wasm.min.js";
const LIB_BASE = ASSET_BASE + "/lib/";

const CAPTCHA_RX = /^[0-9a-z]{5}$/;
const TARGET_H = 64;

let charset = null;
let allowed = null;
let session = null;
let inputName = null;
let initPromise = null;
let cacheState = { model: false, wasm: false, charset: false };

// ONNX Runtime in cảnh báo hình dạng đầu ra (vô hại) qua console.error.
// Giữ console sạch cho người dùng, không ảnh hưởng kết quả nhận dạng.
(function quietOrtLogs() {
  const orig = console.error;
  console.error = function () {
    const text = Array.prototype.map.call(arguments, String).join(" ");
    if (/VerifyOutputSizes|onnxruntime/i.test(text)) return;
    return orig.apply(console, arguments);
  };
})();

/* ------------------------------- cache ------------------------------- */

async function cacheOpen() {
  try {
    return await caches.open(CACHE_NAME);
  } catch (e) {
    return null;
  }
}

async function cacheMatch(url) {
  const c = await cacheOpen();
  if (!c) return null;
  try {
    return await c.match(url);
  } catch (e) {
    return null;
  }
}

async function cachePut(url, response) {
  const c = await cacheOpen();
  if (!c) return;
  try {
    await c.put(url, response);
  } catch (e) {
    /* quota / opaque response: bỏ qua, lần sau tải lại */
  }
}

/** Lấy tài nguyên: ưu tiên Cache Storage, thiếu thì tải và lưu lại. */
async function loadAsset(url, kind) {
  const hit = await cacheMatch(url);
  if (hit) {
    cacheState[kind] = true;
    return kind === "charset" ? hit.clone().json() : hit.clone().arrayBuffer();
  }
  const res = await fetch(url, { cache: "force-cache", credentials: "same-origin" });
  if (!res.ok) throw new Error("Không tải được " + url + " (HTTP " + res.status + ")");
  await cachePut(url, res.clone());
  cacheState[kind] = true;
  return kind === "charset" ? res.clone().json() : res.arrayBuffer();
}

/* -------------------------------- init -------------------------------- */

async function init() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const cs = await loadAsset(CHARSET_URL, "charset");
    charset = cs;
    allowed = [];
    for (let i = 1; i < cs.length; i++) {
      const ch = cs[i];
      if (typeof ch === "string" && ch.length === 1 && /[0-9a-z]/.test(ch)) allowed.push(i);
    }
    if (!allowed.length) throw new Error("Bộ ký tự OCR không hợp lệ.");

    // Thư viện ONNX (nhỏ, để trình duyệt tự cache HTTP)
    importScripts(ORT_URL);
    if (typeof ort === "undefined") throw new Error("Không nạp được thư viện OCR.");

    ort.env.logLevel = "error";
    ort.env.wasm.numThreads = 1; // chạy đơn luồng: không cần SharedArrayBuffer / COOP-COEP
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = LIB_BASE;
    try {
      ort.env.wasm.wasmBinary = await loadAsset(WASM_URL, "wasm");
    } catch (e) {
      /* Không lấy được bản wasm rời thì để ORT tự tải theo wasmPaths. */
      cacheState.wasm = false;
    }

    const model = await loadAsset(MODEL_URL, "model");
    session = await ort.InferenceSession.create(model, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    inputName = session.inputNames[0];
    return true;
  })();
  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

/* ---------------------------- preprocessing ---------------------------- */

function hasOffscreen() {
  return typeof OffscreenCanvas !== "undefined" && typeof createImageBitmap === "function";
}

async function toGray(bitmap, binarize) {
  const H = TARGET_H;
  const W = Math.max(8, Math.round((bitmap.width * H) / bitmap.height));
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  // CAPTCHA là PNG nền trong suốt -> ghép lên nền trắng trước khi chuyển xám
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  const out = new Float32Array(W * H);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const g = (0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]) / 255;
    out[i] = binarize ? (g < 0.62 ? 0 : 1) : g;
  }
  return { data: out, width: W, height: H };
}

function decode(tensor) {
  const dims = tensor.dims;
  const data = tensor.data;
  let T, C, step;
  if (dims.length === 3) {
    if (dims[1] === 1) {
      T = dims[0];
      C = dims[2];
    } else {
      T = dims[1];
      C = dims[2];
    }
    step = C;
  } else {
    T = dims[0];
    C = dims[1];
    step = C;
  }
  let prev = 0;
  let text = "";
  for (let t = 0; t < T; t++) {
    const base = t * step;
    let best = -1;
    let bestVal = -Infinity;
    for (let k = 0; k < allowed.length; k++) {
      const v = data[base + allowed[k]];
      if (v > bestVal) {
        bestVal = v;
        best = allowed[k];
      }
    }
    if (data[base] > bestVal) {
      prev = 0;
      continue;
    }
    if (best !== prev) text += charset[best];
    prev = best;
  }
  return text.replace(/[^0-9a-z]/g, "").toLowerCase();
}

/* -------------------------------- ocr --------------------------------- */

async function recognize(binary, binarize) {
  await init();
  if (!hasOffscreen()) throw new Error("NO_OFFSCREEN");
  const blob = new Blob([binary], { type: "image/png" });
  const bitmap = await createImageBitmap(blob);
  let gray;
  try {
    gray = await toGray(bitmap, binarize);
  } finally {
    if (bitmap && bitmap.close) bitmap.close();
  }
  const tensor = new ort.Tensor("float32", gray.data, [1, 1, gray.height, gray.width]);
  const out = await session.run({ [inputName]: tensor });
  return decode(out[session.outputNames[0]]);
}

/**
 * Đọc 2 lần với 2 cách tiền xử lý khác nhau. Hai kết quả lệch nhau = ảnh khó,
 * trả về null để tầng gọi đổi ảnh CAPTCHA khác (giữ nguyên cơ chế xác minh).
 */
async function recognizeVerified(binary) {
  const a = await recognize(binary, false);
  if (!CAPTCHA_RX.test(a)) return null;
  const b = await recognize(binary, true);
  if (b && b !== a) return null;
  return a;
}

/* ------------------------------ messages ------------------------------ */

function reply(msg) {
  self.postMessage(msg);
}

self.addEventListener("message", (ev) => {
  const msg = ev.data || {};
  if (msg.t === "init") {
    init()
      .then(() => reply({ t: "ready", cached: { ...cacheState } }))
      .catch((err) => reply({ t: "fatal", error: String((err && err.message) || err) }));
    return;
  }
  if (msg.t === "ocr") {
    const id = msg.id;
    const binary = msg.buffer;
    recognizeVerified(binary)
      .then((code) => reply({ t: "result", id, code: code || null }))
      .catch((err) =>
        reply({ t: "result", id, code: null, error: String((err && err.message) || err) })
      );
    return;
  }
  if (msg.t === "status") {
    reply({ t: "status", cached: { ...cacheState }, ready: !!session });
  }
});
