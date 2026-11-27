// CLOUD-WEB-BEFORE-R138 local E2E smoke (offline Supabase double, no real data).
// Checks: period change shows saved invoices from IndexedDB, 0 Tax-portal requests,
// stale responses are dropped on fast period switching, live-search origin is kept,
// MST list shows real Cloud entitlement states.
// Usage: node cloudflare/pages/build.mjs --mode=staging
//        python3 tools/qa/serve.py .cloudflare-pages-dist 8787 &
//        node tools/qa/cloud-saved-period-e2e.mjs http://127.0.0.1:8787 [/|/lite/]
import {chromium} from 'playwright';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const PATH = process.argv[3] || '/';
const USER = '00000000-0000-4000-8000-0000000000aa';
const MST = '0312345678', MST2 = '0319999999';
const STUB = `(()=>{
const user={id:'${USER}',email:'qa@example.test',email_confirmed_at:'2026-01-01T00:00:00Z',app_metadata:{},user_metadata:{full_name:'QA'}};
const session={access_token:'qa',refresh_token:'qa',expires_at:Math.floor(Date.now()/1000)+3600,user};
window.__qaRpc=[];
const answers={
 autotax_tracuu_access_v1:{free_only:false,free_active:false},
 addon_list_my_mst_assignments:[{mst:'${MST}',mst_allowed:true,display_name:'QA Một'},{mst:'${MST2}',mst_allowed:true,display_name:'QA Hai'}],
 autotax_my_entitlements_v118:{packages:{mst:{active_quantity:5}},mode:'mst'},
 autotax_cloud_status_v1:[{mst:'${MST}',state:'active',expiresAt:Date.UTC(2026,11,26,12)},{mst:'${MST2}',state:'revoked',expiresAt:Date.UTC(2026,11,1)}],
};
const done=v=>Promise.resolve({data:v,error:null,count:0});
const chain=v=>{const p=new Proxy(function(){},{get(t,k){if(k==='then')return(a,b)=>done(v).then(a,b);if(k==='catch'||k==='finally')return f=>done(v)[k](f);return()=>p},apply(){return p}});return p};
const client={auth:{getSession:async()=>({data:{session},error:null}),getUser:async()=>({data:{user},error:null}),
 onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',session));return{data:{subscription:{unsubscribe(){}}}}},
 signOut:async()=>({error:null}),refreshSession:async()=>({data:{session},error:null})},
 rpc:(name,args)=>{window.__qaRpc.push(name);return chain(name in answers?answers[name]:null)},
 from:()=>chain(null),channel:()=>({on(){return this},subscribe(){return this},unsubscribe(){}}),removeChannel(){},
 functions:{invoke:async()=>({data:null,error:null})}};
window.supabase={createClient:()=>client};})();`;

const browser = await chromium.launch({executablePath: process.env.CHROME || undefined, args: ['--no-sandbox']});
const ctx = await browser.newContext({viewport: {width: 1280, height: 800}, serviceWorkers: 'block', locale: 'vi-VN'});
const page = await ctx.newPage();
const external = [], errors = [];
page.on('pageerror', e => errors.push(String(e.message).slice(0, 160)));
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
  const url = route.request().url();
  if (/supabase/.test(url) && route.request().resourceType() === 'script')
    return route.fulfill({status: 200, contentType: 'application/javascript', body: STUB});
  external.push(url.slice(0, 120));
  return route.abort();
});
await ctx.addInitScript(id => { try { localStorage.setItem('sb-lggtdlxztweyyzdcjkbg-auth-token', '{}'); } catch {} }, USER);
await page.goto(BASE + PATH, {waitUntil: 'load'});
await page.waitForTimeout(2500);

const seed = await page.evaluate(async ({USER, MST, MST2}) => {
  const C = window.AutoTaxInvoiceCache, me = {userId: USER, mst: MST};
  const row = (shdon, tdlap, kind = 'purchase') => ({kind, form: 'hddt', khmshdon: '1', khhdon: 'C26TAA', shdon,
    nbmst: kind === 'purchase' ? '0109999999' : MST, nmmst: kind === 'purchase' ? MST : '0109999999', tdlap, nbten: 'NB QA', tgtttbso: 1000, tthai: 1});
  const q = (from, to, kinds) => ({from, to, kinds, forms: ['hddt', 'mtt'], filters: {}, mode: 'mst', engine: 'local-v029'});
  const nov = [row('11', '2026-11-03T00:00:00'), row('12', '2026-11-20T00:00:00'), row('13', '2026-11-21T00:00:00', 'sold')];
  await C.putSearch(me, q('2026-11-01', '2026-11-30', ['purchase', 'sold']), nov,
    {skipped: [], searchedAt: new Date().toISOString(), taxList: {version: 1, verifiedAt: Date.now() - 60000, rowCount: 3}});
  await C.putSearch(me, q('2026-10-01', '2026-10-31', ['purchase']), [row('21', '2026-10-05T00:00:00')], {skipped: [], searchedAt: new Date().toISOString()});
  await C.put(me, row('31', ''), {source: 'xml', xml: new TextEncoder().encode('<HDon/>'), head: {shdon: '31', nlap: '2026-11-15', nbten: 'NB Cloud', tgtttbso: 500}, lines: [], fees: [], diagnostics: {xml: 'cloud_restored'}});
  await C.putSearch({userId: USER, mst: MST2}, q('2026-11-01', '2026-11-30', ['purchase']), [row('41', '2026-11-09T00:00:00')], {skipped: []});
  return true;
}, {USER, MST, MST2});

