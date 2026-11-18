import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source=readFileSync(new URL('../../docs/web/pdf-source.js',import.meta.url),'utf8');
const exporter=readFileSync(new URL('../../docs/web/web-pdf.js',import.meta.url),'utf8');
const pdf=text=>new TextEncoder().encode('%PDF-1.4\n'+text);
const issuer=pdf('issuer'),tax=pdf('tax'),rendered=pdf('rendered');
const row={key:'1',kind:'purchase',form:'hddt',nbmst:'0101234567',khhdon:'C26TST',shdon:41};
const fixture=(overrides={})=>{
 const calls=[],saved=[];
 const window={
  HDDT:{
   originalLookup:(_row,head)=>head.lookup||{},
   sourcePdfFromInvoiceFiles:()=>{calls.push('legacy');return tax}
  },
  IssuerPortals:{describe:()=>true},
  AutoTaxIssuerBridge:{
   matches:()=>true,
   retrieve:async()=>{calls.push('cache');return overrides.captured},
   fetchProvider:async(_row,_app,lookup)=>{calls.push('provider');return lookup.code?overrides.provider:null}
  },
  Pdf:{buildInvoicePdf:async()=>{calls.push('renderer');return rendered}},
  WebInvoiceApp:{
   getAccount:()=>({id:'account'}),getMst:()=>row.nbmst,progress:()=>{},
   saveFile:async(...file)=>{saved.push(file)},
   fetchDetail:async()=>{
    calls.push('detail');
    if(overrides.detailError)throw Error('GDT offline');
    return overrides.detail||{head:{lookup:{code:'official-code'}},taxPdf:tax};
   }
  }
 };
 const context={window,Uint8Array,URL,AbortController,setTimeout,clearTimeout,
  fetch:async()=>{calls.push('direct');return new Response(issuer)}};
 runInNewContext(source,context);
 runInNewContext(exporter,context);
 return {...window,calls,saved};
};

test('captured issuer bytes work without requesting tax detail',async()=>{
 const f=fixture({captured:issuer,detailError:true});
 const out=await f.AutoTaxPdfSource.resolve(row,f.WebInvoiceApp);
 assert.equal(out.origin,'issuer');
 assert.equal(out.bytes,issuer);
 assert.deepEqual(f.calls,['cache']);
});

test('a valid direct issuer URL works before loading tax detail',async()=>{
 const f=fixture({detailError:true});
 f.HDDT.originalLookup=()=>({link:'https://trusted.example/invoice.pdf'});
 const out=await f.AutoTaxPdfSource.resolve(row,f.WebInvoiceApp);
 assert.equal(out.origin,'issuer');
 assert.deepEqual(out.bytes,issuer);
 assert.deepEqual(f.calls,['cache','direct']);
});

test('captured issuer bytes take precedence over a slower direct URL',async()=>{
 const captured=pdf('captured publisher PDF');
 const f=fixture({captured,detailError:true});
 f.HDDT.originalLookup=()=>({link:'https://trusted.example/invoice.pdf'});
 const out=await f.AutoTaxPdfSource.resolve(row,f.WebInvoiceApp);
 assert.equal(out.origin,'issuer');
 assert.equal(out.bytes,captured);
 assert.deepEqual(f.calls,['cache']);
});

test('enriched issuer data wins over tax bytes, without duplicated lookups',async()=>{
 const f=fixture({provider:issuer});
 const first=f.AutoTaxPdfSource.resolve(row,f.WebInvoiceApp);
 assert.equal(f.AutoTaxPdfSource.resolve(row,f.WebInvoiceApp),first);
 const out=await first;
 assert.equal(out.bytes,issuer);
 assert.deepEqual(f.calls,['cache','detail','provider']);
});

test('tax source wins over rendering and reports that origin',async()=>{
 const f=fixture();
 const out=await f.WebPdfExport.create([row]);
 assert.equal(out.attachments,1);
 assert.equal(out.rendered,0);
 assert.equal(f.saved[0][1],tax);
 assert.match(f.saved[0][0],/^PDF_NGUON_TU_CONG_THUE\//);
 assert.equal(f.saved[0][1],tax,'source PDF bytes must not be re-encoded');
 const audit=f.saved.find(item=>item[0]==='NGUON_PDF_MA_TRA_CUU.txt');
 assert.ok(audit,'every batch gets an exact-byte source report');
 assert.match(audit[1],/Nguon: PDF nguon CQT/);
 assert.match(audit[1],new RegExp('Dung luong byte: '+tax.byteLength));
 assert.match(audit[1],/Thoi gian truy xuat PDF \(ms\): \d+/);
 assert.match(audit[1],/SHA-256 byte nguon:/);
});

test('explicitly rejected tax bytes stay rejected and fallback is labeled',async()=>{
 const f=fixture({detail:{head:{},xml:new Uint8Array(1),files:{'invoice.pdf':tax},taxPdf:null}});
 const out=await f.WebPdfExport.create([row]);
 assert.equal(out.originals,0);
 assert.equal(out.attachments,0);
 assert.equal(out.rendered,1);
 assert.equal(f.saved[0][1],rendered);
 assert.match(f.saved[0][0],/KHONG_PHAI_GOC.*BAN_DUNG_AUTOTAX\.pdf$/i);
 assert.ok(!f.calls.includes('legacy'));
});

test('separate rendered export still goes straight to the existing renderer',async()=>{
 const f=fixture({captured:issuer});
 const out=await f.WebPdfExport.create([row],'tax');
 assert.equal(out.rendered,1);
 assert.equal(f.saved[0][1],rendered);
 assert.doesNotMatch(f.saved[0][0],/_BAN_DUNG_AUTOTAX\.pdf$/);
 assert.deepEqual(f.calls,['detail','renderer']);
});
