/* Cloudflare Workers Paid + Containers.
 * Scoped route ONLY: https://tracuuhoadon.top/yt/api/*
 * Does not intercept or modify the existing AutoTax Pages application.
 */
import { DurableObject } from "cloudflare:workers";

const PORT = 8000;
const INACTIVITY_MS = 12 * 60 * 1000;
const ALLOW_ORIGINS = new Set([
  "https://tracuuhoadon.top",
  "https://tracuuhoadon.pages.dev"
]);

export class AutoMediaContainer extends DurableObject {
  starting;

  constructor(ctx, env) {
    super(ctx, env);
    const container = ctx.container;
    if (container?.running) {
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(INACTIVITY_MS));
    }
  }

  async fetch(request) {
    // Share startup among concurrent requests. The following call uses the same
    // Durable Object for info, jobs, polling, and actual files.
    this.starting ??= this.startAndWaitForPort().finally(() => {
      this.starting = undefined;
    });
    await this.starting;

    const url = new URL(request.url);
    url.pathname = url.pathname.replace(/^\/yt(?=\/api\/)/, "");
    url.protocol = "http:";
    url.host = "container";
    const forwarded = new Request(url, request);
    forwarded.headers.delete("host");
    // Inject the visitor IP supplied by Cloudflare (never trust client-sent
    // X-AutoMedia-Client-IP). Backend uses it only for a short rate-limit window.
    forwarded.headers.set("X-AutoMedia-Client-IP", request.headers.get("CF-Connecting-IP") || "unknown");
    return this.ctx.container.getTcpPort(PORT).fetch(forwarded);
  }

  async startAndWaitForPort() {
    const container = this.ctx.container;
    if (!container.running) {
      container.start({
        image: container.images.base,
        instance: "standard-1",
        enableInternet: true,
        env: {
          MAX_WORKERS: "1",
          MAX_FILE_MB: "200",
          MAX_DURATION_SECONDS: "3600",
          FILE_TTL_SECONDS: "600",
          ALLOWED_ORIGINS: Array.from(ALLOW_ORIGINS).join(",")
        }
      });
    }
    await container.setInactivityTimeout(INACTIVITY_MS);
    const port = container.getTcpPort(PORT);
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const response = await port.fetch("http://container/api/health", {
          signal: AbortSignal.timeout(1000)
        });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {
        // The container may still be starting up.
      }
      await scheduler.wait(200);
    }
    throw Error("AutoMedia container failed its startup health check");
  }
}

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/yt/api/")) {
      return new Response("Not found", { status: 404 });
    }
    if (!["GET", "POST", "OPTIONS"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405 });
    }
    const origin = request.headers.get("Origin");
    if (origin && !ALLOW_ORIGINS.has(origin)) {
      return new Response("Origin not allowed", { status: 403 });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin || "https://tracuuhoadon.top",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "600",
          "Vary": "Origin"
        }
      });
    }
    if (request.method === "POST" && !request.headers.get("content-type")?.startsWith("application/json")) {
      return new Response("Content-Type must be application/json", { status: 415 });
    }
    return env.AUTOMEDIA_CONTAINER.getByName("automedia-v1").fetch(request);
  }
};
