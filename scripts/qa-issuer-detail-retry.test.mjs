import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source=readFileSync(new URL('../docs/web/pdf-source.js',import.meta.url),'utf8');
// Synthetic bytes and identities: no live issuer calls and no actual invoice.
const pdf=Uint8Array.from([37,80,68,70,45,49,46,55]);
const html=Uint8Array.from([60,104,116,109,108,62]);
for(const [name,reply,origin,expectedRenders] of [
 ['retry after seller MST is supplied by detail',pdf,'issuer',0],
 ['reject HTML as issuer PDF',html,'rendered',1],
 ['never use CQT bytes as fallback',null,'rendered',1],
]){
 test(name,async()=>{
  const row={kind:'bought',khhdon:'C26T',shdon:'00000123',providerInvoiceId:'FIXTURE_ONLY_12345678'};
  const detail={head:{nbmst:'0123456789'},taxPdf:Uint8Array.from(pdf)};
  const calls=[];let details=0,renders=0;
  const app={getAccount:()=>({id:'fixture'}),getMst:()=>'9876543210',peekDetail:()=>null,
   fetchDetail:async()=>{details++;return detail}};
  const window={HDDT:{originalLookup:()=>({providerId:'minhkhang'})},
   AutoTaxIssuerStandalone:{fetchOriginal:async(row,app,lookup)=>{
    calls.push({mst:row.nbmst,id:lookup.providerInvoiceId});
    return row.nbmst?reply:null;
   }},Pdf:{buildInvoicePdf:async()=>{renders++;return pdf}}};
  new Function('window',source)(window);
  const result=await window.AutoTaxPdfSource.resolve(row,app);
  assert.equal(calls.length,2);
  assert.equal(calls[1].mst,'0123456789');
  assert.equal(calls[1].id,row.providerInvoiceId);
  assert.equal(details,1);
  assert.equal(result.origin,origin);
  assert.equal(renders,expectedRenders);
  assert.equal(result.bytes,pdf);
  assert.notEqual(result.bytes,detail.taxPdf);
 });
}
