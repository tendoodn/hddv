/* Cloudflare Worker route, scoped to /yt/api/* only.
   This API requires the separate autotax-yt-media Worker + Container deployment.
   The frontend probes /yt/api/health and shows an offline notice until it is ready. */
window.AUTOMEDIA_API_BASE = "/yt";