async function setPeriod(from, to) {
  await page.evaluate(([a, b]) => {
    const vn = iso => iso.split('-').reverse().join('/');
    document.getElementById('fromDate').value = vn(a); document.getElementById('toDate').value = vn(b);
    for (const id of ['fromDate', 'toDate']) document.getElementById(id).dispatchEvent(new Event('change', {bubbles: true}));
  }, [from, to]);
}
const shownRows = () => page.evaluate(() => (window.WebResults?.allRows?.() || []).map(r => r.shdon).sort());
const notice = () => page.evaluate(() => (document.getElementById('localCacheRecoveryLine')?.hidden === false ?
  document.getElementById('localCacheRecoveryLine').textContent : document.getElementById('notice')?.textContent || '').trim());
const result = {};
// Select MST 1 and both kinds.
await page.evaluate(MST => {
  const sel = document.getElementById('mst');
  if (sel && ![...sel.options || []].some(o => o.value === MST) && sel.tagName === 'SELECT') sel.add(new Option(MST, MST));
  sel.value = MST; sel.dispatchEvent(new Event('change', {bubbles: true}));
  for (const el of document.querySelectorAll('input[name="kind"]')) el.checked = true;
}, MST);
await page.waitForTimeout(800);
const t0 = Date.now();
await setPeriod('2026-11-01', '2026-11-30');
await page.waitForFunction(() => (window.WebResults?.allRows?.() || []).length > 0, null, {timeout: 5000}).catch(() => {});
result.november = {rows: await shownRows(), firstRowMs: Date.now() - t0, timing: await page.evaluate(() => window.AutoTaxSavedPeriodTiming), notice: await notice()};
// Fast switching: Oct then Nov then Oct immediately — final must be October only.
await setPeriod('2026-10-01', '2026-10-31'); await setPeriod('2026-11-01', '2026-11-30'); await setPeriod('2026-10-01', '2026-10-31');
await page.waitForTimeout(900);
result.fastSwitch = {rows: await shownRows(), notice: await notice()};
await setPeriod('2025-01-01', '2025-01-31');
await page.waitForTimeout(700);
result.empty = {rows: await shownRows(), notice: await notice()};
// MST switch keeps the chosen period and shows that MST's saved rows only.
await setPeriod('2026-11-01', '2026-11-30'); await page.waitForTimeout(600);
await page.evaluate(MST2 => { const sel = document.getElementById('mst');
  if (sel.tagName === 'SELECT' && ![...sel.options].some(o => o.value === MST2)) sel.add(new Option(MST2, MST2));
  sel.value = MST2; sel.dispatchEvent(new Event('change', {bubbles: true})); }, MST2);
await page.waitForTimeout(900);
result.mstSwitch = {rows: await shownRows(), period: await page.evaluate(() => [document.getElementById('fromDate').value, document.getElementById('toDate').value])};
// "Chọn" in the period dialog opens saved invoices at once (no live search); main button says "Tra cứu".
await page.evaluate(MST => { const sel=document.getElementById('mst'); sel.value=MST; sel.dispatchEvent(new Event('change',{bubbles:true})); }, MST);
await page.waitForTimeout(700);
await page.evaluate(() => document.getElementById('atQueryRange')?.click());
await page.waitForTimeout(300);
await page.evaluate(() => { document.getElementById('atRangeFrom').value='2026-10-01'; document.getElementById('atRangeTo').value='2026-10-31'; });
result.labels = await page.evaluate(() => ({choose: document.getElementById('atRangeApply')?.textContent, search: document.getElementById('searchBtn')?.textContent,
  sourceChooser: !!document.getElementById('cloudXmlSource')}));
const t1 = Date.now();
await page.evaluate(() => document.getElementById('atRangeApply').click());
await page.waitForFunction(() => (window.WebResults?.allRows?.() || []).map(r => r.shdon).join() === '21', null, {timeout: 4000}).catch(() => {});
result.choose = {rows: await shownRows(), ms: Date.now() - t1, dialogOpen: await page.evaluate(() => document.getElementById('atRangeDialog').open),
  liveSearchStarted: await page.evaluate(() => !document.getElementById('progress')?.hidden)};
// MST list labels.
await page.evaluate(() => document.getElementById('atManageMst')?.click());
await page.waitForTimeout(1200);
result.cloudLabels = await page.evaluate(() => [...document.querySelectorAll('#atMstRows .at-mst-cloud')].map(e => e.textContent));
result.rpc = await page.evaluate(() => window.__qaRpc.filter(n => /cloud/.test(n)));
result.taxPortalRequests = external.filter(u => /gdt\.gov\.vn|hoadondientu/.test(u)).length;
result.pageErrors = [...new Set(errors)];
console.log(JSON.stringify(result, null, 1));
await browser.close();
const ok = result.november.rows.join() === '11,12,13,31' && result.fastSwitch.rows.join() === '21' &&
  result.empty.rows.length === 0 && result.choose.rows.join() === '21' && !result.choose.dialogOpen && !result.choose.liveSearchStarted && result.labels.choose === 'Chọn' && result.labels.search === 'Tra cứu' && !result.labels.sourceChooser && result.mstSwitch.rows.join() === '41' && result.mstSwitch.period.join() === '01/11/2026,30/11/2026' && result.taxPortalRequests === 0 &&
  result.cloudLabels.some(t => t.startsWith('Có quyền Cloud')) && result.cloudLabels.some(t => /thu hồi/.test(t));
console.log(ok ? 'E2E PASS' : 'E2E FAIL');
process.exit(ok ? 0 : 1);
