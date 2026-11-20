import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../docs/web/pdf-source.js',import.meta.url),'utf8');
const issuer=readFileSync(new URL('../docs/web/issuer-pdf.js',import.meta.url),'utf8');
const row={kind:'purchase',form:'hddt',nbmst:'0314722983',nmmst:'038176028844',
 khhdon:'C26TTG',shdon:'00001428'};
const detail={head:{nbmst:row.nbmst,khhdon:row.khhdon,shdon:row.shdon}};

test('Web/Lite PDF Gốc click opens native source popup without calling Chrome',()=>{
 const start=issuer.indexOf('function open(row){');
 const end=issuer.indexOf('\nfunction pdfFilename(',start);
 assert.ok(start>=0&&end>start);
 const action=issuer.slice(start,end);
 assert.match(action,/return openWebSource\(enriched,lookup,detail\)/);
 assert.doesNotMatch(action,/openPanel|chrome\.runtime|WebPdfPreview/);
});

test('Web PDF.zip uses reconstructed PDF without requesting Add-on when no issuer original',async()=>{
 let calls=0;
 const window={
  AutoTaxIssuerBridge:{
   matches(){calls++;return true},
   retrieve(){calls++;return new Uint8Array([37,80,68,70,45,77])},
   hasAddon(){calls++;return true}
  },
  HDDT:{originalLookup(){return {}}},
  Pdf:{async buildInvoicePdf(){return Uint8Array.from([37,80,68,70,45,49,48,49])}}
 };
 const scope={window,performance:{now:()=>1},Uint8Array};
 vm.runInNewContext(source,scope);
 const app={getAccount:()=>({id:'account-test'}),getMst:()=>row.nmmst,
  peekDetail:()=>detail,fetchDetail:async()=>detail};
 const file=await window.AutoTaxPdfSource.resolve(row,app);
 assert.equal(calls,0);
 assert.equal(file.origin,'rendered');
 assert.equal(file.sourceMethod,'autotax-existing-renderer');
 assert.equal(file.bytes[0],37);
});

test('Web/Lite production caches load standalone scripts',()=>{
 for(const html of ['../docs/index.html','../docs/lite/index.html']){
  const page=readFileSync(new URL(html,import.meta.url),'utf8');
  assert.ok(page.includes('pdf-source.js?v=20261120-web-standalone'));
  assert.ok(page.includes('issuer-pdf.js?v=20261120-web-standalone'));
 }
 assert.match(source,/useAddon=false/);
 assert.doesNotMatch(source,/return result\('tax',/);
});
