// AutoTax UI audit (R138): overlap / overflow / clipping / tap-size / animation
// checks on a LOCAL production build, 6 viewports incl. PWA standalone.
// Scope: /, /lite/, /gioi-thieu/ (+ /signin/ as shared-asset guard).
// Out of scope by owner decision: /tp /baogia /mst /pdf /k /hddt.
// Usage:
//   node cloudflare/pages/build.mjs --mode=staging
//   python3 tools/qa/serve.py .cloudflare-pages-dist 8787 &
//   node tools/qa/ui-audit.mjs http://127.0.0.1:8787 ./qa-out
// Env: ONLY=/,/lite/  VPS=phone-390,desktop-1440  CHROME=/path/to/chrome
// Supabase is replaced by an offline double so the signed-in shell renders
// with empty data; results are layout checks, not data/E2E checks.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const OUT = process.argv[3] || './ui';
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { id: 'desktop-1440', width: 1440, height: 900, mobile: false, dpr: 1 },
  { id: 'laptop-1280', width: 1280, height: 720, mobile: false, dpr: 1 },
  { id: 'tablet-768', width: 768, height: 1024, mobile: true, dpr: 2 },
  { id: 'phone-390', width: 390, height: 844, mobile: true, dpr: 3 },
  { id: 'phone-360', width: 360, height: 740, mobile: true, dpr: 3 },
  { id: 'pwa-390', width: 390, height: 800, mobile: true, dpr: 3, standalone: true },
];

// Public routes (excluding /tp /baogia /mst /pdf as requested) + workspace shells.
const ROUTES = [
  { path: '/', auth: true },
  { path: '/lite/', auth: true },
  { path: '/gioi-thieu/', auth: false },
  { path: '/signin/', auth: false },
];

// Minimal offline Supabase double so the signed-in shell renders without network.
const SUPABASE_STUB = `
(()=>{const user={id:'00000000-0000-4000-8000-000000000001',email:'qa@example.test',user_metadata:{full_name:'QA Layout'}};
const session={access_token:'qa',refresh_token:'qa',expires_at:Math.floor(Date.now()/1000)+3600,user};
const result={data:null,error:null,count:0};
const chain=()=>{const p=new Proxy(function(){},{get(t,k){if(k==='then')return (ok,bad)=>Promise.resolve(result).then(ok,bad);if(k==='catch'||k==='finally')return f=>Promise.resolve(result)[k](f);return ()=>p},apply(){return p}});return p};
const signed=!!window.__qaSignedIn;const auth={getSession:async()=>({data:{session:signed?session:null},error:null}),getUser:async()=>({data:{user:signed?user:null},error:null}),
onAuthStateChange(cb){setTimeout(()=>{try{cb('INITIAL_SESSION',signed?session:null)}catch(e){}},0);return{data:{subscription:{unsubscribe(){}}}}},
signOut:async()=>({error:null}),refreshSession:async()=>({data:{session},error:null}),setSession:async()=>({data:{session},error:null})};
const client={auth,from:()=>chain(),rpc:()=>chain(),channel:()=>({on(){return this},subscribe(){return this},unsubscribe(){}}),removeChannel(){},functions:{invoke:async()=>result},storage:{from:()=>chain()}};
window.supabase={createClient:()=>client};})();`;

