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
const MISA_DIRECT='AUTOTAX_ISSUER_MISA_WEB_DIRECT_V1';
const MISA_RESULT='AUTOTAX_ISSUER_MISA_WEB_RESULT_V1';
const MAX=12*1024*1024;
let availability={value:null,at:0};
const id=()=>crypto.randomUUID();
const clean=v=>String(v??'').replace(/\D/g,'');
const validPdf=b=>b?.length>=5&&b[0]===37&&b[1]===80&&b[2]===68&&b[3]===70&&b[4]===45;
function matches(lookup,row,detail){
 try{if(window.IssuerPortals?.describe(String(lookup?.link||'')))return true}catch{}
 return /viettel|s[ -]?invoice|misa|meinvoice/i.test(String(lookup?.name||''))||
  String(detail?.head?.msttcgp||row?.msttcgp||'')==='0100109106';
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
async function hasAddon(){
 if(availability.value!==null&&Date.now()-availability.at<(availability.value?10000:2500))return availability.value;
 const probe=await exchange(PING,PONG,{requestId:id()},2000);
 availability={value:probe?.ok===true,at:Date.now()};
 return availability.value;
}
async function retrieve(row,app=window.WebInvoiceApp){
 if(!await hasAddon())return null;
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.());
 const sellerMst=clean(row?.nbmst);
 const invoiceNumber=String(row?.shdon??'').trim();
 const series=String(row?.khhdon||'').trim();
 if(!/^[0-9a-f-]{36}$/i.test(accountId)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||!invoiceNumber)return null;
 const response=await exchange(REQUEST,REPLY,{
  requestId:id(),accountId,ownerMst,sellerMst,invoiceNumber,series
 },7500);
 const result=response?.result;
 if(!result?.ok||!result.found||typeof result.pdfBase64!=='string'||
    result.pdfBase64.length>Math.ceil(MAX/3)*4+16)return null;
 const decoded=atob(result.pdfBase64);
 if(decoded.length>MAX)return null;
 const bytes=Uint8Array.from(decoded,c=>c.charCodeAt(0));
 return validPdf(bytes)?bytes:null;
}
async function openPortal(row,app=window.WebInvoiceApp,lookup={}){
 if(!await hasAddon())return {ok:false,error:'Chưa phát hiện AutoTax Add-on trong trình duyệt này.'};
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.());
 const sellerMst=clean(row?.nbmst);
 const invoiceNumber=String(row?.shdon??'').trim();
 const link=String(lookup?.link||'').trim(),code=String(lookup?.code||'').trim();
 const provider=window.IssuerPortals?.describe(link);
 if(!/^[0-9a-f-]{36}$/i.test(accountId)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||
    !invoiceNumber||!link||(!code&&provider?.id!=='vnpt'))
  return {ok:false,error:'Hóa đơn thiếu MST, liên kết hoặc mã tra cứu nhà phát hành.'};
 if(!provider)
  return {ok:false,error:'Cổng nhà phát hành chưa thuộc danh mục được hỗ trợ.'};
 const response=await exchange(OPEN,OPENED,{
  requestId:id(),accountId,ownerMst,sellerMst,
  buyerMst:clean(row?.nmmst),invoiceNumber,series:String(row?.khhdon||''),
  link,code
 },15000);
 return response?.result||{ok:false,error:'Không nhận được phản hồi từ Add-on.'};
}
async function fetchMisa(row,app=window.WebInvoiceApp,code=''){
 if(!await hasAddon()||!/^[A-Z0-9_-]{6,64}$/i.test(String(code||'')))return null;
 const accountId=String(app?.getAccount?.()?.id||'');
 const ownerMst=clean(app?.getMst?.()),sellerMst=clean(row?.nbmst);
 const invoiceNumber=String(row?.shdon??'').trim();
 if(!/^[0-9a-f-]{36}$/i.test(accountId)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||!invoiceNumber)return null;
 const response=await exchange(MISA_DIRECT,MISA_RESULT,{
  requestId:id(),accountId,ownerMst,sellerMst,invoiceNumber,
  series:String(row?.khhdon||''),code:String(code).trim()
 },20000);
 const result=response?.result;
 if(!result?.ok||typeof result.pdfBase64!=='string'||
    result.pdfBase64.length>Math.ceil(MAX/3)*4+16)return null;
 const decoded=atob(result.pdfBase64);
 if(decoded.length>MAX)return null;
 const bytes=Uint8Array.from(decoded,c=>c.charCodeAt(0));
 return validPdf(bytes)?bytes:null;
}
const api=Object.freeze({matches,retrieve,hasAddon,openPortal,fetchMisa});
window.AutoTaxIssuerBridge=api;
window.AutoTaxVinvoiceBridge=api;
})();