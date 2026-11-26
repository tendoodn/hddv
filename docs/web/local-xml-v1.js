/* Shared AutoTax local XML backend. Original bytes only, no passwords or PDF.
 * Origin Private File System (OPFS). Legacy IndexedDB is a migration source only.
 * Browser origins remain isolated: desktop Web must use the authenticated Add-on bridge.
 */
(()=>{'use strict';
 const MAX=5*1024*1024,ROOT='autotax-xml-v1';
 const text=v=>String(v??'').trim(),mst=v=>text(v).replace(/-/g,''),num=v=>text(v).replace(/^0+(?=\d)/,'');
 const validMst=v=>/^(?:\d{10}|\d{12}|\d{13})$/.test(v);
 const uuid=v=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
 function identity(scope,row){
  const userId=text(scope?.userId).toLowerCase(),owner=mst(scope?.mst),kind=text(row?.kind),form=text(row?.form);
  const sample=num(row?.khmshdon),series=text(row?.khhdon).toUpperCase(),number=num(row?.shdon);
  const seller=mst(row?.nbmst)||(kind==='sold'?owner:''),buyer=mst(row?.nmmst)||(kind==='purchase'?owner:'');
  if(!uuid(userId)||!validMst(owner)||!['purchase','sold'].includes(kind)||!['hddt','mtt'].includes(form)||
     !/^\d{1,3}$/.test(sample)||!/^[A-Z0-9]{1,30}$/.test(series)||!/^\d{1,20}$/.test(number)||
     !validMst(seller)||(buyer&&!validMst(buyer))||(kind==='purchase'?buyer!==owner:seller!==owner))return null;
  return {userId,mst:owner,kind,form,sample,series,number,seller,buyer};
 }
 const encode=b=>{let out='';for(let i=0;i<b.length;i+=32768)out+=String.fromCharCode(...b.subarray(i,i+32768));return btoa(out);};
 function decode(s){if(typeof s!=='string'||!s.length||s.length>Math.ceil(MAX/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))throw Error('invalid_xml_encoding');const b=Uint8Array.from(atob(s),c=>c.charCodeAt(0));if(!b.length||b.length>MAX)throw Error('invalid_xml_size');return b;}
 const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 const key=async i=>hash(new TextEncoder().encode(JSON.stringify(i)));
 function xmlText(b){let enc='utf-8';if(b[0]===255&&b[1]===254)enc='utf-16le';else if(b[0]===254&&b[1]===255)enc='utf-16be';else{const m=/^\s*<\?xml[^>]*encoding=["']([^"']+)["']/i.exec(new TextDecoder('ascii').decode(b.subarray(0,180)));if(m&&/^(?:utf-8|utf8|utf-16(?:le|be)?|windows-1258|iso-8859-1)$/i.test(m[1]))enc=m[1].replace(/^utf8$/i,'utf-8');}return new TextDecoder(enc,{fatal:true}).decode(b);}
 function parse(scope,row,b){
  const i=identity(scope,row);if(!i||!(b instanceof Uint8Array)||!b.length||b.length>MAX||!globalThis.HDDT?.invoiceFromXml)return null;
  try{const xml=xmlText(b);if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml))return null;const parsed=globalThis.HDDT.invoiceFromXml(xml),h=parsed.head;
   if(!h||num(h.shdon)!==i.number||num(h.khmshdon)!==i.sample||text(h.khhdon).toUpperCase()!==i.series||mst(h.nbmst)!==i.seller||
     (i.buyer&&mst(h.nmmst)!==i.buyer))return null;
   return {...parsed,source:'xml',xml:b,files:{'invoice.xml':b}};
  }catch{return null;}
 }
 async function location(scope,row){const i=identity(scope,row);if(!i||!navigator.storage?.getDirectory)throw Error('local_xml_unavailable');const top=await navigator.storage.getDirectory();const root=await top.getDirectoryHandle(ROOT,{create:true});const user=await root.getDirectoryHandle(i.userId,{create:true});const dir=await user.getDirectoryHandle(i.mst,{create:true});return {dir,name:(await key(i))+'.xml'};}
 async function readFile(dir,name){try{const f=await (await dir.getFileHandle(name)).getFile();if(!f.size||f.size>MAX)throw Error('invalid_xml_size');return new Uint8Array(await f.arrayBuffer());}catch(e){if(e?.name==='NotFoundError')return null;throw e;}}
 async function read(scope,row){const {dir,name}=await location(scope,row);return readFile(dir,name);}
 async function write(scope,row,b){
  if(!(b instanceof Uint8Array)||!b.length||b.length>MAX)throw Error('invalid_xml_size');
  const {dir,name}=await location(scope,row);if(!navigator.locks)throw Error('local_xml_lock_unavailable');
  return navigator.locks.request(ROOT+':'+identity(scope,row).userId,{mode:'shared'},()=>navigator.locks.request(ROOT+':'+name,async()=>{const expected=await hash(b),existing=await readFile(dir,name);
   if(existing){if(await hash(existing)!==expected)return {ok:false,conflict:true};return {ok:true,sha256:expected,existing:true};}
   const file=await dir.getFileHandle(name,{create:true}),out=await file.createWritable();
   try{await out.write(b);await out.close();}catch(e){try{await out.abort()}catch{}try{await dir.removeEntry(name)}catch{}throw e;}
   const verified=await readFile(dir,name);if(!verified||await hash(verified)!==expected)throw Error('local_xml_write_unverified');
   return {ok:true,sha256:expected,existing:false};
  }));
 }
 // Explicit scoped cleanup; no global origin erase and no credential data.
 async function clear(userId,ownerMst=''){
  userId=text(userId).toLowerCase();ownerMst=mst(ownerMst);
  if(!uuid(userId)||(ownerMst&&!validMst(ownerMst))||!navigator.storage?.getDirectory)throw Error('invalid_clear_scope');
  if(!navigator.locks)throw Error('local_xml_lock_unavailable');
  return navigator.locks.request(ROOT+':'+userId,async()=>{
  const root=await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT,{create:true});
  try{
   if(!ownerMst){await root.removeEntry(userId,{recursive:true});return true;}
   const user=await root.getDirectoryHandle(userId);await user.removeEntry(ownerMst,{recursive:true});return true;
  }catch(e){if(e?.name==='NotFoundError')return true;throw e;}
  });
 }
 // The official desktop Web asks the installed Add-on to use the same file
 // store. A phone/standalone browser without that Add-on uses its own OPFS.
 const EXT_ID='mkiaplokedmdchiblhfgjgopbfnibhij';
 let unavailableUntil=0;
 const isWeb=()=>globalThis.location?.origin==='https://tracuuhoadon.top';
 async function remote(op,scope,row,b){
  if(!isWeb()||!globalThis.chrome?.runtime?.sendMessage||Date.now()<unavailableUntil)return null;
  const client=globalThis.AutoTaxSharedClient;if(!client?.auth?.getSession)return null;
  const get=async()=>{const {data,error}=await client.auth.getSession();if(error)throw Error('local_xml_auth_unavailable');return data?.session;};
  const before=await get();if(before?.user?.id!==scope?.userId||!before.access_token)throw Error('local_xml_account_changed');
  const result=await new Promise(resolve=>{
   let finished=false;const finish=v=>{if(!finished){finished=true;clearTimeout(timer);resolve(v);}};
   const timer=setTimeout(()=>finish({ok:false,error:'local_xml_timeout'}),15000);
   try{chrome.runtime.sendMessage(EXT_ID,{type:'autotax-local-xml-external-v1',op,scope,row,webToken:before.access_token,...(b?{xmlBase64:encode(b)}:{})},r=>{
    if(chrome.runtime.lastError){unavailableUntil=Date.now()+10000;finish(null);}else finish(r||null);
   });}catch{unavailableUntil=Date.now()+10000;finish(null);}
  });
  const after=await get();if(after?.user?.id!==scope.userId||after.access_token!==before.access_token)throw Error('local_xml_account_changed');
  return result;
 }
 async function preferredRead(scope,row){
  if(!identity(scope,row))return null;
  const response=await remote('get',scope,row);
  if(response?.ok&&response.found){const b=decode(response.xmlBase64);if(await hash(b)!==response.sha256||!parse(scope,row,b))throw Error('local_xml_identity_mismatch');return b;}
  const b=await read(scope,row);
  if(b&&parse(scope,row,b)&&response?.ok&&!response.found){try{await remote('put',scope,row,b);}catch{}}
  return b;
 }
 async function preferredWrite(scope,row,b){
  if(!parse(scope,row,b))return {ok:false};
  const response=await remote('put',scope,row,b);
  if(response?.ok){if(response.sha256!==await hash(b))throw Error('local_xml_write_unverified');return response;}
  if(response?.conflict)return response;
  return write(scope,row,b);
 }
 async function preferredClear(userId,ownerMst){
  // This is an explicit per-MST user action only. Never erase another account.
  if(isWeb()&&ownerMst){const result=await remote('clear',{userId,mst:ownerMst});if(result&&!result.ok)throw Error('Không xác nhận được xóa XML kho Add-on.');}
  return clear(userId,ownerMst);
 }
 globalThis.AutoTaxLocalXml=Object.freeze({MAX,identity,parse,read,write,clear,encode,decode,hash,preferredRead,preferredWrite,preferredClear});
})();
