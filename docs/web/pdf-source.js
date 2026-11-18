/* Source PDF only: issuer bytes -> CQT PDF bytes. Never invoke AutoTax XML renderer here. */
(()=>{
'use strict';
const MAX_PDF=12*1024*1024;
const MAX_PAYLOAD=24*1024*1024;
const inFlight=new Map();
const clock=()=>globalThis.performance?.now?.()??Date.now();
const validPdf=bytes=>bytes instanceof Uint8Array&&bytes.byteLength>=5&&
 bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45;
const isSourcePdf=bytes=>validPdf(bytes)&&bytes.byteLength<=MAX_PDF;
const invoiceContext=app=>JSON.stringify([app.getAccount?.()?.id||'',app.getMst?.()||'']);
const bridge=()=>window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;

function lookupFor(row,detail){
 const head=detail?.head||{};
 const base={
  ...window.HDDT.originalLookup(row,head),
  templateCode:head.khmshdon||row.khmshdon,
  date:head.nlap||row.tdlap,
  ngcnhat:head.ngcnhat||head.NgcNhat||row.ngcnhat,
  msttcgp:head.msttcgp||head.MSTTCGP||row.msttcgp,
  providerInvoiceId:head.providerInvoiceId||head.dlhhdon||head.idhhdon||row.providerInvoiceId||'',
  qrCode:head.qrCode||head.qrcode||row.qrCode||''
 };
 return window.AutoTaxIssuerStandalone?.enrich?.(row,detail,base)||base;
}

function taxPdfFromDetail(row,detail){
 if(!detail)return null;
 if(Object.hasOwn(detail,'taxPdf'))return isSourcePdf(detail.taxPdf)?detail.taxPdf:null;
 // Older detail cache entries contain the matched XML and the original ZIP entries.
 if(!detail.xml)return null;
 const xmlCount=Object.keys(detail.files||{}).filter(name=>/\.xml$/i.test(name)).length;
 const bytes=window.HDDT.sourcePdfFromInvoiceFiles?.(detail.files,row,{matchedXml:xmlCount===1});
 return isSourcePdf(bytes)?bytes:null;
}

function directLink(link){
 try{
  const url=new URL(link);
  if(url.protocol==='https:'&&!url.username&&!url.password&&(!url.port||url.port==='443')&&
     window.IssuerPortals?.describe(url.href)&&
     (/\.(?:pdf|zip)$/i.test(url.pathname)||/\/(?:download|export)[^/]*|\/pdf(?:\/|$)|format=(?:pdf|zip)/i.test(url.pathname+url.search)))return url.href;
 }catch{/* Provider registry or an assisted lookup can still be used. */}
 return '';
}

async function readDirect(url,row,lookup){
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),12000);
 try{
  const response=await fetch(url,{credentials:'omit',mode:'cors',redirect:'error',
   signal:controller.signal,cache:'no-store'});
  if(!response.ok)throw Error('HTTP '+response.status+' từ nhà phát hành.');
  if(Number(response.headers.get('content-length'))>MAX_PAYLOAD)
   throw Error('PDF/ZIP vượt 24 MB.');
  let bytes;
  if(response.body){
   const reader=response.body.getReader();
   const parts=[];
   let length=0;
   for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    length+=value.byteLength;
    if(length>MAX_PAYLOAD){await reader.cancel();throw Error('PDF/ZIP vượt 24 MB.')}
    parts.push(value);
   }
   bytes=new Uint8Array(length);
   let offset=0;
   for(const part of parts){bytes.set(part,offset);offset+=part.byteLength}
  }else{
   bytes=new Uint8Array(await response.arrayBuffer());
   if(bytes.byteLength>MAX_PAYLOAD)throw Error('PDF/ZIP vượt 24 MB.');
  }
  if(bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4){
   const result=await window.AutoTaxIssuerArchive.extractPdf(bytes,{
    series:row.khhdon,number:row.shdon,sellerMst:row.nbmst,
    providerInvoiceId:lookup.providerInvoiceId,lookupCode:lookup.code
   });
   bytes=result.pdf;
  }
  if(!isSourcePdf(bytes))throw Error('Nhà phát hành chưa trả về PDF hợp lệ.');
  return bytes;
 }finally{clearTimeout(timeout)}
}

