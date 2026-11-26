/* AutoTax 1.2.30.4 Candidate — server-authoritative Tendoo feature gate.
 * No local flag, paid button, cached package, or Chrome storage key grants
 * permission. An unavailable RPC denies mutation (fail closed).
 */
(()=>{
'use strict';
const FEATURE='tendoo_import_stock';
const CODES=new Set(['TENDOO365']);
const validMst=mst=>/^(?:\d{10}|\d{12}|\d{13})$/.test(String(mst||''));
const isUUID=x=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(x||''));
async function check(userId,mst){
 const owner=String(userId||''),tax=String(mst||'');
 if(!isUUID(owner)||!validMst(tax))
  return {allowed:false,reason:'Tài khoản AutoTax hoặc MST không hợp lệ.'};
 const store=(globalThis.AutoTaxContract?.auth?.sessionKey)||'autotax_license_session_v1';
 const session=(await chrome.storage.local.get(store))[store];
 if(!session?.access_token||String(session?.user?.id)!==owner)
  return {allowed:false,reason:'Phiên AutoTax không khớp hoặc đã hết hạn.'};
 const url=String(globalThis.AutoTaxContract?.supabase?.url||'');
 const key=String(globalThis.AutoTaxContract?.supabase?.publishableKey||'');
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)||!key)
  return {allowed:false,reason:'Cấu hình Supabase thiếu hoặc không hợp lệ.'};
 let response;
 try{
  response=await fetch(url+'/rest/v1/rpc/autotax_tendoo_entitlement_v125',{
   method:'POST',
   headers:{apikey:key,Authorization:'Bearer '+session.access_token,
    'Content-Type':'application/json'},
   body:JSON.stringify({p_mst:tax}),
   signal:AbortSignal.timeout(9000),
   cache:'no-store'
  });
 }catch{return {allowed:false,reason:'Không kết nối được máy chủ kiểm tra quyền Nhập Tendoo.'}}
 if(!response.ok)
  return {allowed:false,reason:'Máy chủ chưa cấp quyền hoặc RPC xác minh gói Nhập Tendoo chưa sẵn sàng.'};
 let value;
 try{value=await response.json()}catch{return {allowed:false,reason:'Phản hồi quyền Nhập Tendoo không hợp lệ.'}}
 const expires=Date.parse(String(value?.expires_at||''));
 const allowed=value?.allowed===true&&value?.feature===FEATURE&&
  value?.mode==='mst'&&value?.mst===tax&&CODES.has(value?.package_code)&&
  Number.isFinite(expires)&&expires>Date.now()&&value.validity_days===365;
 if(allowed)return {allowed:true,feature:FEATURE,package_code:value.package_code,
  expires_at:value.expires_at};
 // The database returns a structured reason. Never mistake mode/auth/transport
 // failures for "unpaid" and never ask an already entitled user to buy again.
 const reasonCode=String(value?.reason||'unknown');
 const explanations={
  no_package:'MST chưa có gói TENDOO365 còn hiệu lực.',
  mst_mode_required:'Tài khoản đang ở chế độ số Tờ. Hãy chuyển sang Chỉ sử dụng MST.',
  mst_not_authorized:'MST chưa được cấp quyền trong danh sách MST.',
  invalid_scope:'Phiên hoặc MST chưa hợp lệ.'
 };
 return {allowed:false,reason_code:reasonCode,
  reason:explanations[reasonCode]||'Máy chủ chưa xác nhận được quyền TENDOO365.'};
}
async function requirePermission(userId,mst){
 const verdict=await check(userId,mst);
 if(!verdict.allowed)throw Error('GÓI NHẬP TENDOO THEO MST: '+verdict.reason);
 return verdict;
}
globalThis.AutoTaxTendooFeatureGate=Object.freeze({check,requirePermission});
})();
