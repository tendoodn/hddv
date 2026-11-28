// Perf: progressive saved-period rendering with N XML-only invoices (MODE=progressive|whole).
// Build: AUTOTAX_CLOUD_XML_STAGING_PUBLISHABLE_KEY=sb_publishable_QAlocalonly node cloudflare/pages/build.mjs --mode=staging --cloud-xml-staging
import {chromium} from 'playwright';
const BASE='http://127.0.0.1:8787', USER='00000000-0000-4000-8000-0000000000aa', MST='0312345678';
const SHA='a'.repeat(64);
const STUB=`(()=>{const user={id:'${USER}',email:'qa@example.test',email_confirmed_at:'2026-01-01T00:00:00Z',app_metadata:{},user_metadata:{}};
const session={access_token:'qa',expires_at:Math.floor(Date.now()/1000)+3600,user};
const answers={autotax_tracuu_access_v1:{free_only:false,free_active:false},addon_list_my_mst_assignments:[{mst:'${MST}',mst_allowed:true,display_name:'QA'}],
autotax_my_entitlements_v118:{packages:{mst:{active_quantity:5}}},autotax_cloud_status_v1:[{mst:'${MST}',state:'active',expiresAt:Date.UTC(2026,11,26)}]};
const done=v=>Promise.resolve({data:v,error:null});const chain=v=>{const p=new Proxy(function(){},{get(t,k){if(k==='then')return(a,b)=>done(v).then(a,b);if(k==='catch'||k==='finally')return f=>done(v)[k](f);return()=>p},apply(){return p}});return p};
const client={auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',session));return{data:{subscription:{unsubscribe(){}}}}},refreshSession:async()=>({data:{session}})},
rpc:n=>chain(answers[n]??null),from:()=>chain(null),channel:()=>({on(){return this},subscribe(){return this}}),removeChannel(){},functions:{invoke:async()=>({data:null})}};
window.supabase={createClient:()=>client};})();`;
const id=s=>JSON.stringify(['purchase','hddt','1','C26TAA',s,'0109999999',MST]);
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const ctx=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});const page=await ctx.newPage();
const tax=[];
await page.route(/\/api\/cloud-xml/,r=>{const u=new URL(r.request().url());const v=u.searchParams.get('view');
 if(v==='catalog')return r.fulfill({json:{coverage:'unknown',more:false,next:null,items:[
  {identity:id('11'),sha256:SHA,seq:1,revision:1,issueDay:'2026-11-03'},{identity:id('51'),sha256:SHA,seq:2,revision:1,issueDay:'2026-11-25'},{identity:id('52'),sha256:SHA,seq:3,revision:1,issueDay:'2026-11-28'}]}});
 if(v==='manifest')return r.fulfill({json:{source:SHA,more:false,items:[],next:Number(u.searchParams.get('after')||0)}});
 return r.fulfill({status:404,json:{error:'not_found'}});});
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{const u=r.request().url();if(/supabase/.test(u)&&r.request().resourceType()==='script')return r.fulfill({status:200,contentType:'application/javascript',body:STUB});if(/gdt\.gov\.vn/.test(u))tax.push(u);return r.abort();});
await ctx.addInitScript(()=>localStorage.setItem('sb-vzunqerkttcctnxzmfot-auth-token','{}'));
await page.goto(BASE+'/',{waitUntil:'load'});await page.waitForTimeout(2500);

const N=Number(process.env.N||2000);
await page.evaluate(async({USER,MST,N})=>{const C=window.AutoTaxInvoiceCache,me={userId:USER,mst:MST};
 for(let i=1;i<=N;i++){const d=String(1+(i%28)).padStart(2,'0');
  await C.put(me,{kind:'purchase',form:'hddt',khmshdon:'1',khhdon:'C26TAA',shdon:String(1000+i),nbmst:'0109999999',nmmst:MST,tdlap:'2026-11-'+d},
   {source:'xml',xml:new TextEncoder().encode('<HDon>'+'x'.repeat(3000)+'</HDon>'),head:{shdon:String(1000+i),nlap:'2026-11-'+d,nbten:'NB '+i,seller:{time:'2026-11-'+d+'T09:00:00'}},lines:[],fees:[],diagnostics:{xml:'downloaded'}});}
},{USER,MST,N});
if(process.env.MODE==='whole')await page.evaluate(()=>{const C=window.AutoTaxInvoiceCache,orig=C.listSavedPeriod;
 Object.defineProperty(window,'AutoTaxInvoiceCache',{value:{...C,listSavedPeriod:(s,o)=>orig(s,{...o,onPartial:null})}});});
await page.evaluate(()=>{window.__t0=performance.now();window.__first=0;window.__long=0;
 new PerformanceObserver(l=>{for(const e of l.getEntries())window.__long=Math.max(window.__long,e.duration)}).observe({type:'longtask',buffered:false});
 new MutationObserver(()=>{if(!window.__first&&document.querySelector('tr[data-key]'))window.__first=performance.now()}).observe(document.body,{childList:true,subtree:true});});
await page.evaluate(MST=>{const s=document.getElementById('mst');if(s.tagName==='SELECT'&&![...s.options].some(o=>o.value===MST))s.add(new Option(MST,MST));s.value=MST;s.dispatchEvent(new Event('change',{bubbles:true}))},MST);
await page.evaluate(()=>{const vn=i=>i.split('-').reverse().join('/');fromDate.value=vn('2026-11-01');toDate.value=vn('2026-11-30');for(const x of [fromDate,toDate])x.dispatchEvent(new Event('change',{bubbles:true}))});
await page.waitForFunction(()=>/Hóa đơn đã lưu: \d+ hóa đơn/.test(document.getElementById('localCacheRecoveryLine')?.textContent||''),null,{timeout:60000});
console.log(JSON.stringify(await page.evaluate(()=>({mode:'',firstRowMs:Math.round(window.__first-window.__t0),doneMs:Math.round(performance.now()-window.__t0),longestTaskMs:Math.round(window.__long),rows:(window.WebResults?.allRows?.()||[]).length}))));
await b.close();