async function resolveInvoice(row,app,context){
 const started=clock(),failures=[];
 let detailMs=0,issuerMs=0,sourceMethod='',sourceHost='';
 const addon=bridge();
 let detail=app.peekDetail?.(row);
 if(detail?.error)detail=null;
 let lookup=lookupFor(row,detail);
 const ensureContext=()=>{
  if(invoiceContext(app)!==context)throw Error('Tài khoản hoặc MST đã thay đổi. Hãy chọn lại hóa đơn.');
 };
 const result=(origin,bytes)=>{ensureContext();return {origin,bytes,lookup,detail,reason:failures.join('; '),
  sourceMethod,sourceHost,
  timings:{detailMs:Math.round(detailMs),issuerMs:Math.round(issuerMs),totalMs:Math.round(clock()-started)}}};
 const trySource=async(label,get)=>{
  ensureContext();
  const start=clock();
  try{
   const bytes=await get();
   return isSourcePdf(bytes)?bytes:null;
  }catch(error){
   failures.push(label+': '+(error.message||String(error)));
   return null;
  }finally{issuerMs+=clock()-start}
 };
 const triedLinks=new Set(),triedStandalone=new Set();
 const tryStandalone=async()=>{
  const api=window.AutoTaxIssuerStandalone;
  const provider=String(lookup.providerId||'');
  if(!api?.fetchOriginal||!['misa','bachkhoa','minvoice'].includes(provider))return null;
  if(provider!=='bachkhoa'&&!lookup.code)return null;
  const key=JSON.stringify([provider,lookup.code,lookup.templateCode,lookup.providerInvoiceId]);
  if(triedStandalone.has(key))return null;
  triedStandalone.add(key);
  const pdf=await trySource('Web độc lập không cần Add-on',()=>api.fetchOriginal(row,app,lookup));
  if(pdf){
   sourceMethod='web-public-issuer-api';
   sourceHost=provider==='misa'?'www.meinvoice.vn':
    provider==='minvoice'?'tracuuhoadon.minvoice.com.vn':'hdbk.pmbk.vn';
  }
  return pdf;
 };
 const tryLink=async()=>{
  const url=directLink(lookup.link);
  if(!url||triedLinks.has(url))return null;
  triedLinks.add(url);
  const pdf=await trySource('Nhà phát hành',()=>readDirect(url,row,lookup));
  if(pdf){sourceMethod='official-direct-url';sourceHost=new URL(url).hostname}
  return pdf;
 };
 const tryProvider=async()=>{
  if(!addon?.matches?.(lookup,row,detail))return null;
  const pdf=await trySource('Add-on',()=>addon.fetchProvider?.(row,app,lookup));
  if(pdf){sourceMethod='addon-issuer-registry';sourceHost='';}
  return pdf;
 };

 // Prefer issuer PDF bytes already verified and captured in this account's
 // Add-on cache. This avoids a redundant network request (up to 12 seconds)
 // when the user has already downloaded the same real invoice.
 // Both cache and direct URL are still classified as publisher originals.
 let bytes=await tryStandalone();
 if(bytes)return result('issuer',bytes);
 if(addon?.matches?.(lookup,row,detail)){
  bytes=await trySource('PDF đã nhận',()=>addon.retrieve?.(row,app));
  if(bytes)sourceMethod='addon-verified-cache';
 }
 if(!bytes)bytes=await tryLink();
 if(bytes)return result('issuer',bytes);

 const lookupBefore=JSON.stringify(lookup);
 const triedProvider=!!(detail||lookup.code||lookup.secretCode||lookup.providerInvoiceId);
 if(triedProvider){
  bytes=await tryProvider();
  if(bytes)return result('issuer',bytes);
 }
 if(!detail){
  ensureContext();
  const detailStart=clock();
  try{detail=await app.fetchDetail(row)}
  catch(error){failures.push('Dữ liệu cổng Thuế: '+(error.message||String(error)))}
  finally{detailMs+=clock()-detailStart}
  ensureContext();
  if(detail)lookup=lookupFor(row,detail);
 }
 bytes=await tryStandalone();
 if(!bytes)bytes=await tryLink();
 if(!bytes&&(!triedProvider||JSON.stringify(lookup)!==lookupBefore))bytes=await tryProvider();
 if(bytes)return result('issuer',bytes);

 const taxPdf=taxPdfFromDetail(row,detail);
 if(isSourcePdf(taxPdf)){
  sourceMethod='cqt-source-pdf-bytes';sourceHost='hoadondientu.gdt.gov.vn';
  return result('tax',taxPdf);
 }
 if(!failures.length)failures.push('Chưa nhận được PDF nhà phát hành hoặc PDF trong dữ liệu cổng Thuế.');
 return result('',null);
}

function resolve(row,app=window.WebInvoiceApp){
 const context=invoiceContext(app);
 const key=JSON.stringify([context,row.kind,row.form,row.nbmst,row.nmmst,
  row.khmshdon,row.khhdon,row.shdon]);
 if(!inFlight.has(key)){
  const pending=resolveInvoice(row,app,context).finally(()=>inFlight.delete(key));
  inFlight.set(key,pending);
 }
 return inFlight.get(key);
}

window.AutoTaxPdfSource=Object.freeze({resolve,lookupFor,validPdf,taxPdfFromDetail});
})();
