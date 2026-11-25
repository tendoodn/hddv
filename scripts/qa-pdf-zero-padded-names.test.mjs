import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {TextEncoder,TextDecoder} from 'node:util';
const source=readFileSync(new URL('../docs/web/pdf-name-v121.js',import.meta.url),'utf8');
const exporter=readFileSync(new URL('../docs/web/export-zip.js',import.meta.url),'utf8');
const invoice=readFileSync(new URL('../docs/web/web-pdf.js',import.meta.url),'utf8');
const nameWin={};vm.runInNewContext(source,{globalThis:nameWin});
const names=nameWin.AutoTaxPdfNames;
test('preserve full 8-digit invoice numbers and seller MST',()=>{
 assert.equal(names.name({khhdon:'2C26MTT',shdon:'00023141',nbmst:'038176028844'}, {}, 'goc'),
 '2C26MTT_00023141_038176028844_KhongRoNgayKy_pdf_goc.pdf');
 assert.equal(names.name({khhdon:'2C26MTT',shdon:23141,nbmst:'038176028844'}, {}, 'dung_lai'),
 '2C26MTT_00023141_038176028844_KhongRoNgayKy_pdf_dung_lai.pdf');
 assert.equal(names.name({khhdon:'C26TTG',shdon:'00001428',nbmst:'0314722983'}, {}, 'goc'),
 'C26TTG_00001428_0314722983_KhongRoNgayKy_pdf_goc.pdf');
});
test('old Web and Add-on names normalize into the same invoice identity',()=>{
 const canonical=names.parse('C26TTG_00001428_0314722983_KhongRoNgayKy_pdf_goc.pdf');
 for(const old of ['PDF_Goc_0314722983_C26TTG1428.pdf','C26TTG1428_0314722983_PDF_Dung_Lai.pdf']){
  const parsed=names.parse(old);
  assert.equal(parsed?.key,canonical.key);
 }
});
test('PDF zip keeps one original, never both original and rebuilt, with new name',async()=>{
 const saved=[];
 const w={...nameWin,WebInvoiceApp:{getMst:()=>'038176028844',getPeriod:()=>({from:'2026-11-01',to:'2026-11-19'}),getRows:()=>[],progress:()=>{}},
   Zip:{writeZip:x=>({entries:x})},
   AutoTaxDownloadFolder:{saveRootArchive:async(n,x)=>saved.push({n,x}),saveRootFile:async()=>{}}};
 const context={window:w,document:{querySelector:()=>null},TextEncoder,TextDecoder,Uint8Array};
 vm.runInNewContext(exporter,context);
 const pdf=n=>Uint8Array.from([37,80,68,70,45,n,10]);
 await w.AutoTaxZipExport.batch(async()=>{
  await w.AutoTaxZipExport.capture('PDF/PDF_Dung_Lai_0314722983_C26TTG1428.pdf',pdf(11));
  await w.AutoTaxZipExport.capture('PDF/C26TTG_00001428_0314722983_KhongRoNgayKy_pdf_goc.pdf',pdf(22));
 },'pdf');
 const files=saved[0].x.entries.filter(x=>x.name.endsWith('.pdf'));
 assert.equal(files.length,1);
 assert.equal(files[0].name,'PDF/C26TTG_00001428_0314722983_KhongRoNgayKy_pdf_goc.pdf');
 assert.equal(files[0].data[5],22);
 assert.match(invoice,/window.AutoTaxPdfNames.name/);
});
