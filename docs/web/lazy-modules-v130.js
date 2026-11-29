/* AutoTax V1.2.2 — lazy-load heavy export modules only when requested. */
(()=>{
'use strict';
const selfUrl=document.currentScript?.src||location.href;
const base=new URL('./',selfUrl);
const tasks=new Map();
const href=name=>new URL(name,base).href;
function moduleReady(name){
 switch(name.split('?')[0]){
  case 'xlsx.js':return typeof window.Xlsx?.buildXlsx==='function';
  case 'workbook-fast-v120.js':return typeof window.AutoTaxFastWorkbook?.build==='function';
  case 'report.js':return typeof window.Report?.buildSheets==='function';
  case 'export-zip.js':return typeof window.AutoTaxZipExport?.batch==='function';
  case 'web-pdf.js':return typeof window.WebPdfExport?.create==='function';
  default:return false;
 }
}
function load(name){
 if(moduleReady(name))return Promise.resolve();
 const src=href(name);
 if(tasks.has(src))return tasks.get(src);
 const task=new Promise((resolve,reject)=>{
  const existing=[...document.scripts].find(script=>script.src===src);
  if(existing){
   if(existing.dataset.autotaxLoaded==='1'||moduleReady(name))return resolve();
   // A script may have completed before our listener was attached. Never
   // leave all export buttons waiting indefinitely on an already-fired load.
   const timeout=setTimeout(()=>moduleReady(name)?resolve():
    reject(Error('Bộ xuất '+name+' không khởi tạo được; làm mới trang để thử lại.')),9000);
   existing.addEventListener('load',()=>{clearTimeout(timeout);
    moduleReady(name)?resolve():reject(Error('Không khởi tạo được '+name));},{once:true});
   existing.addEventListener('error',()=>{clearTimeout(timeout);
    reject(Error('Không tải được '+name));},{once:true});
   return;
  }
  const script=document.createElement('script');
  script.src=src;script.async=true;
  script.addEventListener('load',()=>{
   if(!moduleReady(name))return reject(Error('Đã tải nhưng bộ xuất '+name+' không hoạt động.'));
   script.dataset.autotaxLoaded='1';resolve();
  },{once:true});
  script.addEventListener('error',()=>reject(Error('Không tải được '+name)),{once:true});
  document.head.append(script);
 });
 tasks.set(src,task);
 task.catch(()=>tasks.delete(src));
 return task;
}
let common=null,pdf=null;
async function ensureCommon(){
 if(!common)common=(async()=>{
  await load('xlsx.js?v=20261129-excel62');
  await load('workbook-fast-v120.js?v=20261129-excel62');
  await load('report.js?v=20261129-excel-parentchild1');
  await load('export-zip.js?v=20261120-symbol-zeros-21');
 })().catch(error=>{common=null;throw error});
 return common;
}
async function ensureExport(kind){
 if(kind==='stock'){
  await load('xlsx.js?v=20261129-excel62');
  await load('export-zip.js?v=20261120-symbol-zeros-21');
  return;
 }
 await ensureCommon();
 if(kind==='pdf'||kind==='pdfTax'||kind==='all'){
  await window.AutoTaxPdfStack?.load?.();
  if(!pdf)pdf=load('web-pdf.js?v=20261124-ledger-v2').catch(error=>{pdf=null;throw error});
  await pdf;
 }
}
window.AutoTaxHeavy=Object.freeze({ensureExport});
})();