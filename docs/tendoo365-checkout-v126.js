/* AutoTax TENDOO365 production checkout: validated orders and MST-bound entitlements. */
(()=>{
'use strict';
if(window.__AutoTaxTendooCheckoutV126)return;
window.__AutoTaxTendooCheckoutV126=true;
const client=window.AutoTaxSharedClient,root=document.getElementById('tendoo365SaleContainer');
if(!client||!root)return;
const factory=window.AutoTaxPackageCard;
if(!factory)return;
const allowedMst=s=>/^(?:\d{10}|\d{12}|\d{13})$/.test(String(s||''));
const money=n=>Number(n).toLocaleString('vi-VN')+'đ';
const {price,note,button}=factory({card:root,title:'TENDOO365 · Đồng bộ nhập kho Tendoo',description:'Gói theo MST, thời hạn 365 ngày. Chỉ được cấp quyền sau khi máy chủ xác minh thanh toán.',price:'Đang đọc giá…',note:'Đang kiểm tra điều kiện mở bán…',label:'Chưa mở thanh toán',disabled:true});
const chooseDialog=document.getElementById('tendoo365MstDialog');
const select=document.getElementById('tendoo365CheckoutMst');
const buy=document.getElementById('tendoo365ChooseBuy');
const chooseStatus=document.getElementById('tendoo365ChooseStatus');
let active=false,busy=false,generation=0,paymentEpoch=0,timer=null,checkNow=null;

// Use the ONE shared QR dialog created by customer.js.
// Only the TENDOO365 order and MST handling differ; presentation stays identical.
const dialog=document.getElementById('paymentArea');
if(!dialog||!dialog.querySelector('#paymentQr'))return;
const payment=Object.fromEntries(Array.from(dialog.querySelectorAll('[id]'),field=>[field.id,field]));
const ownsDialog=()=>dialog.dataset.atCheckoutOwner==='tendoo365';
const {paymentInfo:info,paymentQr:qr,paymentQrLoading:qrLoading,paymentCouponCode:couponInput,
 applyPaymentCoupon:couponApply,paymentCouponStatus:couponStatus,paymentCountdown:countdown,
 checkPaymentBtn:check,downloadPaymentQr:download,paymentActionStatus:actionStatus}=payment;
const countdownRow=countdown.closest('[role="timer"]');

const validPlan=x=>x?.code==='TENDOO365'&&x.feature==='tendoo_import_stock'&&
 x.validity_days===365&&Number.isSafeInteger(x.price_vnd)&&
 x.price_vnd>=1000&&x.price_vnd<=100000000;
async function catalog(){
 const {data,error}=await client.rpc('autotax_tendoo_catalog_v126');
 if(error||!validPlan(data))throw Error('Chưa xác minh được bảng giá TENDOO365.');
 return data;
}
function cancelTimer(){
 clearInterval(timer);timer=null;checkNow=null;
}
// The shared AutoTax checkout owns QR rendering and fallback behavior.
const {qrFallbackLink,hideQrFallback,saveQrImage}=window.AutoTaxSharedQr||{};
if(!qrFallbackLink||!hideQrFallback||!saveQrImage)return;
function hideQr(){
 qr.onload=null;qr.onerror=null;qr.removeAttribute('src');qr.hidden=true;hideQrFallback(qr);
 download.disabled=true;qrLoading.hidden=true;
}
function showActionStatus(message=''){
 actionStatus.textContent=message;actionStatus.hidden=!message;
}
function close(){
 if(!ownsDialog())return;
 ++paymentEpoch;cancelTimer();hideQr();
 if(dialog.open)dialog.close();dialog.hidden=true;
 delete dialog.dataset.atCheckoutOwner;
}
async function refresh(){
 const i=++generation;
 try{
  const {data:{session}}=await client.auth.getSession();
  if(i!==generation)return;
  const nextOwner=session?.user?.id||'';
  if(catalogOwner&&catalogOwner!==nextOwner)return;
  catalogOwner=nextOwner;
  root.hidden=!session;
  if(!session){active=false;chooseDialog.close();if(ownsDialog()&&dialog.open)close();return}
  const data=await catalog();if(i!==generation)return;
  price.textContent=money(data.price_vnd)+' / 365 ngày';
  active=data.active===true;
  note.textContent=active?'Đang mở bán TENDOO365. Chỉ thanh toán theo QR được máy chủ xác nhận; quyền nhập hàng tính riêng theo MST.':
   'Gói TENDOO365 hiện tạm dừng mở bán.';
  button.textContent=active?'Mua TENDOO365':'Chưa mở thanh toán';
  button.disabled=!active||busy;
  catalogExpiresAt=Date.now()+30000;
 }catch(error){if(i===generation){active=false;button.disabled=true;note.textContent=error.message}}
}
async function open(){
 if(!active||busy||chooseDialog.open||dialog.open)return;
 select.replaceChildren();buy.disabled=true;
 chooseStatus.textContent='Đang tải MST đã liên kết…';
 chooseDialog.showModal();
 try{
  const {data,error}=await client.rpc('addon_list_my_mst_assignments');
  if(error||!Array.isArray(data))throw Error('Không tải được hồ sơ MST.');
  const msts=[...new Set(data.map(x=>String(x.mst||'').replace(/\D/g,'')).filter(allowedMst))];
  if(!msts.length)throw Error('Chưa có hồ sơ MST. Hãy thêm MST trong Thông tin tài khoản.');
  const empty=elem('option','Chọn MST cần mua gói');empty.value='';
  select.replaceChildren(empty);
  for(const mst of msts){const option=elem('option',mst);option.value=mst;select.append(option)}
  select.value='';buy.disabled=true;chooseStatus.textContent='';
 }catch(error){chooseStatus.textContent=error.message;buy.disabled=true}
}
const orderErrors={
 mst_mode_required:'Hãy chuyển Chế độ sử dụng sang MST rồi tạo đơn lại.',
 mst_not_authorized:'MST chưa liên kết với tài khoản AutoTax này.',
 tendoo_sale_not_ready:'Gói TENDOO365 tạm dừng bán; không chuyển tiền.',
 sepay_channel_disabled:'Kênh thanh toán chưa sẵn sàng; không chuyển tiền.',
 invalid_checkout_scope:'Dữ liệu MST chưa hợp lệ.',
 coupon_invalid_or_expired:'Mã giảm giá không hợp lệ hoặc đã hết hạn.',
 coupon_limit_reached:'Mã giảm giá đã hết lượt sử dụng.',
 coupon_amount_not_eligible:'Mã không áp dụng được cho giá trị gói này.',
 coupon_already_redeemed_for_mst:'Mã miễn phí này đã sử dụng cho MST.',
 old_order_not_replaceable:'Đơn QR cũ không thể thay thế.',
 login_required:'Phiên AutoTax không hợp lệ. Vui lòng đăng nhập lại.',
 authentication_required:'Phiên AutoTax không hợp lệ. Vui lòng đăng nhập lại.',
 tendoo_checkout_unavailable:'Máy chủ TENDOO365 chưa xử lý được đơn. Không chuyển tiền.',
 server_not_configured:'Kênh thanh toán TENDOO365 chưa cấu hình. Không chuyển tiền.'
};
async function describeOrderError(data,error){
 let reason=String(data?.error||'');
 if(typeof error?.context?.json==='function'){
  try{reason=String((await error.context.json())?.error||reason)}catch{}
 }
 const code=/^[a-z_]{3,48}$/.test(reason)?reason:'unknown';
  return orderErrors[reason]||('Máy chủ chưa xác nhận đơn ('+code+'). Không chuyển tiền.');
}
function stopPaymentControls(){
 cancelTimer();hideQr();showActionStatus();
 countdownRow.hidden=true;check.disabled=true;
 couponInput.disabled=true;couponApply.disabled=true;
}
async function checkout(mst,coupon,replacing=false){
 if(busy||!active||!allowedMst(mst))return;
 busy=true;
 const consentEpoch=paymentEpoch;
 let consent;
 try{consent=await window.AutoTaxRequestCheckoutConsent?.(['TENDOO365 · 365 ngày','MST '+mst,price.textContent,coupon?'Áp dụng mã '+coupon:replacing?'Bỏ mã giảm giá':''].filter(Boolean).join('\n'),catalogOwner)}catch{}
 finally{busy=false}
 if(!consent||!ownsDialog()||!dialog.open||paymentEpoch!==consentEpoch||select.value!==mst||!active){if(!replacing&&ownsDialog()&&paymentEpoch===consentEpoch)close();return;}
 const epoch=++paymentEpoch;
 let redemptionRecorded=false;
 const isCurrent=()=>ownsDialog()&&dialog.open&&epoch===paymentEpoch;
 busy=true;button.disabled=true;cancelTimer();hideQr();showActionStatus();
 countdownRow.hidden=true;check.disabled=true;couponStatus.textContent='';
 couponInput.disabled=true;couponApply.disabled=true;
 info.textContent='Đang yêu cầu đơn hàng có giá và MST do máy chủ xác minh…';
 qrLoading.textContent='Đang tải ảnh QR thanh toán…';qrLoading.hidden=false;
 try{
  const plan=await catalog();
  if(!isCurrent())return;
  if(plan.active!==true)throw Error('Gói đang tạm đóng; không tạo đơn, không chuyển tiền.');
  // Supply the actual session access token, not the SDK default apikey.
  const body={mst,...(coupon?{coupon_code:coupon}:{})};
  const sendCheckout=async(forceRefresh=false)=>{
    let auth=forceRefresh?await client.auth.refreshSession():await client.auth.getSession();
    if(!forceRefresh&&(auth.error||!auth.data?.session?.access_token))
      auth=await client.auth.refreshSession();
    const session=auth.data?.session;
    if(auth.error||session?.user?.id!==consent.owner||!session?.access_token||!isCurrent())
      throw Error('Phiên hoặc yêu cầu AutoTax đã thay đổi. Vui lòng chọn mua lại.');
    const endpoint=String(client.supabaseUrl||'https://lggtdlxztweyyzdcjkbg.supabase.co')
      .replace(/\/$/,'')+'/functions/v1/autotax-tendoo-checkout-v126';
    const response=await fetch(endpoint,{
      method:'POST',cache:'no-store',
      headers:{apikey:String(client.supabaseKey||window.AutoTaxContract?.supabase?.publishableKey||'sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn'),
        Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
      body:JSON.stringify(body)
    });
    return {response,data:await response.json().catch(()=>({}))};
  };
  let reply=await sendCheckout();
  if(!isCurrent())return;
  // HTTP 401 means no order was created; never retry other failure codes.
  if(reply.response.status===401)reply=await sendCheckout(true);
  if(!isCurrent())return;
  const {response,data}=reply;
  if(response.status===401)throw Error('Phiên AutoTax bị máy chủ từ chối (401). Vui lòng đăng nhập lại.');
  if(!response.ok||data?.success!==true||data.mst!==mst)
    throw Error(await describeOrderError(data,{context:{json:async()=>data}}));
  if(data.auto_activated===true){
   if(!coupon||data.coupon_code!==coupon||data.amount_vnd!==0||
      !/^[0-9a-f-]{36}$/i.test(String(data.entitlement_id||'')))
    throw Error('Máy chủ chưa xác nhận cấp gói bằng mã giảm giá.');
   redemptionRecorded=true;
   stopPaymentControls();
   const {data:grant,error:grantErr}=await client.rpc('autotax_tendoo_entitlement_v125',{p_mst:mst});
   if(!isCurrent())return;
   if(grantErr||grant?.allowed!==true||grant.mst!==mst)
    throw Error('Đơn miễn phí đã ghi nhận, đang chờ xác minh quyền. Không áp mã lần nữa.');
   couponStatus.textContent='✓ Đã áp dụng '+coupon+' · giảm '+money(data.discount_amount_vnd)+'.';
   info.textContent='✓ TENDOO365 đã kích hoạt miễn phí cho MST '+mst+
     (grant.expires_at?' · Hết hạn '+new Date(grant.expires_at).toLocaleDateString('vi-VN'):'')+'.';
   return;
  }
  const payinfo=data.payment||{};
  const expires=Date.parse(payinfo.expires_at),orderId=data.order_id;
  if(!/^[0-9a-f-]{36}$/i.test(String(orderId||''))||
     !/^[A-Z0-9]{2,16}$/.test(String(payinfo.bank_code||''))||
     !/^[0-9]{6,25}$/.test(String(payinfo.bank_account||''))||
     !/^TDO[0-9A-F]{14}$/.test(String(payinfo.transfer_content||''))||
     !Number.isSafeInteger(Number(payinfo.amount_vnd))||
     Number(payinfo.amount_vnd)<1000||Number(payinfo.amount_vnd)>100000000||
     !(expires>Date.now()))
   throw Error('Dữ liệu thanh toán không hợp lệ, không hiện QR.');
  const url=new URL('https://img.vietqr.io/image/'+payinfo.bank_code+'-'+payinfo.bank_account+'-compact2.png');
  url.searchParams.set('amount',String(payinfo.amount_vnd));
  url.searchParams.set('addInfo',payinfo.transfer_content);
  url.searchParams.set('accountName',String(payinfo.account_name||'').slice(0,100));
  couponStatus.textContent=data.coupon_code?
   'Đã áp dụng mã '+data.coupon_code+' · giảm '+money(data.discount_amount_vnd)+'.':'';
  info.textContent=money(payinfo.amount_vnd)+' · '+(payinfo.bank_name||payinfo.bank_code)+
   ' · '+String(payinfo.account_name||'')+' · MST '+mst+' · Nội dung: '+payinfo.transfer_content;
  qr.onload=()=>{
   if(!isCurrent())return;
   qrLoading.hidden=true;qr.hidden=false;hideQrFallback(qr);
   download.disabled=false;
  };
  qr.onerror=()=>{
   if(!isCurrent())return;
   qrLoading.textContent='Ảnh QR không tải được; dùng thông tin chuyển khoản đã xác nhận hoặc mở ảnh gốc.';
   qrFallbackLink(qr,url.href);
  };
  qr.decoding='async';qr.loading='eager';qr.fetchPriority='high';qr.src=url.toString();
  countdownRow.hidden=false;check.disabled=false;couponInput.disabled=false;couponApply.disabled=false;
  let checking=false,expired=false,paid=false;
  checkNow=async(manual=false)=>{
   if(!isCurrent()||checking)return;
   checking=true;
   try{
    const {data:row,error:err}=await client.from('autotax_tendoo_orders_v125')
     .select('status').eq('id',orderId).maybeSingle();
    if(!isCurrent())return;
    if(err)throw err;
    if(row?.status==='paid'){
     paid=true;stopPaymentControls();
     info.textContent='Đã xác nhận thanh toán. Đang kiểm tra quyền nhập hàng cho MST '+mst+'…';
     const {data:grant,error:grantError}=await client.rpc('autotax_tendoo_entitlement_v125',{p_mst:mst});
     if(!isCurrent())return;
     if(!grantError&&grant?.allowed===true&&grant.mst===mst){
      info.textContent='✓ Thanh toán thành công. TENDOO365 đã kích hoạt cho MST '+mst+
       (grant.expires_at?' · Hạn đến '+new Date(grant.expires_at).toLocaleDateString('vi-VN'):'')+'.';
     }else if(grant?.reason==='mst_mode_required'){
      info.textContent='Đơn đã thanh toán. Chuyển sang chế độ sử dụng MST để kiểm tra quyền nhập hàng. Không chuyển tiền lần nữa.';
     }else{
      info.textContent='Đã xác nhận thanh toán nhưng quyền MST chưa xác minh được. Không chuyển tiền lần nữa; liên hệ hỗ trợ để đối soát.';
     }
     void refresh();
    }else if(['cancelled','failed','refunded'].includes(row?.status)){
     stopPaymentControls();info.textContent='Đơn không còn hiệu lực.';
    }else if(manual){
     showActionStatus(expired?'QR đã hết hạn, chưa ghi nhận thanh toán.':'Đơn hàng đang chờ ngân hàng xác nhận.');
    }
   }catch{
    if(!isCurrent())return;
    if(paid)info.textContent='Đã xác nhận thanh toán. Chưa đọc được quyền MST; không chuyển tiền lần nữa.';
    else if(manual)showActionStatus('Không kiểm tra được thanh toán. Vui lòng thử lại.');
   }finally{checking=false}
  };
  let ticks=0;
  function tick(){
   const remaining=Math.max(0,Math.ceil((expires-Date.now())/1000));
   countdown.textContent=String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0');
   if(!remaining&&!expired){
    expired=true;hideQr();
    info.textContent='QR đã hết hạn. Nếu đã chuyển khoản, hệ thống tiếp tục kiểm tra.';
   }
   if(++ticks%(expired?30:8)===0)void checkNow?.();
  }
  tick();timer=setInterval(tick,1000);
 }catch(error){
  if(isCurrent()){
   hideQr();info.textContent=error.message;
   if(coupon&&!redemptionRecorded){couponInput.disabled=false;couponApply.disabled=false}
  }
 }finally{busy=false;button.disabled=!active}
}
button.addEventListener('click',()=>void open());
select.addEventListener('change',()=>{buy.disabled=!allowedMst(select.value)});
buy.addEventListener('click',()=>{
 if(buy.disabled||!allowedMst(select.value))return;
 chooseDialog.close();
 dialog.dataset.atCheckoutOwner='tendoo365';
 couponInput.value='';couponStatus.textContent='';showActionStatus();
 countdownRow.hidden=true;hideQr();check.disabled=true;
 payment.paymentHeading.textContent='Thanh toán chuyển khoản';
 info.textContent='Đang xác minh đơn TENDOO365 cho MST '+select.value+'…';
 dialog.hidden=false;dialog.showModal();
 void checkout(select.value,'');
});
couponApply.addEventListener('click',()=>{
 if(!ownsDialog())return;
 const coupon=couponInput.value.trim().toUpperCase();
 if(coupon&&!/^[A-Z0-9_-]{3,32}$/.test(coupon)){
  couponStatus.textContent='Mã giảm giá không hợp lệ.';return;
 }
 void checkout(select.value,coupon,true);
});
check.addEventListener('click',()=>{if(ownsDialog())void checkNow?.(true)});
payment.closePaymentBtn.addEventListener('click',()=>{if(ownsDialog())close()});
dialog.addEventListener('autotax:close-shared-checkout',close);
// Shared checkout already owns the cancel event.
download.addEventListener('click',async()=>{
 if(!ownsDialog()||qr.hidden||!qr.src)return;
 const src=qr.src,mst=select.value;
 download.disabled=true;
 try{
  await saveQrImage(qr,'QR_TENDOO365_'+mst+'.png');
 }catch{
  if(dialog.open&&qr.src===src){
   showActionStatus('Ảnh QR đã mở ở tab mới. Nếu trình duyệt chặn tải, hãy chọn Lưu ảnh.');
   window.open(src,'_blank','noopener,noreferrer');
  }
 }finally{download.disabled=qr.hidden}
});
let catalogOwner='',catalogScheduled=false,catalogFlight=null,catalogExpiresAt=0;
function ensureCatalog(){
 if(catalogFlight)return catalogFlight;
 if(Date.now()<catalogExpiresAt)return Promise.resolve();
 const flight=refresh();catalogFlight=flight;
 void flight.finally(()=>{if(catalogFlight===flight)catalogFlight=null;});
 return flight;
}
function scheduleCatalog(){
 if(catalogScheduled||document.documentElement.dataset.atEmbeddedPanel!=='account')return;
 catalogScheduled=true;
 queueMicrotask(()=>{
  catalogScheduled=false;
  void ensureCatalog();
 });
}
window.AutoTaxLoadTendooCatalog=ensureCatalog;
document.dispatchEvent(new Event('autotax:tendoo-catalog-loader'));
client.auth.onAuthStateChange((event,session)=>{
 const next=session?.user?.id||'';
 if(event==='SIGNED_OUT'||(next&&next!==catalogOwner)){
  ++generation;catalogFlight=null;catalogOwner=next;catalogExpiresAt=0;
  active=false;button.disabled=true;
  if(chooseDialog.open)chooseDialog.close();
  if(ownsDialog())close();
  scheduleCatalog();
 }
});
document.addEventListener('autotax:account-panel-change',event=>{if(event.detail?.panel==='account')scheduleCatalog();});
scheduleCatalog();
})();
