// Local E2E: "Chọn" quick Tax list scan adds new invoices (symbol + number + red reload tag).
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
await page.evaluate(async({USER,MST})=>{const C=window.AutoTaxInvoiceCache,me={userId:USER,mst:MST};
 const row=(s,t)=>({kind:'purchase',form:'hddt',khmshdon:'1',khhdon:'C26TAA',shdon:s,nbmst:'0109999999',nmmst:MST,tdlap:t,nbten:'NB',tgtttbso:1,tthai:1});
 await C.putSearch(me,{from:'2026-11-01',to:'2026-11-20',kinds:['purchase'],forms:['hddt','mtt'],filters:{},mode:'mst'},[row('11','2026-11-03T00:00:00')],{skipped:[]});
 await C.put(me,row('12',''),{source:'xml',xml:new TextEncoder().encode('<HDon/>'),head:{shdon:'12',nlap:'2026-11-10',nbten:'NB Cloud',seller:{time:'2026-11-11T09:00:00'}},lines:[],fees:[],diagnostics:{xml:'cloud_restored',cloudSha256:'b'.repeat(64)}});
},{USER,MST});
await page.evaluate(MST=>{
 HDDT.getSessionInfo=async()=>({ready:true,mst:MST});
 const live=s=>({kind:'purchase',form:'hddt',khmshdon:'1',khhdon:'C26TAA',shdon:s,nbmst:'0109999999',nmmst:MST,tdlap:'2026-11-2'+s.slice(-1)+'T00:00:00',nbten:'SECRET SELLER',tgtttbso:999,tthai:1});
 HDDT.search=async()=>{window.__taxScans=(window.__taxScans||0)+1;return {rows:[live('11'),live('61'),live('62')],skipped:[],listComplete:true}};
},MST);
await page.evaluate(MST=>{const s=document.getElementById('mst');if(s.tagName==='SELECT'&&![...s.options].some(o=>o.value===MST))s.add(new Option(MST,MST));s.value=MST;s.dispatchEvent(new Event('change',{bubbles:true}));for(const k of document.querySelectorAll('input[name="kind"]'))k.checked=k.value==='purchase';},MST);
await page.waitForTimeout(800);
await page.evaluate(()=>{const vn=i=>i.split('-').reverse().join('/');fromDate.value=vn('2026-11-01');toDate.value=vn('2026-11-30');for(const x of [fromDate,toDate])x.dispatchEvent(new Event('change',{bubbles:true}))});
await page.waitForTimeout(2500);
const out=await page.evaluate(()=>({rows:(window.WebResults?.allRows?.()||[]).map(r=>[r.shdon,!!r.cloudPlaceholder,r.signedDay||'']),
 cells:[...document.querySelectorAll('tr[data-key]')].map(tr=>[...tr.children].slice(2,8).map(td=>td.textContent.replace(/\s+/g,' ').trim().slice(0,70))),
 note:(document.getElementById('localCacheRecoveryLine')||{}).textContent,scans:window.__taxScans,status:(document.getElementById('cloudXmlRestoreStatus')||{}).textContent,timing:window.AutoTaxSavedPeriodTiming,
 red:[...document.querySelectorAll('tr[data-key]')].filter(tr=>/HĐ lỗi, tải lại/.test(tr.textContent)).length,seller:[...document.querySelectorAll('tr[data-key]')].filter(tr=>/SECRET SELLER/.test(tr.textContent)).length}));
console.log(JSON.stringify({...out,tax:tax.length},null,1));
await page.screenshot({path:'/tmp/tax-scan-rows.png'});await b.close();
