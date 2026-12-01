#!/usr/bin/env node
/* AutoTax MST — proxy Node.js (tuỳ chọn, không bắt buộc tất cả các npm).
 * Dùng khi bạn muốn tự chạy trên VPS riêng thay vì Cloudflare Pages Function.
 *
 *   node backend/node-proxy.js --port 8787 --static ./docs
 *
 * - /mst/api/health  -> kiểm tra proxy
 * - /mst/api/rpc     -> chuyển tiếp tra cứu (cùng gốc, không CORS)
 * - các đường dẫn khác: trả file tĩnh trong thư mục --static (nếu có)
 *
 * Không chứa khoá bí mật, không lưu dữ liệu tra cứu.
 */
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { handleRpc, handleHealth } from "./functions/mst/api/_core.js";

const args = process.argv.slice(2);
const getArg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const PORT = Number(getArg("--port", process.env.PORT || 8787));
const STATIC_DIR = resolve(getArg("--static", ""));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

async function readBody(req, limit = 16 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("payload_too_large"), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function send(res, response) {
  const headers = {};
  response.headers.forEach((v, k) => (headers[k] = v));
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
}

async function serveStatic(req, res, pathname) {
  if (!STATIC_DIR) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const filePath = join(STATIC_DIR, normalize(rel).replace(/^(\.\.[/\\])+/, ""));
  if (!filePath.startsWith(STATIC_DIR)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) return serveStatic(req, res, pathname.replace(/\/?$/, "/") + "index.html");
    const body = await readFile(filePath);
    const ext = extname(filePath).toLowerCase();
    const immutable = /\/(lib|model)\//.test(filePath);
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
    res.end(body);
  } catch (e) {
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<!doctype html><meta charset=utf-8><h1>404</h1>");
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  const path = url.pathname;

  try {
    if (path === "/mst/api/health") return await send(res, handleHealth());
    if (path === "/mst/api/rpc") {
      const body = await readBody(req);
      const request = new Request(url.toString(), {
        method: req.method,
        headers: { "content-type": req.headers["content-type"] || "application/json" },
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
      });
      return await send(res, await handleRpc(request));
    }
    return await serveStatic(req, res, path);
  } catch (e) {
    const status = e && e.status ? e.status : 500;
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ success: false, error: String((e && e.message) || e) }));
  }
});

server.listen(PORT, () => {
  console.log("[autotax-mst] proxy listening on http://127.0.0.1:" + PORT);
  if (STATIC_DIR) console.log("[autotax-mst] static root: " + STATIC_DIR);
});
