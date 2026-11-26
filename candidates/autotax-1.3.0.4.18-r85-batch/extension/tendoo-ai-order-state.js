/* TEST28-R2: server-evidence classification based on Nov 21 user Tendoo JSON.
 * No invoice or payment state is inferred from a click or a URL alone. */
(()=>{'use strict';
 const zero='00000000-0000-0000-0000-000000000000';
 const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
 const text=v=>String(v??'').trim().toLowerCase();
 const ticketStates=['TICKET_CREATED','EXTRACTING','EXTRACTION_UNCERTAIN','TICKET_READY','LINKING_REQUIRED','TICKET_ALL_LINKED'];
 const canOpenTicket=job=>!!job?.ticketId&&!job.poId&&!job.createNhAttempt&&ticketStates.includes(job.state);
 const canResume=job=>!!job?.poId&&!job.apiAttempt&&
  (job.state==='ORDER_READY'||job.state==='AWAITING_CONFIRMATION'&&!job.intent);
 const canCancel=job=>canOpenTicket(job)||!!job?.ticketId&&!job.poId&&job.state==='TICKET_CANCELLED'||
  !!job?.poId&&['IMPORTED','DRAFT_SAVED'].includes(job.state);
 const canStart=job=>!job||job.state==='CANCELLED'||
  job.state==='PNG_REJECTED'&&!job.ticketId&&!job.poId;
 function ticketOrder(detail){
  const ids=[detail?.purchaseOrderId,detail?.poId].filter(Boolean).map(String);
  const code=String(detail?.appVoucherCode||'').trim();
  if(!code||code.length>64||ids.length&&(!uuid.test(ids[0])||ids[0]===zero||
     ids.some(id=>id!==ids[0])))return null;
  return {poId:ids[0]||'',poCode:code};
 }
 function cancellationVerified(job,detail,originalVoucherCancelled){
  if(!['canceled','cancelled'].includes(text(detail?.purchase_order_status||detail?.state)))return false;
  if(originalVoucherCancelled)return true;
  const paid=job.state==='IMPORTED'||job.cancelOriginState==='IMPORTED'||
   job.checkedPayment==='paid'||job.state!=='DRAFT_SAVED'&&job.cancelOriginState!=='DRAFT_SAVED'&&job.intent==='IMPORT';
  return !paid&&['un_paid','unpaid'].includes(text(detail?.payment_status||detail?.payment_state))&&
   Number(detail?.refund_amount??0)===0&&!['refund','refunded'].includes(text(detail?.refund_state));
 }
 function classify(detail,intent){
  if(!detail||typeof detail!=='object')return {state:null,reason:'NO_DETAIL'};
  const status=text(detail.purchase_order_status||detail.state);
  const payment=text(detail.payment_status||detail.payment_state);
  if(['canceled','cancelled','cancel'].includes(status))return {state:null,reason:'CANCEL_REQUIRES_SEPARATE_PAYMENT_CHECK',status,payment};
  const supplier=String(detail.supplier_id||detail.supplier_info?.id||'').trim();
  const supplierName=String(detail.supplier_info?.contact_name||'').trim();
  const persistedSupplier=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(supplier)&&supplier!==zero&&supplierName.length>0;
  const rows=Array.isArray(detail.payments)?detail.payments:[];
  const provenPaid=rows.some(p=>
   p&&typeof p==='object'&&Number(p.amount)>0&&
   /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(p.transaction_id||''))&&
   String(p.transaction_id)!==zero&&
   /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(p.payment_method_id||p.payment_source_id||'')))||
   // Nov 22 first-party GET /purchase-orders/detail exposes top-level
   // transaction_id but *no* `payments` array. Require a nonzero UUID plus
   // BOTH completed and paid statuses; never infer payment from a click.
   (status==='completed'&&payment==='paid'&&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(detail.transaction_id||''))&&
    String(detail.transaction_id)!==zero);
  // Fresh AI create-stock-in is ALSO processing/un_paid, but supplier_id=0000.
  // Only a server-PERSISTED supplier after user/native inbound PUT can prove draft.
  if(intent==='DRAFT'&&status==='processing'&&['un_paid','unpaid'].includes(payment)&&persistedSupplier)
   return {state:'DRAFT_SAVED',reason:'PERSISTED_SUPPLIER_UNPAID',status,payment};
  if(intent==='IMPORT'&&status==='completed'&&payment==='paid'&&persistedSupplier&&provenPaid)
   return {state:'IMPORTED',reason:'COMPLETED_AND_PAID',status,payment};
  return {state:null,reason:'NOT_CONFIRMED',status,payment};
 }
 globalThis.AutoTaxTendooOrderState=Object.freeze({
  classify,canStart,canOpenTicket,canResume,canCancel,ticketOrder,cancellationVerified
 });
})();
