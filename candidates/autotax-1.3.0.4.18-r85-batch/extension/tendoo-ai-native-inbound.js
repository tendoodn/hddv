/* AutoTax TEST28-R2 - observe only the user's native Tendoo inbound PUT.
 * Never replay the request or store its body. Verify resulting state by GET.
 * User recording 2026-11-21: POST create-stock-in is not completion;
 * subsequent PUT inbound/{poId} with order_status decides draft/import. */
(()=>{'use strict';
const origin='https://apiv3.tendoo.vn/warehouse/v2/purchase-orders/inbound/';
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const seen=new Map();
function before(d){
 try{
  if(d.method!=='PUT'||!Number.isInteger(d.tabId)||d.tabId<0||!d.url.startsWith(origin))return;
  const id=new URL(d.url).pathname.split('/').pop();
  if(!uuid.test(id))return;
  const parts=d.requestBody?.raw||[];
  const total=parts.reduce((n,p)=>n+(p.bytes?.byteLength||0),0);
  if(!total||total>512*1024)return;
  const bytes=new Uint8Array(total);let pos=0;
  for(const part of parts){const piece=new Uint8Array(part.bytes);bytes.set(piece,pos);pos+=piece.byteLength}
  const body=JSON.parse(new TextDecoder().decode(bytes));
  if(String(body.id)!==id||body.option!=='create_po')return;
  const isDraft=body.order_status==='processing'&&body.payment_status==='un_paid';
  const isImport=body.order_status==='completed'&&body.payment_status==='paid';
  if(!isDraft&&!isImport)return;
  seen.set(d.requestId,{tabId:d.tabId,poId:id,intent:isImport?'IMPORT':'DRAFT',at:Date.now()});
  // Do not keep any phone, supplier, invoice, payment or product information.
 }catch{} // A changed Tendoo schema must not block the actual first-party action.
}
async function completed(d){
 const entry=seen.get(d.requestId);if(!entry)return;seen.delete(d.requestId);
 if(d.statusCode!==200||Date.now()-entry.at>2*60*1000)return;
 const storageKey='autotax_ai_ticket_jobs_v1';
 const all=(await chrome.storage.local.get(storageKey))[storageKey]||{};
 const candidates=Object.entries(all).filter(([,j])=>j.tabId===entry.tabId&&j.poId===entry.poId&&
  !['CANCELLED','CANCEL_PENDING','CANCEL_UNVERIFIED','IMPORTED'].includes(j.state));
 if(candidates.length!==1)return;
 const [jobKey,job]=candidates[0];
 const currentUser=(await chrome.storage.local.get('autotax_license_session_v1'))
  .autotax_license_session_v1?.user?.id;
 if(!currentUser||currentUser!==job.userId)return;
 // Record the actual successful native PUT, not a button label / a DOM event.
 const {applied}=await globalThis.AutoTaxAiJournal.update(jobKey,current=>
  current?.userId===currentUser&&current.poId===entry.poId&&current.tabId===entry.tabId&&
  !['CANCEL_PENDING','CANCEL_UNVERIFIED','CANCELLED','IMPORTED'].includes(current.state)?{
   ...current,intent:entry.intent,state:'AWAITING_CONFIRMATION',nativeInboundAt:Date.now(),updatedAt:Date.now()
  }:null);
 if(!applied)return;
 // Verify server-read detail; never treat network HTTP 200 itself as completion.
 await globalThis.AutoTaxTendooDirect.onAction({type:'autotax-ai-order-verify',
  jobKey,userId:job.userId,mst:job.mst},
  {url:chrome.runtime.getURL('index.html')}).catch(()=>{});
}
chrome.webRequest.onBeforeRequest.addListener(before,{urls:[origin+'*']},['requestBody']);
chrome.webRequest.onCompleted.addListener(d=>void completed(d).catch(()=>{}),{urls:[origin+'*']});
chrome.webRequest.onErrorOccurred.addListener(d=>seen.delete(d.requestId),{urls:[origin+'*']});
})();
