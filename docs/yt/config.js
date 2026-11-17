/* AutoMedia Web: website Cloudflare Pages uses the Render API.
 * Render's own /yt/ uses same-origin /api, so mobile clients need no configuration.
 * Only this publicly provided Render service is trusted.
 */
window.AUTOMEDIA_API_BASE = location.hostname.endsWith(".onrender.com")
  ? ""
  : "https://autotax-media-web.onrender.com";
