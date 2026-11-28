// AutoTax R138 perf probe: DCL/FCP + Chrome script/style/layout time under CPU throttling.
// Usage: node tools/qa/perf-probe.mjs http://127.0.0.1:8787   (CHROME=/path optional)
import { chromium } from 'playwright';
const BASE=process.argv[2]||'http://127.0.0.1:8787';
const STUB=`(()=>{const user={id:'00000000-0000-4000-8000-000000000001',email:'qa@example.test',user_metadata:{}};const session={access_token:'qa',expires_at:Math.floor(Date.now()/1000)+3600,user};const r={data:null,error:null};const chain=()=>{const p=new Proxy(function(){},{get(t,k){if(k==='then')return(a,b)=>Promise.resolve(r).then(a,b);return()=>p},apply(){return p}});return p};window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange(cb){setTimeout(()=>cb('INITIAL_SESSION',session));return{data:{subscription:{unsubscribe(){}}}}}},from:()=>chain(),rpc:()=>chain(),channel:()=>({on(){return this},subscribe(){return this}}),functions:{invoke:async()=>r}})}})();`;
const b=await chromium.launch({executablePath:process.env.CHROME||undefined,args:['--no-sandbox']});
for (const [path,cpu] of [['/',1],['/',4],['/lite/',4],['/gioi-thieu/',4]]) {
  const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3,serviceWorkers:'block'});
  const page=await ctx.newPage();
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>/supabase/.test(r.request().url())?r.fulfill({status:200,contentType:'application/javascript',body:STUB}):r.abort());
  if(path==='/'||path==='/lite/')await ctx.addInitScript(()=>{localStorage.setItem('sb-lggtdlxztweyyzdcjkbg-auth-token','{}')});
  const cdp=await ctx.newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpu});await cdp.send('Performance.enable');
  await page.goto(BASE+path,{waitUntil:'load'});await page.waitForTimeout(1500);
  const m=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));
  const nav=await page.evaluate(()=>{const n=performance.getEntriesByType('navigation')[0];return{dcl:Math.round(n.domContentLoadedEventEnd),load:Math.round(n.loadEventEnd),fcp:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime||-1)}});
  console.log(path,'cpu x'+cpu,JSON.stringify({...nav,scriptMs:Math.round(m.ScriptDuration*1000),styleRecalcMs:Math.round(m.RecalcStyleDuration*1000),layoutMs:Math.round(m.LayoutDuration*1000),taskMs:Math.round(m.TaskDuration*1000),jsHeapMB:+(m.JSHeapUsedSize/1048576).toFixed(1),nodes:m.Nodes}));
  await ctx.close();
}
await b.close();
