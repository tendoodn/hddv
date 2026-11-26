/* AutoTax V1.2.6 — persistent local invoice clipboard/cache.
 * Stores account-scoped invoice lists and invoice payloads locally so Web/Lite/PWA
 * and Extension can restore prior work quickly after reload. Never stores passwords,
 * GDT/AutoTax tokens, CAPTCHA, or Supabase sessions.
 * Live entitlement/quota checks remain mandatory before a NEW live search.
 */
(()=>{
'use strict';
const DB='autotax_invoice_details_v120', DETAIL_STORE='invoices', SEARCH_STORE='searches', VERSION=2;
const MAX_DETAIL_ITEMS=5000, MEMORY_ITEMS=180, MAX_ITEM_BYTES=5*1024*1024;
const MAX_SEARCH_ITEMS=500, MAX_SEARCH_ROWS=50000;
const RETENTION_DAYS=365, TTL_MS=RETENTION_DAYS*24*60*60*1000;
let opening, writes=0, hits=0, misses=0, searchHits=0, searchMisses=0;
const memory=new Map();
const validScope=s=>!!s&&typeof s.userId==='string'&&s.userId.length>0&&
 typeof s.mst==='string'&&/^\d{10,13}$/.test(s.mst);
const identity=r=>[r?.kind,r?.form,r?.khmshdon,r?.khhdon,r?.shdon,r?.nbmst,r?.nmmst].map(v=>String(v??'')).join('|');
const fingerprint=r=>[r?.tdlap,r?.tthai,r?.ttxly,r?.tgtttbso,r?.tgtthue,r?.id].map(v=>String(v??'')).join('|');
const detailPrefix=(scope,row)=>'xmlmeta4|'+scope.userId+'|'+scope.mst+'|'+identity(row)+'|';
const detailKey=(scope,row)=>detailPrefix(scope,row)+fingerprint(row);
const xmlKey=(scope,row)=>detailPrefix(scope,row)+'original-xml';
const hasXml=d=>!d?.error&&d?.xml instanceof Uint8Array&&d.xml.length>0;
const alive=r=>!!r&&(r.durableXml===true||r.expiresAt>Date.now());
const scopeKey=scope=>scope.userId+'|'+scope.mst;
const stable=value=>{
 if(Array.isArray(value))return value.map(stable);
 if(value&&typeof value==='object'){
  const out={};for(const key of Object.keys(value).sort())out[key]=stable(value[key]);return out;
 }
 return value??null;
};
const normalizeQuery=q=>({
 from:String(q?.from||''),to:String(q?.to||''),
 kinds:[...(q?.kinds||[])].map(String).sort(),
 forms:[...(q?.forms||[])].map(String).sort(),
 filters:stable(q?.filters||{}),
 mode:String(q?.mode||'')
});
const searchKey=(scope,q)=>'search4|'+scope.userId+'|'+scope.mst+'|'+JSON.stringify(normalizeQuery(q));
function remember(key,record){
 memory.delete(key);memory.set(key,record);
 while(memory.size>MEMORY_ITEMS)memory.delete(memory.keys().next().value);
}
function open(){
 if(!('indexedDB' in globalThis))return Promise.resolve(null);
 if(opening)return opening;
 opening=new Promise(resolve=>{
  let req;try{req=indexedDB.open(DB,VERSION)}catch{return resolve(null)}
  req.onupgradeneeded=()=>{
   const db=req.result;
   if(!db.objectStoreNames.contains(DETAIL_STORE)){
    const st=db.createObjectStore(DETAIL_STORE,{keyPath:'key'});st.createIndex('savedAt','savedAt');
   }
   if(!db.objectStoreNames.contains(SEARCH_STORE)){
    const st=db.createObjectStore(SEARCH_STORE,{keyPath:'key'});
    st.createIndex('savedAt','savedAt');
    st.createIndex('scopeSaved',['scopeKey','savedAt']);
   }
  };
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null);req.onblocked=()=>resolve(null);
 });
 return opening;
}
async function getRecord(store,key){
 const db=await open();if(!db)return null;
 return new Promise(resolve=>{
  try{
   const req=db.transaction(store,'readonly').objectStore(store).get(key);
   req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>resolve(null);
  }catch{resolve(null)}
 });
}
async function removeRecord(store,key){
 if(store===DETAIL_STORE)memory.delete(key);
 const db=await open();if(!db)return;
 try{db.transaction(store,'readwrite').objectStore(store).delete(key)}catch{}
}
function measure(detail){
 let size=0;try{
  for(const data of Object.values(detail?.files||{}))size+=data?.byteLength??(typeof data==='string'?data.length*2:0);
  size+=detail?.xml?.byteLength||0;
  if(detail?.taxPdf&&!Object.values(detail.files||{}).includes(detail.taxPdf))
   size+=detail.taxPdf.byteLength||0;
  size+=JSON.stringify({head:detail?.head,lines:detail?.lines,fees:detail?.fees,json:detail?.json})?.length*2||0;
 }catch{return Infinity}
 return size;
}
async function trimStore(store,maxItems){
 const db=await open();if(!db)return;
 try{
  await new Promise(resolve=>{
   const tx=db.transaction(store,'readwrite'),st=tx.objectStore(store),records=[];
   st.openCursor().onsuccess=e=>{
    const cur=e.target.result;
    if(cur){records.push({key:cur.primaryKey,savedAt:Number(cur.value.savedAt)||0,expiresAt:Number(cur.value.expiresAt)||0,durableXml:cur.value.durableXml===true});cur.continue();return}
    const now=Date.now(),expired=records.filter(r=>!r.durableXml&&r.expiresAt&&r.expiresAt<=now).map(r=>r.key);
    const rest=records.filter(r=>!r.durableXml&&(!r.expiresAt||r.expiresAt>now)).sort((a,b)=>a.savedAt-b.savedAt);
    const extra=Math.max(0,rest.length-maxItems);
    for(const id of [...expired,...rest.slice(0,extra).map(r=>r.key)])st.delete(id);
   };
   tx.oncomplete=()=>resolve();tx.onerror=()=>resolve();tx.onabort=()=>resolve();
  });
 }catch{}
}
async function getXml(scope,row){
 if(!validScope(scope)||!row)return null;
 const key=xmlKey(scope,row),stable=memory.get(key)||await getRecord(DETAIL_STORE,key);
 if(alive(stable)&&hasXml(stable.detail)){remember(key,stable);return stable.detail;}
 const previous=detailKey(scope,row),old=memory.get(previous)||await getRecord(DETAIL_STORE,previous);
 if(alive(old)&&hasXml(old.detail)){await put(scope,row,old.detail);return old.detail;}
 // Previous versions included mutable list status in the key. Find any valid
 // original for the same complete invoice identity, without another tax GET.
 const db=await open();if(!db)return null;
 const prefix=detailPrefix(scope,row);
 const found=await new Promise(resolve=>{
  try{
   const st=db.transaction(DETAIL_STORE,'readonly').objectStore(DETAIL_STORE);
   const req=st.openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));
   let best=null;
   req.onsuccess=()=>{const c=req.result;if(!c){resolve(best);return;}
    const r=c.value;if(alive(r)&&hasXml(r.detail)&&(!best||r.savedAt>best.savedAt))best=r;
    c.continue();};
   req.onerror=()=>resolve(null);
  }catch{resolve(null)}
 });
 if(found){await put(scope,row,found.detail);return found.detail;}return null;
}
async function get(scope,row){
 if(!validScope(scope)||!row)return null;
 const original=await getXml(scope,row);if(original){hits++;return original;}
 const key=detailKey(scope,row),now=Date.now();
 let record=memory.get(key);if(!record)record=await getRecord(DETAIL_STORE,key);
 if(record?.expiresAt>now&&record.detail){hits++;remember(key,record);return record.detail}
 misses++;if(record)void removeRecord(DETAIL_STORE,key);return null;
}
async function put(scope,row,detail){
 if(!validScope(scope)||!row||!detail||detail.error||!['xml','detail'].includes(detail.source))return false;
 const size=measure(detail);if(!Number.isFinite(size)||size>MAX_ITEM_BYTES)return false;
 const durableXml=hasXml(detail),key=durableXml?xmlKey(scope,row):detailKey(scope,row),now=Date.now();
 let record={key,savedAt:now,expiresAt:durableXml?0:now+TTL_MS,durableXml,detail};
 const db=await open();if(!db)return false;
 try{
  const saved=await new Promise(resolve=>{
   const tx=db.transaction(DETAIL_STORE,'readwrite'),store=tx.objectStore(DETAIL_STORE);
   if(durableXml&&Number.isSafeInteger(detail.diagnostics?.cloudSeq)){
    const current=store.get(key);
    current.onsuccess=()=>{
     const prior=current.result,meta=prior?.detail?.diagnostics;
     if(meta?.cloudSource===detail.diagnostics.cloudSource&&meta.cloudSeq>detail.diagnostics.cloudSeq)record=prior;
     else store.put(record);
    };
   }else store.put(record);
   tx.oncomplete=()=>resolve(true);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);
  });
  if(!saved)return false;
  remember(key,record);
  if(++writes%32===0)void trimStore(DETAIL_STORE,MAX_DETAIL_ITEMS);
  return true;
 }catch{return false}
}
function verifiedTaxListAt(record){
 const proof=record?.meta?.taxList,rows=record?.rows;
 return proof?.version===1&&Number.isSafeInteger(proof.verifiedAt)&&proof.verifiedAt>0&&proof.verifiedAt<=Date.now()&&
  record.query?.mode==='mst'&&Array.isArray(record.meta.skipped)&&record.meta.skipped.length===0&&
  Array.isArray(rows)&&rows.length===proof.rowCount?proof.verifiedAt:null;
}
async function putSearch(scope,query,rows,meta={}){
 if(!validScope(scope)||!Array.isArray(rows))return false;
 const clean=rows.slice(0,MAX_SEARCH_ROWS).map(row=>({...row}));
 const now=Date.now(),record={
  key:searchKey(scope,query),scopeKey:scopeKey(scope),query:normalizeQuery(query),
  savedAt:now,expiresAt:now+TTL_MS,rows:clean,meta:stable(meta||{})
 };
 if(!verifiedTaxListAt(record))delete record.meta.taxList;
 const db=await open();if(!db)return false;
 try{
  const saved=await new Promise(resolve=>{
   const tx=db.transaction(SEARCH_STORE,'readwrite'),store=tx.objectStore(SEARCH_STORE);
   const prior=store.get(record.key);
   let wrote=false;
   prior.onsuccess=()=>{
    const before=Date.parse(prior.result?.meta?.searchedAt),after=Date.parse(record.meta.searchedAt);
    if(Number.isFinite(before)&&Number.isFinite(after)&&before>after)return;
    store.put(record);wrote=true;
   };
   tx.oncomplete=()=>resolve(wrote);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);
  });
  if(!saved)return false;
  if(++writes%16===0)void trimStore(SEARCH_STORE,MAX_SEARCH_ITEMS);
  return true;
 }catch{return false}
}
async function getSearch(scope,query,{maxAgeMs=Infinity}={}){
 if(!validScope(scope))return null;
 const record=await getRecord(SEARCH_STORE,searchKey(scope,query)),now=Date.now();
 if(record?.expiresAt>now&&Array.isArray(record.rows)&&now-record.savedAt<=maxAgeMs){
  searchHits++;return record;
 }
 searchMisses++;
 if(record?.expiresAt<=now)void removeRecord(SEARCH_STORE,record.key);
 return null;
}
async function getLatestSearch(scope){
 if(!validScope(scope))return null;
 const db=await open();if(!db)return null;
 return new Promise(resolve=>{
  try{
   const tx=db.transaction(SEARCH_STORE,'readonly'),idx=tx.objectStore(SEARCH_STORE).index('scopeSaved');
   const range=IDBKeyRange.bound([scopeKey(scope),0],[scopeKey(scope),Number.MAX_SAFE_INTEGER]);
   const req=idx.openCursor(range,'prev');
   req.onsuccess=()=>{const rec=req.result?.value;resolve(rec?.expiresAt>Date.now()?rec:null)};
   req.onerror=()=>resolve(null);
  }catch{resolve(null)}
 });
}
const cloudCursorKey=scope=>'xmlmeta4|'+scopeKey(scope)+'|cloud-restore-cursor';
async function getCloudCursor(scope){
 if(!validScope(scope))return null;
 const record=await getRecord(DETAIL_STORE,cloudCursorKey(scope));
 return record?.expiresAt>Date.now()?record.cursor:null;
}
async function putCloudCursor(scope,cursor){
 if(!validScope(scope)||!Number.isSafeInteger(cursor?.after)||cursor.after<0||!/^[a-f0-9]{64}$/.test(cursor.source))return false;
 const db=await open();if(!db)return false;
 return new Promise(resolve=>{
  try{
   const tx=db.transaction(DETAIL_STORE,'readwrite'),store=tx.objectStore(DETAIL_STORE),key=cloudCursorKey(scope);
   const current=store.get(key);
   current.onsuccess=()=>{
    const prior=current.result?.cursor;
    if(prior?.source===cursor.source&&prior.after>cursor.after)return;
    const now=Date.now();
    store.put({key,cursor,savedAt:now,expiresAt:now+TTL_MS});
   };
   tx.oncomplete=()=>resolve(true);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);
  }catch{resolve(false)}
 });
}
async function clearForAccount(userId,mst=''){
 if(!userId||typeof userId!=='string')throw Error('Thiếu tài khoản để xóa XML cục bộ.');
 const detailPrefix='xmlmeta4|'+userId+'|'+(mst?mst+'|':'');
 const searchPrefix='search4|'+userId+'|'+(mst?mst+'|':'');
 const db=await open();
 if(!db)throw Error('Bộ nhớ IndexedDB không khả dụng. Không thể xác nhận đã xóa XML.');
 let count=0;
 // Two stores share the exact account/MST scope: "invoices" contains XML,
 // its parsed detail and related binary data; "searches" contains row history.
 for(const [store,prefix] of [[DETAIL_STORE,detailPrefix],[SEARCH_STORE,searchPrefix]]){
  const removed=await new Promise((resolve,reject)=>{
   let deleted=0;
   try{
    const tx=db.transaction(store,'readwrite'),st=tx.objectStore(store);
    st.openKeyCursor().onsuccess=e=>{
     const cur=e.target.result;if(!cur)return;
     if(String(cur.primaryKey).startsWith(prefix)){st.delete(cur.primaryKey);deleted++}
     cur.continue();
    };
    tx.oncomplete=()=>resolve(deleted);
    tx.onerror=()=>reject(tx.error||new Error('Xóa XML cục bộ thất bại.'));
    tx.onabort=()=>reject(tx.error||new Error('Giao dịch xóa XML bị hủy.'));
   }catch(error){reject(error)}
  });
  count+=removed;
 }
 // Remove memory copies ONLY after the persistent deletes actually commit.
 for(const key of [...memory.keys()])if(key.startsWith(detailPrefix))memory.delete(key);
 return count;
}
function stats(){return {hits,misses,searchHits,searchMisses,memoryItems:memory.size,
 persistent:!!('indexedDB' in globalThis),retentionDays:RETENTION_DAYS}}
window.AutoTaxInvoiceCache=Object.freeze({
 get,getXml,put,putSearch,getSearch,getLatestSearch,verifiedTaxListAt,getCloudCursor,putCloudCursor,stats,identity,fingerprint,clearForAccount
});
})();
