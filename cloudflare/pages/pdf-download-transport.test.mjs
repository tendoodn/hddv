import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../../docs/web/web-pdf.js',import.meta.url),'utf8');
function harness(failures){
 let attempts=0,renderCalls=0;
 const saved=[];
 const pdf=new Uint8Array([37,80,68,70,45,49,46,55,10,37,37,69,79,70]);
 const row={kind:'purchase',nbmst:'1234567890',nmmst:'1234567890',khhdon:'AA/26E',shdon:'25',tdlap:'2026-11-13'};
 const detail={head:{seller:{time:'2026-11-13'},nlap:'2026-11-13'}};
 const web={getAccount:()=>({id:'a'}),progress(){},
  async fetchDetail(){attempts++;if(attempts<=failures)throw Error('CQT detail temporarily unavailable');return detail},
  async saveFile(name,bytes){saved.push({name,bytes})}};
 const win={WebInvoiceApp:web,Pdf:{async buildInvoicePdf(r,d){renderCalls++;assert.equal(r,row);assert.equal(d,detail);return pdf}},
  Report:{dateVN:()=> '13/11/2026'},HDDT:{originalLookup:()=>({})}};
 const sandbox={window:win,Uint8Array,ArrayBuffer,Map,URL,AbortController,
  setTimeout:(fn)=>{queueMicrotask(fn);return 1},clearTimeout(){},fetch(){}};
 vm.runInNewContext(source,sandbox,{filename:'web-pdf.js'});
 return {win,rows:[row],pdf,saved,attempts:()=>attempts,renderCalls:()=>renderCalls};
}
test('PDF dung: one transient source-detail failure is retried, output PDF bytes untouched',async()=>{
 const h=harness(1),result=await h.win.WebPdfExport.create(h.rows,'tax');
 assert.equal(result.count,1);
 assert.equal(h.attempts(),2);
 assert.equal(h.renderCalls(),1);
 assert.deepEqual([...h.saved[0].bytes],[...h.pdf]);
 assert.match(h.saved[0].name,/^PDF_Dung_Lai_Tu_CQT_Khong_Phai_Goc\//);
});
test('PDF dung: persistent detail failure reports the real reason, not a masked generic error',async()=>{
 const h=harness(3);
 await assert.rejects(()=>h.win.WebPdfExport.create(h.rows,'tax'),/CQT detail temporarily unavailable/);
 assert.equal(h.renderCalls(),0);
 assert.equal(h.saved.length,0);
});
