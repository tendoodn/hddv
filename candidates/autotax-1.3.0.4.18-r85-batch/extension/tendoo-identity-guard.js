/* AutoTax Tendoo identity boundary, v1.2.4.25.
 * Primary phone is the store-info Số điện thoại* (current_store.store_phone).
 * Account mobile is secondary metadata; account.id + store.id are mandatory identity gates.
 * Persist only user-approved account/store binding in Chrome local storage.
 * Never persist bearer tokens with this binding or send identity data to Supabase.
 */
(() => {
  'use strict';
  const ROOT='autotax_tendoo_identity_binding_v12425_';
  const phone=v=>{
    let value=String(v??'').replace(/\D/g,'');
    if(value.startsWith('84')&&value.length===11)value='0'+value.slice(2);
    return /^0[35789]\d{8}$/.test(value)?value:'';
  };
  const name=v=>String(v??'').normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('vi-VN');
  const scope=(userId,mst)=>{
    const uid=String(userId||'').trim(),tax=String(mst||'').replace(/\D/g,'');
    if(!/^[0-9a-f-]{36}$/i.test(uid)||!/^\d{10,14}$/.test(tax))
      throw Error('Thiếu tài khoản AutoTax hoặc MST đang tra cứu.');
    return ROOT+uid+'_'+tax;
  };
  const extract=payload=>{
    const d=payload?.data,account=d?.account,info=d?.business_info;
    const store=info?.current_store,accountId=String(account?.id||'');
    const storeId=String(store?.id||'');
    const mobile=phone(account?.mobile_number);
    const storePhone=phone(store?.store_phone);
    const storeName=String(store?.store_name||store?.name||'').normalize('NFKC').replace(/\s+/g,' ').trim();
    if(!/^[0-9a-f-]{36}$/i.test(accountId)||
       !/^[0-9a-f-]{36}$/i.test(storeId)||!storePhone)
      throw Error('Tendoo không trả đủ SĐT cửa hàng trong Thông tin cửa hàng hoặc mã tài khoản/cửa hàng.');
    // The staff membership may use a distinct business_id. Do not conflate it
    // with current_store.id. Both are separately checked when available.
    const stores=Array.isArray(info?.list_store)?info.list_store:[];
    const record=stores.find(x=>String(x?.id||'')===storeId);
    const businessId=String(info?.current_role?.business_id||record?.business_id||'');
    return {accountId,storeId,businessId,mobile,storePhone,storeName};
  };
  async function current(userId,mst){
    const key=scope(userId,mst);
    const record=(await chrome.storage.local.get(key))[key];
    return record&&typeof record==='object'?record:null;
  }
  async function save(userId,mst,entered,identity,observedBusinessId='',enteredName=''){
    const typed=phone(entered),typedName=name(enteredName);
    if(!typed||typed!==phone(identity?.storePhone))
      return {ok:false,code:'PHONE_MISMATCH',error:'Thông tin chưa đúng, vui lòng kiểm tra lại'};
    if(!typedName||!name(identity?.storeName)||typedName!==name(identity.storeName))
      return {ok:false,code:'NAME_MISMATCH',error:'Thông tin chưa đúng, vui lòng kiểm tra lại'};
    if(!identity?.accountId||!identity?.storeId)
      return {ok:false,code:'STORE_UNVERIFIED',error:'Chưa xác minh phiên và cửa hàng Tendoo.'};
    const key=scope(userId,mst);
    const record={phone:typed,name:String(identity.storeName).normalize('NFKC').trim(),
      accountId:String(identity.accountId),storeId:String(identity.storeId),
      businessId:String(identity.businessId||''),observedBusinessId:String(observedBusinessId||''),
      savedAt:Date.now()};
    await chrome.storage.local.set({[key]:record});
    return {ok:true,verified:true,storeChanged:false};
  }
  async function verify(userId,mst,identity,observedBusinessId='',candidatePhone='',candidateName=''){
    const record=await current(userId,mst);
    if(!record)
      return {ok:false,code:'NOT_BOUND',error:'Chưa lưu Tên và SĐT Tendoo cho MST này. Vui lòng liên kết trước khi tìm kiếm nhập hàng.'};
    const livePhone=phone(identity?.storePhone),savedPhone=phone(record.phone);
    if(!livePhone||!savedPhone||savedPhone!==livePhone||
       (candidatePhone&&phone(candidatePhone)!==savedPhone))
      return {ok:false,code:'PHONE_MISMATCH',error:'Phiên đăng nhập Tendoo không khớp, vui lòng kiểm tra lại'};
    if(!name(record.name)||name(record.name)!==name(identity?.storeName)||
       (candidateName&&name(candidateName)!==name(record.name)))
      return {ok:false,code:'NAME_MISMATCH',error:'Phiên đăng nhập Tendoo không khớp, vui lòng kiểm tra lại'};
    if(!record.accountId||!record.storeId||
       record.accountId!==String(identity?.accountId||'')||
       record.storeId!==String(identity?.storeId||'')||
       (record.businessId&&record.businessId!==String(identity?.businessId||''))||
       (record.observedBusinessId&&record.observedBusinessId!==String(observedBusinessId||'')))
      return {ok:false,code:'SESSION_MISMATCH',error:'Phiên đăng nhập Tendoo không khớp, vui lòng kiểm tra lại'};
    return {ok:true,verified:true,phone:savedPhone,name:record.name,
      accountId:record.accountId,storeId:record.storeId};
  }
  globalThis.AutoTaxTendooIdentity=Object.freeze({phone,name,scope,extract,current,save,verify});
})();