async function audit(page, vp) {
  return page.evaluate(({ mobile }) => {
    const vw = innerWidth, vh = innerHeight;
    const vis = el => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return null;
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return null;
        if (n.tagName === 'DIALOG' && !n.open) return null;
        if (n.hidden) return null;
      }
      return r;
    };
    const label = el => {
      const id = el.id ? '#' + el.id : '';
      const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      const txt = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `${el.tagName.toLowerCase()}${id}${cls}${txt ? ' "' + txt + '"' : ''}`;
    };
    const ownText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim().length > 1);
    const all = [...document.body.querySelectorAll('*')];
    const interactive = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[tabindex]:not([tabindex="-1"])';
    const items = [];
    for (const el of all) {
      if (['SCRIPT', 'STYLE', 'svg', 'path', 'BR', 'NOSCRIPT'].includes(el.tagName)) continue;
      const isI = el.matches(interactive), isT = ownText(el);
      if (!isI && !isT) continue;
      const r = vis(el); if (!r) continue;
      items.push({ el, r, isI, isT });
    }
    // Overlaps: only pairs that are not ancestor/descendant, both rendered at the overlap point.
    const overlaps = [];
    const sx = scrollX, sy = scrollY;
    for (let i = 0; i < items.length && overlaps.length < 60; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const x1 = Math.max(a.r.left, b.r.left), x2 = Math.min(a.r.right, b.r.right);
        const y1 = Math.max(a.r.top, b.r.top), y2 = Math.min(a.r.bottom, b.r.bottom);
        if (x2 - x1 < 4 || y2 - y1 < 4) continue;
        const inter = (x2 - x1) * (y2 - y1);
        const small = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
        if (inter / small < 0.25) continue;
        const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
        if (cx < 0 || cy < 0 || cx > vw || cy > vh) continue; // only check what is on screen
        const stack = document.elementsFromPoint(cx, cy);
        const hitA = stack.some(n => a.el === n || a.el.contains(n)), hitB = stack.some(n => b.el === n || b.el.contains(n));
        if (!hitA || !hitB) continue;
        overlaps.push({ a: label(a.el), b: label(b.el), ratio: +(inter / small).toFixed(2), at: [Math.round(cx), Math.round(cy)] });
      }
    }
    const clipped = [];
    for (const { el, r, isT } of items) {
      if (!isT) continue;
      const cs = getComputedStyle(el);
      if ((cs.overflowX === 'hidden' || cs.overflowX === 'clip') && el.scrollWidth > el.clientWidth + 2 && cs.textOverflow !== 'ellipsis')
        clipped.push({ el: label(el), scroll: el.scrollWidth, client: el.clientWidth });
      if (clipped.length > 30) break;
    }
    const offscreen = [];
    for (const { el, r, isI } of items) {
      if (!isI) continue;
      if (r.right > vw + 1 || r.left < -1) {
        let scroller = false;
        for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
          const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll') { scroller = true; break; }
        }
        if (!scroller) offscreen.push({ el: label(el), left: Math.round(r.left), right: Math.round(r.right) });
      }
      if (offscreen.length > 30) break;
    }
    const smallTargets = mobile ? items.filter(x => x.isI && x.r.top < vh && (x.r.width < 24 || x.r.height < 24)).slice(0, 25).map(x => ({ el: label(x.el), w: Math.round(x.r.width), h: Math.round(x.r.height) })) : [];
    const anims = document.getAnimations();
    const infinite = anims.filter(a => a.effect?.getTiming?.().iterations === Infinity && a.playState === 'running');
    const blurNodes = all.filter(el => { const cs = getComputedStyle(el); return (cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.filter && cs.filter.includes('blur')); }).length;
    return {
      layoutViewport: [vw, vh], docWidth: document.documentElement.scrollWidth, docHeight: document.documentElement.scrollHeight,
      horizontalOverflow: document.documentElement.scrollWidth > vw + 1,
      domNodes: all.length, runningAnimations: anims.filter(a => a.playState === 'running').length, infiniteAnimations: infinite.length,
      infiniteTargets: [...new Set(infinite.map(a => a.effect?.target ? label(a.effect.target) : '?'))].slice(0, 12),
      backdropOrBlurNodes: blurNodes,
      overlaps, clipped, offscreen, smallTargets,
    };
  }, { mobile: vp.mobile });
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
const report = [];
for (const vp of VIEWPORTS.filter(v => !process.env.VPS || process.env.VPS.split(',').includes(v.id))) {
  for (const route of ROUTES.filter(r => !process.env.ONLY || process.env.ONLY.split(',').includes(r.path))) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr, isMobile: vp.mobile, hasTouch: vp.mobile, locale: 'vi-VN', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + String(e.message).slice(0, 200)));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
    // Offline sandbox: external hosts are unreachable; answer Supabase CDN with a local double.
    await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => {
      const u = r.request().url();
      if (/supabase-js|supabase\.js/.test(u)) return r.fulfill({ status: 200, contentType: 'application/javascript', body: SUPABASE_STUB });
      return r.abort();
    });
    if (route.auth) {
      await ctx.addInitScript(() => { window.__qaSignedIn = true; try { localStorage.setItem('sb-lggtdlxztweyyzdcjkbg-auth-token', '{"qa":true}'); } catch {} });
    }
    if (vp.standalone) {
      const cdp = await ctx.newCDPSession(page);
      try { await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }] }); } catch (e) { errors.push('display-mode emulation unsupported'); }
    }
    let status = 0, t0 = Date.now();
    try {
      const res = await page.goto(BASE + route.path, { waitUntil: 'load', timeout: 30000 });
      status = res?.status() ?? 0;
    } catch (e) { errors.push('goto: ' + e.message.slice(0, 120)); }
    const loadMs = Date.now() - t0;
    await page.waitForTimeout(2500);
    const finalUrl = page.url().replace(BASE, '');
    const name = `${vp.id}__${route.path.replace(/[\/.]+/g, '_').replace(/^_|_$/g, '') || 'root'}`;
    try { await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false, timeout: 20000 }); } catch (e) { errors.push('screenshot timeout (main thread/compositor busy)'); }
    let data = {};
    try { data = await audit(page, vp); } catch (e) { errors.push('audit: ' + e.message); }
    // Long-task probe: how busy is the main thread while idle (animations, observers, timers)?
    const idleBusy = await Promise.race([new Promise(r=>setTimeout(()=>r({timeout:true}),8000)), page.evaluate(() => new Promise(res => {
      let busy = 0; try { new PerformanceObserver(l => { for (const e of l.getEntries()) busy += e.duration; }).observe({ type: 'longtask', buffered: false }); } catch {}
      let frames = 0; const start = performance.now();
      const f = () => { frames++; if (performance.now() - start < 2000) requestAnimationFrame(f); else res({ longTaskMs: Math.round(busy), fps: Math.round(frames / 2) }); };
      requestAnimationFrame(f);
    }))]).catch(() => ({}));
    report.push({ vp: vp.id, route: route.path, finalUrl, status, loadMs, idleBusy, errors: [...new Set(errors)].slice(0, 15), ...data, screenshot: `${name}.png` });
    await ctx.close();
    process.stdout.write(`${vp.id} ${route.path} ${loadMs}ms ${errors.length}err\n`);
  }
}
await browser.close();
writeFileSync(`${OUT}/report${process.env.ONLY?'-partial':''}.json`, JSON.stringify(report, null, 1));
console.log('\nDone', report.length);
