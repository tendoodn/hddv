/* AutoTax V1.2.2 — local-only cache for issuer-origin PDF bytes.
 * Stored in extension IndexedDB, never Supabase. Entries expire automatically.
 */
(()=>{
'use strict';
const DB_NAME='autotax-issuer-pdf-cache-v1',STORE='pdfs',VERSION=1;
const TTL=2*60*60*1000,MAX_ENTRIES=24,MAX_BASE64=Math.ceil(12*1024*1024/3)*4+16;
const digits=v=>String(v??'').replace(/\D/g,'');
const text=v=>String(v??'').trim().slice(0,120);
const normalizedSeries=v=>text(v).toUpperCase();
const normalizedNumber=v=>text(v).replace(/^0+(?=\d+$)/,'');
const uuid=v=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v||''))?String(v):'';
const keyOf=v=>[
 uuid(v?.accountId),digits(v?.ownerMst),digits(v?.sellerMst),
 normalizedSeries(v?.series),normalizedNumber(v?.invoiceNumber)
].join('|');

function openDb(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB_NAME,VERSION);
  req.onupgradeneeded=()=>{
   const db=req.result;
   const store=db.objectStoreNames.contains(STORE)?
     req.transaction.objectStore(STORE):db.createObjectStore(STORE,{keyPath:'key'});
   if(!store.indexNames.contains('createdAt'))store.createIndex('createdAt','createdAt');
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error||Error('Không mở được bộ nhớ PDF cục bộ.'));
 });
}
const txDone=tx=>new Promise((resolve,reject)=>{
 tx.oncomplete=()=>resolve();
 tx.onabort=()=>reject(tx.error||Error('Không lưu được PDF cục bộ.'));
 tx.onerror=()=>{};
});
async function prune(db){
 const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),index=store.index('createdAt');
 const cutoff=Date.now()-TTL,keys=[];
 await new Promise((resolve,reject)=>{
  const req=index.openKeyCursor();
  req.onsuccess=()=>{
   const cursor=req.result;
   if(!cursor)return resolve();
   if(Number(cursor.key)<cutoff)store.delete(cursor.primaryKey);
   else keys.push(cursor.primaryKey);
   cursor.continue();
  };
  req.onerror=()=>reject(req.error);
 });
 for(const key of keys.slice(0,Math.max(0,keys.length-MAX_ENTRIES)))store.delete(key);
 await txDone(tx);
}
async function put(meta,pdfBase64){
 if(typeof pdfBase64!=='string'||pdfBase64.length<8||pdfBase64.length>MAX_BASE64)
  throw Error('PDF tạm không hợp lệ hoặc vượt 12 MB.');
 const accountId=uuid(meta?.accountId),ownerMst=digits(meta?.ownerMst),sellerMst=digits(meta?.sellerMst),
   series=normalizedSeries(meta?.series),invoiceNumber=normalizedNumber(meta?.invoiceNumber);
 if(!accountId||!/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||!series||!invoiceNumber)
  throw Error('Thiếu khóa định danh PDF gốc.');
 const record={key:keyOf({accountId,ownerMst,sellerMst,series,invoiceNumber}),
  accountId,ownerMst,sellerMst,series,invoiceNumber,
  provider:text(meta?.provider),sourceType:text(meta?.sourceType),createdAt:Date.now(),pdfBase64};
 const db=await openDb();
 try{
  const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(record);await txDone(tx);
  await prune(db);
 }finally{db.close()}
 return true;
}
async function get(query){
 const target={accountId:uuid(query?.accountId),ownerMst:digits(query?.ownerMst),
  sellerMst:digits(query?.sellerMst),series:normalizedSeries(query?.series),invoiceNumber:normalizedNumber(query?.invoiceNumber)};
 if(!target.accountId||!target.ownerMst||!target.sellerMst||!target.series||!target.invoiceNumber)return null;
 const db=await openDb();
 try{
  let hit=await new Promise((resolve,reject)=>{
   const tx=db.transaction(STORE,'readonly'),req=tx.objectStore(STORE).get(keyOf(target));
   req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);
  });
  if(!hit){
   hit=await new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readonly'),req=tx.objectStore(STORE).openCursor();
    req.onsuccess=()=>{
     const cursor=req.result;if(!cursor)return resolve(null);
     const v=cursor.value;
     const same=v.accountId===target.accountId&&v.ownerMst===target.ownerMst&&
       v.sellerMst===target.sellerMst&&normalizedNumber(v.invoiceNumber)===target.invoiceNumber&&
       normalizedSeries(v.series)===target.series;
     if(same)return resolve(v);
     cursor.continue();
    };
    req.onerror=()=>reject(req.error);
   });
  }
  if(!hit)return null;
  if(Date.now()-Number(hit.createdAt||0)>TTL){
   const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(hit.key);await txDone(tx);
   return null;
  }
  return {pdfBase64:hit.pdfBase64,provider:hit.provider,sourceType:hit.sourceType,createdAt:hit.createdAt};
 }finally{db.close()}
}
globalThis.AutoTaxIssuerPdfCache=Object.freeze({put,get});
})();
