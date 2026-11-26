/* Server-authoritative permissions for the integrated portal toolbar. Never expose the AutoTax token to the portal. */
(()=>{'use strict';
 const contract=globalThis.AutoTaxContract;
 const same=(a,b)=>JSON.stringify([a.mst,a.direction,a.form_code,a.series,String(a.invoice_number)])===JSON.stringify([b.mst,b.direction,b.form_code,b.series,String(b.invoice_number)]);
 chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(!['autotax-mini-access','autotax-mini-claim'].includes(msg?.type))return;
  if(sender.id!==chrome.runtime.id||!String(sender.url||'').startsWith('https://hoadondientu.gdt.gov.vn/')||sender.frameId!==0){reply({allowed:false,reason:'Nguồn yêu cầu không hợp lệ.'});return false}
  (async()=>{
   const stored=(await chrome.storage.local.get(contract.auth.sessionKey))[contract.auth.sessionKey];
   if(!stored?.access_token||!stored?.user?.id)return {allowed:false,reason:'Vui lòng đăng nhập AutoTax.'};
   const headers={apikey:contract.supabase.publishableKey,Authorization:'Bearer '+stored.access_token,'Content-Type':'application/json'};
   async function api(path,body){const r=await fetch(contract.supabase.url+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Không xác minh được quyền AutoTax (HTTP '+r.status+').');return await r.json()}
   const [u,rights,tier]=await Promise.all([api('/auth/v1/user'),api('/rest/v1/rpc/autotax_my_entitlements_v118',{}),api('/rest/v1/rpc/autotax_tracuu_access_v1',{})]);
   if(u.id!==stored.user.id||u.app_metadata?.autotax_force_password_change||rights?.allowed!==true||tier?.free_only===true)return {allowed:false,reason:'Tài khoản chưa có gói sử dụng hoặc cần cập nhật mật khẩu.'};
   const mst=String(msg.type==='autotax-mini-access'?msg.mst:msg.item?.mst||'');
   if(!contract.mst.valid(mst))return {allowed:false};
   const [assignments,shares]=await Promise.all([api('/rest/v1/rpc/addon_list_my_mst_assignments',{}),api('/rest/v1/rpc/autotax_share_profiles_v1',{})]);
   const allowed=new Set([...(Array.isArray(assignments)?assignments.filter(x=>x.mst_allowed===true).map(x=>String(x.mst)):[]),...(Array.isArray(rights?.share_mst_allowed)?rights.share_mst_allowed.map(String):[]),...(Array.isArray(shares)?shares.filter(x=>x.shared_readonly===true).map(x=>String(x.mst)):[])]);
   if(!allowed.has(mst))return {allowed:false,reason:'MST chưa được cấp quyền.'};
   const v=await api('/rest/v1/rpc/autotax_verify_session_mst_v118',{p_mst:mst});if(v?.allowed!==true)return {allowed:false,reason:'MST chưa được cấp quyền.'};
   const current=(await chrome.storage.local.get(contract.auth.sessionKey))[contract.auth.sessionKey];if(current?.user?.id!==u.id||current.access_token!==stored.access_token)return {allowed:false};
   if(msg.type==='autotax-mini-access')return {allowed:true};
   const i=msg.item||{};
   if(!contract.mst.valid(i.mst)||!['purchase','sold'].includes(i.direction)||!/^(hddt|mtt):\d{1,3}$/.test(i.form_code)||!/^[A-Za-z0-9]{1,30}$/.test(i.series)||!/^\d{1,20}$/.test(i.invoice_number))return {allowed:false,reason:'Định danh hóa đơn hoặc MST không hợp lệ.'};
   const result=await api('/rest/v1/rpc/autotax_claim_invoice_quota_v118',{p_items:[i]});
   const permitted=(result?.allowed_items||[]).some(x=>same(x,i));if(!permitted)return {allowed:false,reason:'Hóa đơn chưa được cấp quyền hoặc đã hết lượt.'};const after=(await chrome.storage.local.get(contract.auth.sessionKey))[contract.auth.sessionKey];if(after?.user?.id!==u.id||after.access_token!==stored.access_token)return {allowed:false};let hit=null;if(msg.wantPdf&&contract.mst.valid(msg.sellerMst)&&(i.direction!=='sold'||msg.sellerMst===i.mst))hit=await globalThis.AutoTaxIssuerPdfCache?.get({accountId:u.id,ownerMst:i.mst,sellerMst:msg.sellerMst,series:i.series,invoiceNumber:i.invoice_number}).catch(()=>null);return {allowed:true,...(hit?.pdfBase64?{pdfBase64:hit.pdfBase64}:{})};
  })().then(reply,()=>reply({allowed:false,reason:'Không xác minh được quyền AutoTax. Kiểm tra đăng nhập và kết nối.'}));return true;
 });
})();
