import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';

const src=readFileSync(new URL('../docs/web/hddt-api.js',import.meta.url),'utf8');
const respond=(status,obj)=>({
 status,ok:status>=200&&status<300,
 headers:{get:()=> 'application/json'},
 json:async()=>obj,text:async()=>JSON.stringify(obj)
});
test('an isolated failed sold or MTT segment cannot skip other direction',async()=>{
 const requests=[],warnings=[];
 const window={WebTaxState:{token:'test.token'},WebTaxTransport:async url=>{
  if(url.endsWith('/api/captcha'))return respond(200,{key:'fixture-key',content:'<svg></svg>'});
  const form=url.includes('sco-query')?'mtt':'hddt';
  if(form==='mtt')assert.ok(url.includes('ckey=fixture-key')&&url.includes('cvalue=AB12'));
  const kind=url.includes('/sold?')?'sold':'purchase';
  requests.push(form+':'+kind);
  if(kind==='sold'&&form==='hddt')return respond(403,{message:'Nguồn bán ra HĐĐT bị từ chối thử nghiệm'});
  if(kind==='purchase'&&form==='mtt')return respond(403,{message:'Nguồn mua vào MTT bị từ chối thử nghiệm'});
  return respond(200,{total:1,state:null,datas:[{
   id:form+kind,nbmst:'0314722983',nmmst:'038176028844',
   khmshdon:'1',khhdon:'C26TTG',shdon:'00001428',
   tdlap:'2026-11-20T11:00:00'
  }]});
 }};
 const sandbox={window,document:{currentScript:null,scripts:[]},
  location:{href:'https://tracuuhoadon.top/'},URL,URLSearchParams,
  AbortController,DOMException,crypto:webcrypto,
  setTimeout:callback=>{callback();return 0},clearTimeout,setInterval:()=>1,clearInterval:()=>{},console,Date,Math,TextDecoder,TextEncoder,
  SvgCaptcha:{solve:()=>({text:'AB12',confidence:100})}};
 vm.runInNewContext(src,sandbox);
 const result=await window.HDDT.search({tuNgay:'20/11/2026',denNgay:'20/11/2026',
  kinds:['purchase','sold'],forms:['hddt','mtt'],
  onWarn:warning=>warnings.push(warning)});
 assert.deepEqual(requests,['hddt:purchase','hddt:sold','mtt:purchase','mtt:sold']);
 assert.equal(result.rows.length,2);
 assert.equal(result.skipped.length,2);
 assert.ok(result.rows.some(row=>row.kind==='purchase'&&row.form==='hddt'));
 assert.ok(result.rows.some(row=>row.kind==='sold'&&row.form==='mtt'));
 assert.ok(warnings.some(warning=>warning.includes('Bán ra')));
 assert.equal(window.HDDT.FORMS.mtt.timeout,90000);
});
test('MTT uses v0.2.9 30-day CAPTCHA-first flow',()=>{
 assert.match(src,/captcha: true, days: 30/);
 assert.ok(src.includes('const c = await solveCaptcha(opts.shouldStop)'));
 assert.ok(!src.includes('WITHOUT CAPTCHA'));
 assert.doesNotMatch(src,/down\.add\(form\)/);
 assert.match(src,/skipped\.push\(label\+'\: '\+why\)/);
});
