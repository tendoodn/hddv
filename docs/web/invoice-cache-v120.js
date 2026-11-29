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
 let req;try{req=indexedDB.open(DB,VERSION)}catch{return Promise.resolve(null);}
 const attempt=new Promise(resolve=>{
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
  req.onsuccess=()=>{
   const db=req.result,ready=Promise.resolve(db);
   opening=ready;
   const forget=()=>{if(opening===ready)opening=null;};
   db.onclose=forget;
   db.onversionchange=()=>{db.close();forget();};
   resolve(db);
  };
  req.onerror=()=>{if(opening===attempt)opening=null;resolve(null);};
  // Keep the original open request while another tab holds an old version.
  req.onblocked=()=>resolve(null);
 });
 opening=attempt;
 return attempt;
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
function serialSpellings(row){
 const raw=String(row.shdon??'');
 if(!/^\d{1,8}$/.test(raw)||identity(row).split('|').length!==7)return [];
 const serial=raw.replace(/^0+(?=\d)/,'');
 return Array.from({length:9-serial.length},(_,i)=>serial.padStart(serial.length+i,'0'));
}
const canonicalMst=value=>String(value??'').trim().replace(/^(\d{10})-(\d{3})$/,'$1$2');
function cloudXmlKey(scope,row){
 const nbmst=canonicalMst(row.nbmst),nmmst=canonicalMst(row.nmmst),shdon=String(row.shdon??'');
 const mst=/^(?:\d{10}|\d{12}|\d{13})$/;
 if(!['sold','purchase'].includes(row.kind)||!mst.test(nbmst)||!mst.test(nmmst)||
  (row.kind==='sold'?nbmst:nmmst)!==scope.mst||!/^\d{1,8}$/.test(shdon)||identity(row).split('|').length!==7)return null;
 return xmlKey(scope,{...row,nbmst,nmmst,shdon:shdon.replace(/^0+(?=\d)/,'')});
}
function mstSpellings(value){
 const mst=canonicalMst(value);
 return /^\d{13}$/.test(mst)?[mst,mst.slice(0,10)+'-'+mst.slice(10)]:[mst];
}
function scanXmlRecords(store,prefix,visit,done){
 const request=store.openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));
 request.onsuccess=()=>{
  const cursor=request.result;
  if(!cursor){done();return;}
  const record=cursor.value;
  if(alive(record)&&hasXml(record.detail)&&visit(record)===false){done();return;}
  cursor.continue();
 };
}
function bestXmlRecord(store,prefix,preferred,done,accept=()=>true){
 let best=null;
 scanXmlRecords(store,prefix,record=>{
  if(!accept(record.detail))return;
  if(record.key===prefix+'original-xml'){best=record;return false;}
  if(record.key===preferred||(!best||(best.key!==preferred&&record.savedAt>best.savedAt)))best=record;
 },()=>done(best));
}
function scanSoldBuyerKeys(store,prefix,consider){
 const buyers=new Map();
 scanXmlRecords(store,prefix,record=>{
  const [buyer,suffix]=record.key.slice(prefix.length).split('|',2);
  const mst=canonicalMst(buyer);
  if(suffix===undefined||(mst&&!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst)))return;
  const best=buyers.get(buyer),current=suffix==='original-xml';
  if(!best||current||(!best.current&&record.savedAt>best.record.savedAt))buyers.set(buyer,{record,current});
 },()=>{for(const {record} of buyers.values())consider(record);});
}
function storedXmlBuyer(detail){
 if(detail.source==='xml')return canonicalMst(detail.head?.nmmst);
 // A detail response can fill missing XML fields from the Tax JSON response.
 try{
  const {decodeXmlBytes,invoiceFromXml}=window.HDDT;
  const xml=decodeXmlBytes(detail.xml);
  if(/<!\s*(?:DOCTYPE|ENTITY)/i.test(xml))return null;
  const head=invoiceFromXml(xml).head;
  return head.shdon?canonicalMst(head.nmmst):null;
 }catch{return null;}
}
function scanEquivalentXml(store,scope,row,partialBuyer,consider,markAmbiguous){
 const exactPrefix=detailPrefix(scope,row),buyer=canonicalMst(row.nmmst);
 const buyers=mstSpellings(row.nmmst);
 if(row.kind==='sold'&&/^(?:\d{10}|\d{12}|\d{13})$/.test(buyer))buyers.push('');
 for(const shdon of serialSpellings(row))for(const nbmst of mstSpellings(row.nbmst)){
  if(partialBuyer){
   // Scan buyers only inside the verified seller's exact invoice prefix.
   const prefix=detailPrefix(scope,{...row,shdon,nbmst,nmmst:''}).slice(0,-1);
   scanSoldBuyerKeys(store,prefix,consider);
   continue;
  }
  for(const nmmst of buyers){
   const candidate={...row,shdon,nbmst,nmmst},prefix=detailPrefix(scope,candidate);
   if(prefix===exactPrefix)continue;
   const accept=!nmmst&&buyer?detail=>{
    const verified=storedXmlBuyer(detail);
    if(verified===null)markAmbiguous();
    return verified===buyer;
   }:undefined;
   bestXmlRecord(store,prefix,detailKey(scope,candidate),consider,accept);
  }
 }
}
const sameXml=(a,b)=>a.length===b.length&&a.every((byte,index)=>byte===b[index]);
async function lookupXml(scope,row,{matchLegacyIdentity=false}={}){
 const unavailable={state:'unavailable'};
 if(!validScope(scope)||!row)return unavailable;
 const ownerMst=row.kind==='sold'?row.nbmst:row.kind==='purchase'?row.nmmst:'';
 const matchLegacy=matchLegacyIdentity&&canonicalMst(ownerMst)===scope.mst;
 const partialBuyer=matchLegacy&&row.kind==='sold'&&!canonicalMst(row.nmmst)&&serialSpellings(row).length>0;
 const key=xmlKey(scope,row),canonical=cloudXmlKey(scope,row),cached=memory.get(key);
 // A tab-local copy can predate a verified revision written by another tab.
 if(!partialBuyer&&!(matchLegacy&&canonical)&&alive(cached)&&hasXml(cached.detail)){
  remember(key,cached);return {state:'found',detail:cached.detail};
 }
 const db=await open();if(!db)return unavailable;
 const prefix=detailPrefix(scope,row),legacyKey=detailKey(scope,row);
 const found=await new Promise(resolve=>{
  try{
   const tx=db.transaction(DETAIL_STORE,'readonly'),store=tx.objectStore(DETAIL_STORE);
   let best=null,ambiguous=false,exactMatch=false;
   // An aborted read cannot prove absence, even after a request returned no row.
   tx.oncomplete=()=>resolve({record:best,ambiguous,exactMatch});
   tx.onabort=()=>resolve(null);
   const consider=match=>{
    if(!match||ambiguous)return;
    if(best&&!sameXml(best.detail.xml,match.detail.xml)){ambiguous=true;return;}
    if(!best||match.savedAt>best.savedAt)best=match;
   };
   const markAmbiguous=()=>{ambiguous=true;};
   if(partialBuyer){scanEquivalentXml(store,scope,row,true,consider,markAmbiguous);return;}
   const choose=record=>{
    if(alive(record)&&hasXml(record.detail)){best=record;exactMatch=true;return;}
    // Older keys include mutable list status. Search all versions of the same invoice.
    try{
     bestXmlRecord(store,prefix,legacyKey,previous=>{
      if(previous){best=previous;exactMatch=true;return;}
      if(matchLegacy)try{scanEquivalentXml(store,scope,row,false,consider,markAmbiguous);}catch{tx.abort();}
     });
    }catch{tx.abort();}
   };
   const exact=store.get(key);
   exact.onsuccess=()=>{
    const record=exact.result;
    if(!canonical||canonical===key||(!matchLegacy&&alive(record)&&hasXml(record.detail))){choose(record);return;}
    const shared=store.get(canonical);
    shared.onsuccess=()=>{
     choose(preferCloudRecord(shared.result,record)||record);
    };
   };
  }catch{resolve(null);}
 });
 if(!found)return unavailable;
 if(found.ambiguous)return {state:'ambiguous'};
 const record=found.record;
 if(!record)return {state:'missing'};
 if(record.key===key)remember(key,record);
 else if(found.exactMatch&&!cloudVersion(record.detail))await put(scope,row,record.detail);
 return {state:'found',detail:record.detail};
}
async function getXml(scope,row,options){return (await lookupXml(scope,row,options)).detail??null;}
async function get(scope,row,options){
 if(!validScope(scope)||!row)return null;
 const original=await getXml(scope,row,options);if(original){hits++;return original;}
 const key=detailKey(scope,row),now=Date.now();
 let record=memory.get(key);if(!record)record=await getRecord(DETAIL_STORE,key);
 if(record?.expiresAt>now&&record.detail){hits++;remember(key,record);return record.detail}
 misses++;if(record)void removeRecord(DETAIL_STORE,key);return null;
}
function cloudVersion(detail){
 const version=detail?.diagnostics;
 return Number.isSafeInteger(version?.cloudSeq)&&version.cloudSeq>0&&/^[a-f0-9]{64}$/.test(version.cloudSource||'')&&
  /^[a-f0-9]{64}$/.test(version.cloudSha256||'')?version:null;
}
function preferCloudRecord(preferred,other){
 const version=alive(preferred)&&hasXml(preferred.detail)&&cloudVersion(preferred.detail);
 const alternate=alive(other)&&hasXml(other.detail)&&cloudVersion(other.detail);
 if(!version)return alternate?other:null;
 return alternate&&alternate.cloudSource===version.cloudSource&&alternate.cloudSeq>version.cloudSeq?other:preferred;
}
async function writeDetail(scope,row,detail,checkpoint,manualCurrent=null){
 if(!validScope(scope)||!row||!detail||detail.error||!['xml','detail'].includes(detail.source))return null;
 const size=measure(detail);if(!Number.isFinite(size)||size>MAX_ITEM_BYTES)return null;
 const durableXml=hasXml(detail),exactKey=durableXml?xmlKey(scope,row):detailKey(scope,row),now=Date.now();
 const version=durableXml?cloudVersion(detail):null,canonical=durableXml?cloudXmlKey(scope,row):null;
 // Verified versions share one key so manifest and Tax list spellings can use one transaction fence.
 const key=version&&canonical?canonical:exactKey;
 let record={key,savedAt:now,expiresAt:durableXml?0:now+TTL_MS,durableXml,detail};
 const db=await open();if(!db||manualCurrent&&!manualCurrent())return null;
 let sourceChanged=false;
 try{
  const saved=await new Promise(resolve=>{
   const tx=db.transaction(manualCurrent?[DETAIL_STORE,SEARCH_STORE]:DETAIL_STORE,'readwrite'),store=tx.objectStore(DETAIL_STORE);
   const updateMissing=()=>{
    if(!manualCurrent)return;
    if(!manualCurrent()){tx.abort();return;}
    const req=tx.objectStore(SEARCH_STORE).index('scopeSaved').openCursor(IDBKeyRange.bound([scopeKey(scope),0],[scopeKey(scope),Number.MAX_SAFE_INTEGER]));
    req.onsuccess=()=>{const cur=req.result;if(!cur)return;if(!manualCurrent()){tx.abort();return;}
     const record=cur.value;let changed=false;
     for(const item of record.rows||[])if(savedRowKey(item)===savedRowKey(row)&&(item.xmlMissing||item.xmlFailure)){delete item.xmlMissing;delete item.xmlFailure;changed=true;}
     if(changed)cur.update(record);cur.continue();
    };
   };
   const writeXml=()=>{
    const current=store.get(canonical||exactKey);
    current.onsuccess=()=>{
     const retained=prior=>{
      const previous=cloudVersion(prior?.detail);
      return previous&&(!version||(previous.cloudSource===version.cloudSource&&previous.cloudSeq>=version.cloudSeq))?prior:null;
     };
     const finish=exact=>{
      if(manualCurrent&&(!manualCurrent()||[current.result,exact].some(prior=>hasXml(prior?.detail)&&!sameXml(prior.detail.xml,detail.xml)))){tx.abort();return;}
      const prior=preferCloudRecord(retained(current.result),retained(exact));
      if(!prior){store.put(record);updateMissing();return;}
      record=prior;
      if(version&&prior.key!==key){record={...prior,key};store.put(record);}
      updateMissing();
     };
     if(!canonical||canonical===exactKey){finish(null);return;}
     const existing=store.get(exactKey);
     existing.onsuccess=()=>finish(existing.result);
    };
   };
   if(version){
    const cursorKey=cloudCursorKey(scope),request=store.get(cursorKey);
    request.onsuccess=()=>{
     const prior=liveCloudCursor(request.result);
     // A local migration can preserve an old record, but only a Cloud response can switch sources.
     const active=checkpoint===undefined?prior:nextCloudSource(prior,checkpoint,version.cloudSource);
     if((checkpoint!==undefined&&!active)||(active&&active.source!==version.cloudSource)){
      sourceChanged=true;return;
     }
     if(active!==prior)storeCloudCursor(store,cursorKey,active);
     writeXml();
    };
   }else if(durableXml)writeXml();
   else store.put(record);
   tx.oncomplete=()=>resolve(true);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);
  });
  if(!saved)return null;
 }catch{return null}
 if(sourceChanged)throw Object.assign(Error('Kho XML Cloud đã thay đổi. Vui lòng tải lại.'),{xmlState:'cloud_source_changed'});
 remember(record.key,record);
 if(++writes%32===0)void trimStore(DETAIL_STORE,MAX_DETAIL_ITEMS);
 return record.detail;
}
async function put(scope,row,detail,checkpoint){return !!await writeDetail(scope,row,detail,checkpoint);}
async function saveXml(scope,row,detail,checkpoint){return hasXml(detail)?writeDetail(scope,row,detail,checkpoint):null;}
async function saveManualXml(scope,row,detail,current){
 if(!hasXml(detail)||typeof current!=='function'||!current())return null;
 if(!window.AutoTaxManualXml?.matches(scope,row,detail.head))return null;
 const existing=await lookupXml(scope,row,{matchLegacyIdentity:true});
 if(!current()||existing.state==='unavailable'||existing.state==='ambiguous')return null;
 if(existing.state==='found'&&!sameXml(existing.detail.xml,detail.xml))throw Error('Đã có XML khác của hóa đơn này; không ghi đè bản đang lưu.');
 return writeDetail(scope,row,detail,undefined,current);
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
const liveCloudCursor=record=>record?.expiresAt>Date.now()?record.cursor:null;
function nextCloudSource(active,expected,source){
 const generation=active?.generation??0,previous=expected?.generation??0;
 const sameCheckpoint=active?.source===expected?.source&&generation===previous;
 // Other reads from this checkpoint may already have confirmed the same transition.
 if(!sameCheckpoint&&!(active?.source===source&&generation===previous+1))return null;
 return active?.source===source?active:{source,after:0,generation:generation+1};
}
function storeCloudCursor(store,key,cursor){
 const now=Date.now();
 store.put({key,cursor,savedAt:now,expiresAt:now+TTL_MS});
}
async function getCloudCursor(scope){
 if(!validScope(scope))return null;
 return liveCloudCursor(await getRecord(DETAIL_STORE,cloudCursorKey(scope)));
}
async function putCloudCursor(scope,cursor,checkpoint=null){
 if(!validScope(scope)||!Number.isSafeInteger(cursor?.after)||cursor.after<0||!/^[a-f0-9]{64}$/.test(cursor.source))return false;
 const db=await open();if(!db)return false;
 return new Promise(resolve=>{
  try{
   const tx=db.transaction(DETAIL_STORE,'readwrite'),store=tx.objectStore(DETAIL_STORE),key=cloudCursorKey(scope);
   const current=store.get(key);
   let accepted=false;
   current.onsuccess=()=>{
    const prior=liveCloudCursor(current.result),active=nextCloudSource(prior,checkpoint,cursor.source);
    if(!active)return;
    accepted=true;
    if(active!==prior||cursor.after>active.after)
     storeCloudCursor(store,key,{...active,after:cursor.after});
   };
   tx.oncomplete=()=>resolve(accepted);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);
  }catch{resolve(false)}
 });
}
// CLOUD-WEB-BEFORE-R138: saved invoices for a period, read-only, 0 Tax requests.
// Lists come from saved searches; XML-only rows come from durable XML (Cloud restore or earlier downloads).
const isoDay=value=>{
 const raw=String(value??'').trim();
 let m=/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/.exec(raw);
 if(m)return m[1]+'-'+m[2]+'-'+m[3];
 m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|\s|T)/.exec(raw);
 return m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):'';
};
const savedRowDay=row=>isoDay(row?.tdlap)||isoDay(row?.nlap)||isoDay(row?.issueDay);
const savedRowKey=row=>{
 const n=v=>String(v??'').trim().replace(/^0+(?=\d)/,'');
 return [row?.kind,row?.form,n(row?.khmshdon),String(row?.khhdon??'').trim().toUpperCase(),n(row?.shdon),
  canonicalMst(row?.nbmst),canonicalMst(row?.nmmst)].join('|');
};
const isPeriodDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));
function readScopeSearches(db,scope){
 return new Promise(resolve=>{
  try{
   const out=[],tx=db.transaction(SEARCH_STORE,'readonly'),idx=tx.objectStore(SEARCH_STORE).index('scopeSaved');
   const req=idx.openCursor(IDBKeyRange.bound([scopeKey(scope),0],[scopeKey(scope),Number.MAX_SAFE_INTEGER]),'prev');
   req.onsuccess=()=>{const cur=req.result;if(!cur)return;const rec=cur.value;if(rec?.expiresAt>Date.now()&&Array.isArray(rec.rows))out.push(rec);cur.continue();};
   tx.oncomplete=()=>resolve(out);tx.onerror=()=>resolve(out);tx.onabort=()=>resolve(out);
  }catch{resolve([])}
 });
}
function readScopeXmlRows(db,scope,visit){
 const prefix='xmlmeta4|'+scopeKey(scope)+'|';
 return new Promise(resolve=>{
  try{
   const tx=db.transaction(DETAIL_STORE,'readonly');
   const req=tx.objectStore(DETAIL_STORE).openCursor(IDBKeyRange.bound(prefix,prefix+'￿'));
   req.onsuccess=()=>{
    const cur=req.result;if(!cur)return;
    const key=String(cur.primaryKey),parts=key.split('|');
    if(parts.length===11&&parts[10]==='original-xml'){
     const rec=cur.value;
     if(alive(rec)&&hasXml(rec.detail)){
      const [kind,form,khmshdon,khhdon,shdon,nbmst,nmmst]=parts.slice(3,10),head=rec.detail.head||{};
      visit({kind,form,khmshdon,khhdon,shdon,nbmst,nmmst,tdlap:head.nlap||'',nbten:head.nbten||'',nmten:head.nmten||'',
       signedDay:isoDay(head.seller?.time)||isoDay(head.signatureTime)||isoDay(rec.detail?.cloudMeta?.signedDay)||'',
       tgtcthue:head.tgtcthue??null,tgtthue:head.tgtthue??null,tgtttbso:head.tgtttbso??null,
       tthai:Number.isInteger(rec.detail?.cloudMeta?.taxStatus)?rec.detail.cloudMeta.taxStatus:'',
       savedSource:rec.detail?.diagnostics?.xml==='cloud_restored'?'cloud':'xml'});
     }
    }
    cur.continue();
   };
   tx.oncomplete=()=>resolve(true);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);
  }catch{resolve(false)}
 });
}
async function listSavedPeriod(scope,{from,to,kinds,mode='mst',onPartial=null}={}){
 const wanted=[...new Set((kinds||[]).map(String))].filter(k=>k==='purchase'||k==='sold');
 if(!validScope(scope)||!isPeriodDay(from)||!isPeriodDay(to)||from>to||!wanted.length)return null;
 const db=await open();if(!db)return null;
 const byKey=new Map(),known=new Map();let verifiedAt=0,listCount=0,xmlOnlyCount=0,cloudCount=0,undated=0;
 const searches=await readScopeSearches(db,scope);
 // Newest list first: status (tthai) and other list-only fields for XML-only rows.
 for(const rec of searches)for(const row of rec.rows||[]){const key=savedRowKey(row);if(!known.has(key))known.set(key,row);}
 for(const rec of searches){
  const q=rec.query||{};
  if(q.mode!==mode||!isPeriodDay(q.from)||!isPeriodDay(q.to)||q.from>to||q.to<from)continue;
  const qk=new Set(q.kinds||[]);
  if(!wanted.some(k=>qk.has(k)))continue;
  const proof=verifiedTaxListAt(rec);
  if(proof&&q.from<=from&&q.to>=to&&wanted.every(k=>qk.has(k)))verifiedAt=Math.max(verifiedAt,proof);
  const inside=q.from>=from&&q.to<=to;
  for(const row of rec.rows){
   if(!wanted.includes(row?.kind))continue;
   const day=savedRowDay(row);
   if(day?(day<from||day>to):!inside)continue;
   if(!day)undated++;
   const key=savedRowKey(row);
   if(!byKey.has(key)){byKey.set(key,{...row});listCount++;}
   if(byKey.size>=MAX_SEARCH_ROWS)break;
  }
 }
 // Owner 28/11: show rows as they are read (lists first, then XML-only rows in
 // throttled batches) instead of only after the whole scope was scanned.
 const sorted=()=>[...byKey.values()].sort((a,b)=>(savedRowDay(b)||'').localeCompare(savedRowDay(a)||''));
 let lastPartial=0,partialSize=-1;
 const partial=(force=false)=>{
  if(typeof onPartial!=='function'||byKey.size===partialSize)return;
  const now=Date.now();if(!force&&now-lastPartial<250)return;
  lastPartial=now;partialSize=byKey.size;
  try{onPartial({rows:sorted(),listCount,xmlOnlyCount,cloudCount})}catch{}
 };
 partial(true);
 await readScopeXmlRows(db,scope,row=>{
  if(!wanted.includes(row.kind))return;
  const day=savedRowDay(row);if(!day||day<from||day>to)return;
  const key=savedRowKey(row);if(byKey.has(key)){
   const listed=byKey.get(key),placeholder=listed.cloudPlaceholder||listed.taxPlaceholder;
   for(const field of ['nbten','nmten','tdlap','signedDay','tgtcthue','tgtthue','tgtttbso','tthai']){
    const value=row[field];
    if(value!==undefined&&value!==null&&value!==''&&(typeof value!=='number'||Number.isFinite(value))&&
       ((placeholder&&field!=='tthai')||listed[field]===undefined||listed[field]===null||listed[field]===''))listed[field]=value;
   }
   if(placeholder&&!row.nbten)listed.nbten=listed.sellerName||'';
   listed.savedSource=row.savedSource;
   delete listed.cloudPlaceholder;delete listed.taxPlaceholder;delete listed.sellerName;delete listed.xmlMissing;delete listed.xmlFailure;return;
  }
  if(byKey.size>=MAX_SEARCH_ROWS)return;
  const listed=known.get(key);
  // Keep the XML identity/date; take list-only fields (status, processing) from any saved list.
  const merged=listed?{...listed,...row,tthai:(listed.tthai===''||listed.tthai==null)?row.tthai:listed.tthai,ttxly:listed.ttxly,nbten:row.nbten||listed.nbten,
   tgtcthue:row.tgtcthue??listed.tgtcthue,tgtthue:row.tgtthue??listed.tgtthue,tgtttbso:row.tgtttbso??listed.tgtttbso}:row;
  byKey.set(key,merged);xmlOnlyCount++;if(row.savedSource==='cloud')cloudCount++;
  partial();
 });
 const rows=sorted();
 return {rows,listCount,xmlOnlyCount,cloudCount,undated,verifiedAt:verifiedAt||null,
  coverage:verifiedAt&&!xmlOnlyCount?'tax_verified':verifiedAt?'tax_verified_plus_xml':'partial'};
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
 get,getXml,lookupXml,put,saveXml,saveManualXml,putSearch,getSearch,getLatestSearch,listSavedPeriod,savedRowKey,verifiedTaxListAt,getCloudCursor,putCloudCursor,stats,identity,fingerprint,clearForAccount
});
})();
