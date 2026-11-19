/* AutoTax Web ↔ installed Add-on bridge for issuer-origin PDFs.
 * PDF bytes stay on this device: issuer portal -> extension IndexedDB -> Web.
 * The bridge never bypasses CAPTCHA and never uploads invoice bytes to AutoTax.
 */
(()=>{
'use strict';
const ORIGIN='https://tracuuhoadon.top';
const REQUEST='AUTOTAX_VINVOICE_WEB_REQUEST_V1';
const REPLY='AUTOTAX_VINVOICE_WEB_REPLY_V1';
const PING='AUTOTAX_VINVOICE_WEB_PING_V1';
const PONG='AUTOTAX_VINVOICE_WEB_READY_V1';
const OPEN='AUTOTAX_VINVOICE_WEB_OPEN_V1';
const OPENED='AUTOTAX_VINVOICE_WEB_OPENED_V1';
const PANEL_OPEN='AUTOTAX_ISSUER_PANEL_OPEN_V1';
const PANEL_OPENED='AUTOTAX_ISSUER_PANEL_OPENED_V1';
const REGISTRY_DIRECT='AUTOTAX_ISSUER_REGISTRY_WEB_DIRECT_V1';
const REGISTRY_RESULT='AUTOTAX_ISSUER_REGISTRY_WEB_RESULT_V1';
const MISA_DIRECT='AUTOTAX_ISSUER_MISA_WEB_DIRECT_V1';
const MISA_RESULT='AUTOTAX_ISSUER_MISA_WEB_RESULT_V1';
const MISA_NATIVE='AUTOTAX_ISSUER_MISA_WEB_NATIVE_V1';
const MISA_NATIVE_RESULT='AUTOTAX_ISSUER_MISA_WEB_NATIVE_RESULT_V1';
const QUEUE='AUTOTAX_ISSUER_WEB_QUEUE_V1';
const QUEUED='AUTOTAX_ISSUER_WEB_QUEUED_V1';
const MAX=12*1024*1024;
// Public manifest key -> deterministic extension ID, no private signing key.
// Chrome's externally_connectable provides an origin-restricted direct channel.
const EXTENSION_ID='mkiaplokedmdchiblhfgjgopbfnibhij';
function directExternal(message,timeout=8500){
 return new Promise(resolve=>{
  if(location.origin!==ORIGIN||!globalThis.chrome?.runtime?.sendMessage)return resolve(null);
  let done=false;
  const timer=setTimeout(()=>finish(null),timeout);
  function finish(result){if(done)return;done=true;clearTimeout(timer);resolve(result||null)}
  try{
   chrome.runtime.sendMessage(EXTENSION_ID,message,response=>{
    if(chrome.runtime.lastError)return finish(null);
    finish(response);
   });
  }catch{finish(null)}
 });
}
let availability={value:null,at:0},probePending=null;
const id=()=>crypto.randomUUID();
const clean=v=>String(v??'').replace(/\D/g,'');
const validPdf=b=>b?.length>=5&&b[0]===37&&b[1]===80&&b[2]===68&&b[3]===70&&b[4]===45;
function matches(lookup,row){
 // The installed Add-on carries the complete supplied provider registry:
 // 226 TVAN and 1279 seller mappings. A first-party invoice with seller
 // MST and invoice number may be matched locally even without a known URL.
 if(/^(?:\d{10}|\d{12}|\d{13})$/.test(clean(row?.nbmst))&&
    String(row?.shdon??'').trim())return true;
 try{return !!window.IssuerPortals?.describe(String(lookup?.link||''))}catch{return false}
}
function exchange(source,expected,request,timeout){
 return new Promise(resolve=>{
  if(location.origin!==ORIGIN)return resolve(null);
  const timeoutId=setTimeout(()=>{removeEventListener('message',listen);resolve(null)},timeout);
  function listen(event){
   if(event.source!==window||event.origin!==ORIGIN||
      event.data?.source!==expected||event.data?.requestId!==request.requestId)return;
   clearTimeout(timeoutId);removeEventListener('message',listen);resolve(event.data);
  }
  addEventListener('message',listen);
  postMessage({source,...request},ORIGIN);
 });
}
function hasAddon(force=false){
 if(!force&&availability.value!==null&&
    Date.now()-availability.at<(availability.value?10000:5000))return Promise.resolve(availability.value);
 if(!probePending){
  probePending=(async()=>{
   const direct=await directExternal({type:'autotax-issuer-external-ping'},2400);
   const current=String(window.WebInvoiceApp?.getAccount?.()?.id||'');
   // Installed/connected is not synonymous with signed in to the same
   // AutoTax account. Source requests validate the account separately.
   if(direct?.ok)return true;
   const probe=await exchange(PING,PONG,{requestId:id()},2000);
   return probe?.ok===true;
  })().then(value=>{
   availability={value,at:Date.now()};return value;
  }).finally(()=>{probePending=null});
 }
 return probePending;
}
function decodePdf(result){
 const base64=result?.pdfBase64;
 if(!result?.ok||typeof base64!=='string'||base64.length>Math.ceil(MAX/3)*4)return null;
 try{
  let bytes;
  if(typeof Uint8Array.fromBase64==='function')bytes=Uint8Array.fromBase64(base64);
  else {
   const decoded=atob(base64);
   bytes=new Uint8Array(decoded.length);
   for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i);
  }
  return bytes.length<=MAX&&validPdf(bytes)?bytes:null;
 }catch{return null}
}
async function retrieve(row,app=window.WebInvoiceApp,lookup={}){
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.());
 const sellerMst=clean(row?.nbmst);
 const invoiceNumber=String(row?.shdon??'').trim();
 const series=String(row?.khhdon||'').trim();
 if(!/^[0-9a-f-]{36}$/i.test(accountId)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||!invoiceNumber||!await hasAddon())return null;
 const scope={accountId,ownerMst,sellerMst,invoiceNumber,series,
  lookupCode:String(lookup?.code||lookup?.secretCode||'').slice(0,150),
  providerId:String(lookup?.providerId||'').toLowerCase().slice(0,40)};
 const external=await directExternal({
  type:'autotax-issuer-external-get',...scope,retrieveOnly:true
 },6500);
 if(external?.found){
  const file=decodePdf(external);
  if(file)return file;
 }
 const response=await exchange(REQUEST,REPLY,{
  requestId:id(),...scope
 },7500);
 const result=response?.result;
 return result?.found?decodePdf(result):null;
}
async function openPortal(row,app=window.WebInvoiceApp,lookup={}){
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.());
 const sellerMst=clean(row?.nbmst);
 const invoiceNumber=String(row?.shdon??'').trim();
 const link=String(lookup?.link||'').trim(),code=String(lookup?.code||'').trim();
 if(!/^[0-9a-f-]{36}$/i.test(accountId)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||
    !invoiceNumber||code.length>300)
  return {ok:false,error:'Thiếu định danh tài khoản/MST/số hóa đơn hợp lệ.'};
 if(!await hasAddon(true))return {ok:false,error:'Chưa phát hiện AutoTax Add-on trong trình duyệt này.'};
 // The worker verifies official URL allowlists and resolves a missing
 // issuer portal from signed invoice metadata and the source registry.
 const response=await exchange(OPEN,OPENED,{
  requestId:id(),accountId,ownerMst,sellerMst,
  buyerMst:clean(row?.nmmst),invoiceNumber,series:String(row?.khhdon||''),
  link,code,secretCode:String(lookup?.secretCode||'').slice(0,150),
  providerId:String(lookup?.providerId||'').slice(0,60),
  documentId:String(lookup?.documentId||'').slice(0,160),
  qrCode:String(lookup?.qrCode||'').slice(0,750),
  date:String(lookup?.date||row?.tdlap||'').slice(0,40),
  templateCode:String(lookup?.templateCode||row?.khmshdon||'').slice(0,80),
  ngcnhat:String(lookup?.ngcnhat||'').slice(0,120),
  msttcgp:String(lookup?.msttcgp||'').slice(0,20),
  providerInvoiceId:String(lookup?.providerInvoiceId||'').slice(0,180),
  providerName:String(lookup?.providerName||'').slice(0,100)
 },15000);
 return response?.result||{ok:false,error:'Không nhận được phản hồi từ Add-on.'};
}
async function fetchProvider(row,app=window.WebInvoiceApp,lookup={}){
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.()),sellerMst=clean(row?.nbmst);
 const invoiceNumber=String(row?.shdon??'').trim();
 if(!/^[0-9a-f-]{36}$/i.test(accountId)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||
    !invoiceNumber||!await hasAddon())return null;
 const request={
  requestId:id(),accountId,ownerMst,sellerMst,
  buyerMst:clean(row?.nmmst),invoiceNumber,
  series:String(row?.khhdon||'').slice(0,60),
  link:String(lookup.link||'').slice(0,2048),
  code:String(lookup.code||lookup.secretCode||'').slice(0,300),
  secretCode:String(lookup.secretCode||'').slice(0,150),
  providerName:String(lookup.name||lookup.providerName||'').slice(0,100),
  providerId:String(lookup.providerId||'').slice(0,60),
  documentId:String(lookup.documentId||'').slice(0,160),
  templateCode:String(lookup.templateCode||row?.khmshdon||'').slice(0,80),
  date:String(lookup.date||row?.tdlap||'').slice(0,40),
  ngcnhat:String(lookup.ngcnhat||row?.ngcnhat||'').slice(0,120),
  msttcgp:String(lookup.msttcgp||row?.msttcgp||'').slice(0,20),
  providerInvoiceId:String(lookup.providerInvoiceId||'').slice(0,180),
  qrCode:String(lookup.qrCode||'').slice(0,750)
 };
 // Same-origin MISA recovery can need one bounded issuer-page navigation
 // after a 20s worker fetch; do not time out the Web bridge first and
 // incorrectly switch to PDF dựng while an original is still being fetched.
 const response=await exchange(REGISTRY_DIRECT,REGISTRY_RESULT,request,58000);
 if(response?.result?.ok===false)
  throw Error(String(response.result.error||'Cổng nhà phát hành cần mã tra cứu hoặc CAPTCHA.').slice(0,260));
 return decodePdf(response?.result);
}
async function fetchMisa(row,app=window.WebInvoiceApp,code=''){
 if(!await hasAddon()||!/^[A-Z0-9_-]{6,64}$/i.test(String(code||'')))return null;
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.()),sellerMst=clean(row?.nbmst);
 const invoiceNumber=String(row?.shdon??'').trim();
 if(!/^[0-9a-f-]{36}$/i.test(accountId)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||!invoiceNumber)return null;
 const external=await directExternal({
  type:'autotax-issuer-external-get',accountId,ownerMst,sellerMst,
  invoiceNumber,series:String(row?.khhdon||''),
  code:String(code).trim(),providerId:'misa',retrieveOnly:false
 },50000);
 if(external?.found){
  const file=decodePdf(external);
  if(file)return file;
 }
 const response=await exchange(MISA_DIRECT,MISA_RESULT,{
  requestId:id(),accountId,ownerMst,sellerMst,invoiceNumber,
  series:String(row?.khhdon||''),code:String(code).trim()
 },58000);
 if(response?.result?.ok===false)
  throw Error(String(response.result.error||'MISA chưa trả PDF nguồn.').slice(0,260));
 return decodePdf(response?.result);
}
// The Web PDF-goc button opens Chrome's AutoTax Side Panel through a
// content-script click gesture. Queue this EXACT invoice without opening an
// extra issuer portal or PDF viewer. The panel controls any CAPTCHA fallback.
async function queueInvoice(row,app=window.WebInvoiceApp,lookup={}){
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.()),sellerMst=clean(row?.nbmst);
 const invoiceNumber=String(row?.shdon??'').trim();
 const series=String(row?.khhdon||'').trim();
 if(!/^[0-9a-f-]{36}$/i.test(accountId)||
   !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
   !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||
   !invoiceNumber)
  return {ok:false,error:'Thiếu tài khoản, MST người bán hoặc số hóa đơn.'};
 if(!await hasAddon(true))
  return {ok:false,unavailable:true,error:'Không phát hiện AutoTax Add-on trong trình duyệt Chrome hiện tại.'};
 // Prefer worker's origin-restricted direct queue: Web postMessage can
 // be absent even while the Add-on itself successfully downloads originals.
 const payload={
  accountId,ownerMst,sellerMst,invoiceNumber,series,
  buyerMst:clean(row?.nmmst),
  code:String(lookup.code||lookup.secretCode||'').slice(0,120),
  secretCode:String(lookup.secretCode||'').slice(0,150),
  link:String(lookup.link||'').slice(0,2048),
  providerId:String(lookup.providerId||'').slice(0,60),
  providerName:String(lookup.name||lookup.providerName||'').slice(0,100),
  providerInvoiceId:String(lookup.providerInvoiceId||'').slice(0,180),
  documentId:String(lookup.documentId||'').slice(0,160),
  qrCode:String(lookup.qrCode||'').slice(0,750),
  templateCode:String(lookup.templateCode||row.khmshdon||'').slice(0,80)
 };
 const external=await directExternal({
  type:'autotax-issuer-external-queue',...payload
 },12000);
 if(external?.ok)return external;
 const response=await exchange(QUEUE,QUEUED,{
  requestId:id(),accountId,ownerMst,sellerMst,
  buyerMst:clean(row?.nmmst),invoiceNumber,series,
  code:String(lookup.code||lookup.secretCode||'').slice(0,300),
  secretCode:String(lookup.secretCode||'').slice(0,150),
  link:String(lookup.link||'').slice(0,2048),
  providerId:String(lookup.providerId||'').slice(0,60),
  providerName:String(lookup.name||lookup.providerName||'').slice(0,100),
  providerInvoiceId:String(lookup.providerInvoiceId||'').slice(0,180),
  templateCode:String(lookup.templateCode||row.khmshdon||'').slice(0,80),
  documentId:String(lookup.documentId||'').slice(0,160),
  qrCode:String(lookup.qrCode||'').slice(0,750),
  date:String(lookup.date||row.tdlap||'').slice(0,40),
  ngcnhat:String(lookup.ngcnhat||row.ngcnhat||'').slice(0,120),
  msttcgp:String(lookup.msttcgp||'').slice(0,20)
 },15000);
 return response?.result||{ok:false,error:'Add-on chưa xác nhận hàng chờ PDF gốc.'};
}
async function openPanel(row,app=window.WebInvoiceApp,lookup={}){
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.()),sellerMst=clean(row?.nbmst);
 const series=String(row?.khhdon||'').trim(),
  invoiceNumber=String(row?.shdon??'').trim();
 if(!/^[0-9a-f-]{36}$/i.test(accountId)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||
    !series||!invoiceNumber)
  return {ok:false,error:'Thiếu tài khoản/MST/định danh hóa đơn.'};
 // Invoked immediately on the user's PDF button click. The direct worker
 // attempts Side Panel first, falling back to an Add-on tab if rejected.
 // Older installations may expose only the first-party content-script
 // channel. Falling back to it avoids a dead PDF Gốc button on the Web.
 const payload={
  type:'autotax-issuer-external-panel',
  accountId,ownerMst,sellerMst,series,invoiceNumber,
  code:String(lookup.code||lookup.secretCode||'').slice(0,120),
  secretCode:String(lookup.secretCode||'').slice(0,150),
  link:String(lookup.link||'').slice(0,2048),
  providerId:String(lookup.providerId||'').slice(0,60),
  providerName:String(lookup.name||lookup.providerName||'').slice(0,120),
  providerInvoiceId:String(lookup.providerInvoiceId||'').slice(0,180),
  documentId:String(lookup.documentId||'').slice(0,160),
  qrCode:String(lookup.qrCode||'').slice(0,750),
  buyerMst:clean(row?.nmmst),templateCode:String(lookup.templateCode||'')
 };
 const direct=await directExternal(payload,6000);
 if(direct)return direct;
 const fallback=await exchange(PANEL_OPEN,PANEL_OPENED,{
  ...payload,requestId:id()
 },2500);
 return fallback?.result||{ok:false,unavailable:true,
  error:'Không phát hiện cầu nối Add-on trên Chrome này. Web vẫn có thể tải PDF trực tiếp.'};
}
// Called only from a user click on the Web/Lite PDF-goc download control.
// The native Chrome route is the hd goc.zip fallback: it saves a file, but
// it DOES NOT return the file's bytes or claim a verified PDF SHA-256.
async function downloadMisaNative(row,app=window.WebInvoiceApp,lookup={}){
 const code=String(lookup.code||'').trim();
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.()),sellerMst=clean(row?.nbmst);
 const number=String(row?.shdon??'').trim(),series=String(row?.khhdon||'').trim();
 if(!/^[A-Z0-9_-]{6,64}$/i.test(code)||
    !/^[0-9a-f-]{36}$/i.test(accountId)||
    !/^(?:\\d{10}|\\d{12}|\\d{13})$/.test(ownerMst)||
    !/^(?:\\d{10}|\\d{12}|\\d{13})$/.test(sellerMst)||
    !number||number.length>40||series.length>60)
  return {ok:false,error:'Thiếu định danh hoặc mã tra cứu MISA hợp lệ.'};
 if(!await hasAddon(true))return {ok:false,unavailable:true,
  error:'Không có AutoTax Add-on trên thiết bị này. Hãy dùng cổng nhà phát hành.'};
 const response=await exchange(MISA_NATIVE,MISA_NATIVE_RESULT,{
  requestId:id(),accountId,ownerMst,sellerMst,invoiceNumber:number,series,code
 },35000);
 const result=response?.result;
 if(!result)return {ok:false,error:'Không có phản hồi xác nhận tải PDF từ Add-on.'};
 return result?.ok&&result?.downloadedViaChrome?
   {ok:true,downloadedViaChrome:true,bytes:Number(result.bytes||0),filename:String(result.filename||''),
    verifiedBytes:false}:
   {ok:false,error:String(result.error||'MISA chưa trả PDF tải được.').slice(0,280)};
}
const api=Object.freeze({matches,retrieve,hasAddon,openPanel,openPortal,queueInvoice,fetchProvider,fetchMisa,downloadMisaNative});
window.AutoTaxIssuerBridge=api;
window.AutoTaxVinvoiceBridge=api;
})();