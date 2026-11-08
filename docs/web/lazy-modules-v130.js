/* AutoTax V1.2.2 — lazy-load heavy export modules only when requested. */
(()=>{
'use strict';
const selfUrl=document.currentScript?.src||location.href;
const base=new URL('./',selfUrl);
const tasks=new Map();
const href=name=>new URL(name,base).href;
function load(name){
 const src=href(name);
 if(tasks.has(src))return tasks.get(src);
 const task=new Promise((resolve,reject)=>{
  const existing=[...document.scripts].find(script=>script.src===src);
  if(existing){
   if(existing.dataset.autotaxLoaded==='1')return resolve();
   existing.addEventListener('load',resolve,{once:true});
   existing.addEventListener('error',()=>reject(Error('Không tải được '+name)),{once:true});
   return;
  }
  const script=document.createElement('script');
  script.src=src;script.async=true;
  script.addEventListener('load',()=>{script.dataset.autotaxLoaded='1';resolve()},{once:true});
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
  await load('xlsx.js?v=130lazy1');
  await load('workbook-fast-v120.js?v=130lazy1');
  await load('report.js?v=20261108sort123a');
  await load('export-zip.js?v=130lazy1');
 })().catch(error=>{common=null;throw error});
 return common;
}
async function ensureExport(kind){
 if(kind==='stock'){
  await load('xlsx.js?v=1240stock1');
  await load('export-zip.js?v=130lazy1');
  return;
 }
 await ensureCommon();
 if(kind==='pdf'||kind==='pdfTax'||kind==='all'){
  if(!pdf)pdf=load('web-pdf.js?v=20261107sourcehierarchy1').catch(error=>{pdf=null;throw error});
  await pdf;
 }
}
window.AutoTaxHeavy=Object.freeze({ensureExport});
})();