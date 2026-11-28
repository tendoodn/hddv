// R138 gói 4: PDF stack is lazy; initial JS bytes, preview + export still work.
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
const ctx=await b.newContext({viewport:{width:1280,height:800},serviceWorkers:'block'});const page=await ctx.newPage();const jsBytes={early:0,total:0,files:[]};let t0=Date.now();const errs=[];page.on('pageerror',e=>errs.push(e.message));
page.on('response',async r=>{if(!/\.js(\?|$)/.test(r.url())||!r.url().startsWith('http://127.0.0.1'))return;const n=Number((await r.headerValue('content-length'))||0)||(await r.body().catch(()=>Buffer.alloc(0))).length;jsBytes.total+=n;if(Date.now()-t0<2000){jsBytes.early+=n;}jsBytes.files.push([r.url().split('/').pop().split('?')[0],Date.now()-t0]);});
const tax=[];
await page.route(/\/api\/cloud-xml/,r=>{const u=new URL(r.request().url());const v=u.searchParams.get('view');
 if(v==='catalog')return r.fulfill({json:{coverage:'unknown',more:false,next:null,items:[
  {identity:id('11'),sha256:SHA,seq:1,revision:1,issueDay:'2026-11-03'},{identity:id('51'),sha256:SHA,seq:2,revision:1,issueDay:'2026-11-25'},{identity:id('52'),sha256:SHA,seq:3,revision:1,issueDay:'2026-11-28'}]}});
 if(v==='manifest')return r.fulfill({json:{source:SHA,more:false,items:[],next:Number(u.searchParams.get('after')||0)}});
 return r.fulfill({status:404,json:{error:'not_found'}});});
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{const u=r.request().url();if(/supabase/.test(u)&&r.request().resourceType()==='script')return r.fulfill({status:200,contentType:'application/javascript',body:STUB});if(/gdt\.gov\.vn/.test(u))tax.push(u);return r.abort();});
await ctx.addInitScript(()=>localStorage.setItem('sb-vzunqerkttcctnxzmfot-auth-token','{}'));if(process.env.NOIDLE)await ctx.addInitScript(()=>{window.requestIdleCallback=()=>0});
await page.goto(BASE+'/',{waitUntil:'load'});await page.waitForTimeout(2500);

const xml=`<?xml version="1.0" encoding="UTF-8"?><HDon><DLHDon><TTChung><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon><SHDon>12</SHDon><NLap>2026-11-10</NLap><DVTTe>VND</DVTTe></TTChung><NDHDon><NBan><Ten>NB Test</Ten><MST>0109999999</MST><DChi>HN</DChi></NBan><NMua><Ten>QA</Ten><MST>${MST}</MST><DChi>HCM</DChi></NMua><DSHHDVu><HHDVu><TChat>1</TChat><STT>1</STT><THHDVu>Hang A</THHDVu><DVTinh>cai</DVTinh><SLuong>1</SLuong><DGia>1000</DGia><ThTien>1000</ThTien><TSuat>8%</TSuat></HHDVu></DSHHDVu><TToan><TgTCThue>1000</TgTCThue><TgTThue>80</TgTThue><TgTTTBSo>1080</TgTTTBSo></TToan></NDHDon></DLHDon></HDon>`;
await page.evaluate(async({USER,MST,xml})=>{const C=window.AutoTaxInvoiceCache,me={userId:USER,mst:MST};
 const row={kind:'purchase',form:'hddt',khmshdon:'1',khhdon:'C26TAA',shdon:'12',nbmst:'0109999999',nmmst:MST,tdlap:'2026-11-10T00:00:00',nbten:'NB Test',tgtttbso:1080,tthai:1};
 await C.putSearch(me,{from:'2026-11-01',to:'2026-11-30',kinds:['purchase'],forms:['hddt','mtt'],filters:{},mode:'mst'},[row],{skipped:[]});
 await C.put(me,row,{source:'xml',xml:new TextEncoder().encode(xml),head:{khmshdon:'1',khhdon:'C26TAA',shdon:'12',nlap:'2026-11-10',nbten:'NB Test',nbmst:'0109999999',nmten:'QA',nmmst:MST,tgtcthue:1000,tgtthue:80,tgtttbso:1080,seller:{time:'2026-11-10T09:00:00'}},lines:[{stt:1,ten:'Hang A',dvt:'cai',sl:1,dgia:1000,thtien:1000,tsuat:'8%'}],fees:[],diagnostics:{xml:'downloaded'}});
},{USER,MST,xml});
await page.evaluate(MST=>{const s=document.getElementById('mst');if(s.tagName==='SELECT'&&![...s.options].some(o=>o.value===MST))s.add(new Option(MST,MST));s.value=MST;s.dispatchEvent(new Event('change',{bubbles:true}))},MST);
await page.waitForTimeout(600);
await page.evaluate(()=>{const vn=i=>i.split('-').reverse().join('/');fromDate.value=vn('2026-11-01');toDate.value=vn('2026-11-30');for(const x of [fromDate,toDate])x.dispatchEvent(new Event('change',{bubbles:true}))});
await page.waitForTimeout(1500);
const stackLoadedBeforeClick=await page.evaluate(()=>!!window.Pdf);
await page.evaluate(()=>[...document.querySelectorAll('tr[data-key] a,tr[data-key] button')].find(a=>a.textContent.trim()==='Xem')?.click());
await page.waitForTimeout(4000);
const preview=await page.evaluate(()=>{const d=[...document.querySelectorAll('dialog')].find(d=>d.open);return {open:d?.id||null,pdf:!!window.Pdf,notice:document.getElementById('notice')?.textContent?.slice(0,120)}});
const early=jsBytes.files.filter(f=>f[1]<2000).map(f=>f[0]);
console.log(JSON.stringify({initialJsKB:Math.round(jsBytes.early/1024),stackFilesEarly:early.filter(f=>/^(pdf|issuer-reference|issuer-standalone|issuer-pdf|pdf-source|pdf-preview|vinvoice|issuer-archive)/.test(f)),stackLoadedBeforeClick,preview,errs},null,1));
const exportCheck=await page.evaluate(async()=>{try{await window.AutoTaxHeavy.ensureExport('pdf');return {webPdfExport:typeof window.WebPdfExport?.create,one:typeof window.WebPdfExport?.one}}catch(e){return {error:e.message}}});console.log(JSON.stringify({exportCheck}));
await page.screenshot({path:'/tmp/pdf-lazy.png'});await b.close();
