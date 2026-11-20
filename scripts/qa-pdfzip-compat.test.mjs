import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TextEncoder,TextDecoder} from 'node:util';
import vm from 'node:vm';
const exporter=readFileSync(new URL('../docs/web/export-zip.js',import.meta.url),'utf8');
const producer=readFileSync(new URL('../docs/web/web-pdf.js',import.meta.url),'utf8');
const bytes=n=>Uint8Array.from([37,80,68,70,45,n,10,11]);
const setup=()=>{
 const writes=[];
 const window={
  WebInvoiceApp:{getPeriod:()=>({from:'2026-11-01',to:'2026-11-19'}),getMst:()=>'038176028844',getRows:()=>[],progress:()=>{}},
  Zip:{writeZip:entries=>({entries})},
  AutoTaxDownloadFolder:{saveRootArchive:async(name,blob)=>writes.push({name,blob}),saveRootFile:async()=>{}}
 };
 const context={window,document:{querySelector:()=>null},TextEncoder,TextDecoder,Uint8Array};
 vm.runInNewContext(exporter,context);
 return {api:window.AutoTaxZipExport,writes};
};
test('producer now uses PDF_Goc_ / PDF_Dung_Lai_ canonical prefixes',()=>{
 assert.match(producer,/const filename='PDF_'\+\(kind==='rendered'\?'Dung_Lai':'Goc'\)/);
});
test('legacy PDF with 197214 reported bytes is not discarded by ZIP',async()=>{
 const {api,writes}=setup();
 await api.batch(async()=>{await api.capture('PDF/C26TTG1428_0314722983_PDF_Dung_Lai.pdf',bytes(11),'application/pdf')},'pdf');
 const entries=writes[0].blob.entries;
 assert.equal(entries.filter(x=>x.name.endsWith('.pdf')).length,1);
 assert.equal(entries[0].name,'PDF/PDF_Dung_Lai_0314722983_C26TTG1428.pdf');
});
test('original replaces rendered, never package both copies',async()=>{
 const {api,writes}=setup();
 await api.batch(async()=>{
  await api.capture('PDF/C26TTG1428_0314722983_PDF_Dung_Lai.pdf',bytes(11));
  await api.capture('PDF/PDF_Goc_0314722983_C26TTG1428.pdf',bytes(22));
 },'pdf');
 const entries=writes[0].blob.entries.filter(x=>x.name.endsWith('.pdf'));
 assert.equal(entries.length,1);
 assert.equal(entries[0].name,'PDF/PDF_Goc_0314722983_C26TTG1428.pdf');
 assert.equal(entries[0].data[5],22);
});
test('reject non-PDF bytes even with matching PDF filename',async()=>{
 const {api,writes}=setup();
 await api.batch(async()=>{
  await api.capture('PDF/PDF_Goc_0314722983_C26TTG1428.pdf',new TextEncoder().encode('<html>fake</html>'));
  await api.capture('PDF/PDF_Dung_Lai_0314722983_C26TTG1428.pdf',bytes(11));
 },'pdf');
 const pdfs=writes[0].blob.entries.filter(x=>x.name.endsWith('.pdf'));
 assert.equal(pdfs.length,1);assert.match(pdfs[0].name,/PDF_Dung_Lai_/);
});
