import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source=readFileSync(new URL('../../docs/web/pdf-source.js',import.meta.url),'utf8');
const exporter=readFileSync(new URL('../../docs/web/web-pdf.js',import.meta.url),'utf8');
const naming=readFileSync(new URL('../../docs/web/pdf-name-v121.js',import.meta.url),'utf8');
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
  AutoTaxIssuerStandalone:{
   fetchOriginal:async()=>{calls.push('public-issuer');return overrides.publicIssuer}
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
 const context=Object.assign(window,{window,Uint8Array,URL,AbortController,setTimeout,clearTimeout,crypto:webcrypto,
  fetch:async()=>{calls.push('direct');return new Response(issuer)}});
 runInNewContext(naming,context);
 runInNewContext(source,context);
 runInNewContext(exporter,context);
 return {...window,calls,saved};
};

test('explicit Add-on opt-in can reuse verified issuer bytes without Tax detail',async()=>{
 const f=fixture({captured:issuer,detailError:true});
 const out=await f.AutoTaxPdfSource.resolve(row,f.WebInvoiceApp,{useAddon:true});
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
 assert.deepEqual(f.calls,['direct']);
});

test('captured issuer bytes take precedence over a slower direct URL',async()=>{
 const captured=pdf('captured publisher PDF');
 const f=fixture({captured,detailError:true});
 f.HDDT.originalLookup=()=>({link:'https://trusted.example/invoice.pdf'});
 const out=await f.AutoTaxPdfSource.resolve(row,f.WebInvoiceApp,{useAddon:true});
 assert.equal(out.origin,'issuer');
 assert.equal(out.bytes,captured);
 assert.deepEqual(f.calls,['cache']);
});

test('Web uses enriched invoice data for the issuer PDF and shares pending lookups',async()=>{
 const f=fixture({publicIssuer:issuer,detail:{head:{lookup:{providerId:'misa',code:'official-code'}},taxPdf:tax}});
 const first=f.AutoTaxPdfSource.resolve(row,f.WebInvoiceApp);
 assert.equal(f.AutoTaxPdfSource.resolve(row,f.WebInvoiceApp),first);
 const out=await first;
 assert.equal(out.bytes,issuer);
 assert.deepEqual(f.calls,['detail','public-issuer']);
});

test('Web exports original issuer bytes and records their provenance and hash',async()=>{
 const f=fixture({publicIssuer:issuer,detail:{head:{lookup:{providerId:'misa',code:'official-code'}},taxPdf:tax}});
 const out=await f.WebPdfExport.create([row]);
 assert.equal(out.attachments,0);
 assert.equal(out.originals,1,out.errors.join('\n'));
 assert.equal(out.rendered,0);
 assert.equal(f.saved[0][0],'PDF/C26TST_00000041_0101234567_PDF_Goc.pdf');
 assert.equal(f.saved[0][1],issuer,'source PDF bytes must not be re-encoded');
 const audit=f.saved.find(item=>item[0]==='NGUON_PDF_MA_TRA_CUU.txt');
 assert.ok(audit,'every batch gets an exact-byte source report');
 assert.match(audit[1],/Nguon: PDF nha phat hanh/);
 assert.match(audit[1],new RegExp('Dung luong byte: '+issuer.byteLength));
 assert.match(audit[1],/Thoi gian truy xuat PDF \(ms\): \d+/);
 assert.ok(audit[1].includes('SHA-256 byte nguon: '+createHash('sha256').update(issuer).digest('hex')));
});

test('Web skips Tax attachment bytes and labels the existing AutoTax render',async()=>{
 const f=fixture({detail:{head:{},xml:new Uint8Array(1),files:{'invoice.pdf':tax},taxPdf:tax}});
 const out=await f.WebPdfExport.create([row]);
 assert.equal(out.originals,0);
 assert.equal(out.attachments,0);
 assert.equal(out.rendered,1,out.errors.join('\n'));
 assert.equal(f.saved[0][1],rendered);
 assert.equal(f.saved[0][0],'PDF/C26TST_00000041_0101234567_PDF_Dung_Lai.pdf');
 assert.match(f.saved[1][1],/PDF dung AutoTax \(KHONG PHAI GOC\)/);
 assert.ok(!f.calls.includes('legacy'));
});

test('ordinary Web export never waits for the installed Add-on',async()=>{
 const f=fixture({captured:issuer});
 const out=await f.WebPdfExport.create([row],'pdf');
 assert.equal(out.rendered,1,out.errors.join('\n'));
 assert.equal(f.saved[0][1],rendered);
 assert.deepEqual(f.calls,['detail','renderer']);
});
