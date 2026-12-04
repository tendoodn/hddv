/* AutoTax V3.2 customer portal. Shares the same Supabase Auth + RPCs as the Chrome extension. */
"use strict";
// The workspace owns the session and the Add-on relay.
const client=window.AutoTaxSharedClient;
if(client)(()=>{
const AUTOTAX_RUNTIME_CONTRACT=window.AutoTaxContract;
const BASE=AUTOTAX_RUNTIME_CONTRACT?.supabase.url||"https://lggtdlxztweyyzdcjkbg.supabase.co";
const PUBLIC_KEY=AUTOTAX_RUNTIME_CONTRACT?.supabase.publishableKey||"sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn";
window.AutoTaxSharedMstVault?.setAuthProvider(async()=>{
 const {data:{session}}=await client.auth.getSession();
 return {userId:session?.user?.id,token:session?.access_token};
});
const $=id=>document.getElementById(id);
$("paymentArea").append($("paymentCheckoutLayout").content.cloneNode(true));
const vnDate=value=>value?new Date(value).toLocaleDateString("vi-VN"):"—";
const vnMoney=value=>Number(value||0).toLocaleString("vi-VN")+" đ";
const mstExpiryText=mst=>mst?.nearest_expiry?
  ("MST cá nhân: "+Number(mst.expiring_quantity||0)+" MST hết hạn gần nhất vào "+vnDate(mst.nearest_expiry)+
   " · Hạn xa nhất: "+vnDate(mst.farthest_expiry)):
  "MST cá nhân: hiện chưa có gói MST còn hiệu lực.";
const DUP_EMAIL="Email đã tồn tại.";
const accountFlow=window.AutoTaxAccountFlow;
let state=null,ordersWatch=null,paymentCloseTimer=null,checking=false;
let paymentSuccessTimer=null,paymentSuccessTick=null;
function closePaymentSuccess(){if(paymentSuccessTimer)clearTimeout(paymentSuccessTimer);if(paymentSuccessTick)clearInterval(paymentSuccessTick);paymentSuccessTimer=null;paymentSuccessTick=null;const d=$('paymentSuccessDialog');if(d?.open)d.close();}
function showPaymentSuccess(){const d=$('paymentSuccessDialog');if(!d)return;closePaymentSuccess();d.showModal();const until=Date.now()+5000;const label=$('paymentSuccessAutoClose');const tick=()=>{if(label)label.textContent='Tự đóng sau '+Math.max(0,Math.ceil((until-Date.now())/1000))+' giây';};tick();paymentSuccessTick=setInterval(tick,500);paymentSuccessTimer=setTimeout(closePaymentSuccess,5000);}

let lastQuotaSnapshot='',quotaProbeBusy=false;
// Compare only entitlement facts, never volatile auth refresh timestamps.
function entitlementSnapshot(license){
 if(!license)return '';
 const keys=['mode','usage_mode','active_mode','selected_mode','allowed',
  'packages','can_reread_charged_invoices','share_profiles',// A leader can swap/revoke shared MST rights without changing quota totals.
  // Entitlement snapshots must detect that permission change and refresh UI.
  'trial_used','trial_expires_at','ever_had_package'];
 return JSON.stringify(keys.map(key=>license[key]??null));
}
let adminRoleCheckedUser='',adminRoleCheckedAt=0,adminRoleRequest=0;
const EXTENSION_FOLDER_URL='https://drive.google.com/drive/folders/1q8l5pDqb0UzxFF2ma7Nm6KQyGX9UB0WF';
async function refreshExtensionDownloadLink(){
 const a=$('extensionDownloadBtn');if(!a)return;
 a.href=EXTENSION_FOLDER_URL;a.target='_blank';a.rel='noopener noreferrer';
 a.removeAttribute('aria-disabled');a.textContent='Tải Extension Chrome';
}
function setAdminVisibility(show){
 for(const id of ['adminLink','adminFooterLink']){
  const el=$(id);if(el)el.hidden=!show;
 }
}
async function refreshAdminVisibility(userId){
 if(!userId){adminRoleCheckedUser='';adminRoleCheckedAt=0;++adminRoleRequest;setAdminVisibility(false);return}
 if(adminRoleCheckedUser===userId&&Date.now()-adminRoleCheckedAt<60000)return;
 setAdminVisibility(false);
 const request=++adminRoleRequest;
 adminRoleCheckedUser=userId;
 try{
  const {data,error}=await client.rpc('addon_is_admin');
  if(request!==adminRoleRequest)return;
  const {data:{session}}=await client.auth.getSession();
  if(request!==adminRoleRequest||session?.user?.id!==userId)return;
  setAdminVisibility(!error&&data===true);
  adminRoleCheckedAt=Date.now();
 }catch(error){if(request===adminRoleRequest){setAdminVisibility(false);adminRoleCheckedAt=0;console.warn('Không xác minh được quyền admin:',error.message)}}
}
let paymentCountdownTimer=null,paymentChannel=null,paymentOrder=null;
let paymentCreating=false,paymentRequestEpoch=0;
let paymentStatusPromise=null,postExpiryTimer=null;
const uniqueSharedMsts=license=>[...new Map((Array.isArray(license?.share_profiles)?license.share_profiles:[]).filter(p=>p.shared_readonly===true&&p.mst).map(p=>[String(p.mst),p])).values()];
const displayMstCapacity=license=>{
 const own=Math.max(0,Number(license?.packages?.mst?.active_quantity)||0),shared=uniqueSharedMsts(license).length;
 return {own,shared,total:own+shared,label:(own+shared).toLocaleString('vi-VN')+' MST'+(shared?' ('+own+' cá nhân + '+shared+' chia sẻ)':'')};
};
function showMessage(text,bad=false,target="accountMessage"){
 const el=$(target);el.textContent=text;el.hidden=!text;el.classList.toggle("error",bad);
}
function isPendingV32Backend(error){
 const message=String(error?.message||error||"");
 return String(error?.code||"")==="PGRST202" ||
   /could not find the function|schema cache|function .* does not exist/i.test(message);
}
function prettyError(error){
 const code=String(error?.code||"");
 const msg=String(error?.message||error||"Không xác định");
 const known={
  trial_email_already_used:"Email này đã sử dụng quyền dùng thử. Vui lòng mua gói để tiếp tục.",
  trial_mst_already_used:"MST này đã từng dùng thử ở tài khoản khác. Bạn có thể mua gói để sử dụng.",
  existing_package_account_not_eligible_for_trial:"Tài khoản này đã từng nhận gói, không thể đăng ký dùng thử.",
  mst_capacity_reached:"Bạn đã hết hạn mức. Vui lòng chọn gói phù hợp",
  mst_not_whitelisted:"MST này chưa được cấp quyền tra cứu bằng gói MST. Hãy tick chọn rồi bấm Cấp quyền ở danh sách hồ sơ.",
  mst_profile_not_saved:"Có MST chưa được lưu trong hồ sơ. Vui lòng thêm hồ sơ trước khi cấp quyền.",
  mst_unlink_requires_active_package:"Gói MST đã hết hạn, chỉ admin mới có quyền gỡ MST.",
  trial_mst_not_reserved:"MST chưa được đăng ký dùng thử hợp lệ.",
  invoice_mode_not_selected:"Vui lòng chọn chế độ sử dụng hóa đơn.",
  invalid_mst:"MST phải có 10, 12 hoặc 13 chữ số (chi nhánh dạng 10-001)."
 };
 return known[code]||known[msg]||accountFlow.message(error);
}
const isAuthSessionError=error=>/Auth session missing|JWT expired|Invalid Refresh Token|refresh token not found/i.test(String(error?.message||error||''));
async function rpc(name,args={}){
 let {data,error}=await client.rpc(name,args);
 if(error&&isAuthSessionError(error)){
  // Check the browser session first; retry a protected RPC only once.
  const current=await client.auth.getSession();
  if(current.error||!current.data?.session)throw Error('Phiên đăng nhập AutoTax đã hết hạn. Vui lòng đăng nhập lại.');
  const refreshed=await client.auth.refreshSession();
  if(refreshed.error||!refreshed.data?.session)throw Error('Phiên đăng nhập AutoTax đã hết hạn. Vui lòng đăng nhập lại.');
  ({data,error}=await client.rpc(name,args));
 }
 if(error)throw error;
 return data;
}
function addText(node,tag,value,className=""){
 const element=document.createElement(tag);
 element.textContent=value??"";
 if(className)element.className=className;
 node.append(element);
 return element;
}
function setBusy(id,flag){$(id).disabled=!!flag}
function qrFallbackLink(image,url){
 let link=image.nextElementSibling;
 if(!link?.classList?.contains('at-qr-fallback')){
  link=document.createElement('a');link.className='at-qr-fallback';
  link.rel='noopener noreferrer';link.target='_blank';
  link.textContent='Mở mã QR trong tab mới';
  image.after(link);
 }
 try{
  const parsed=new URL(url);
  if(parsed.protocol!=='https:'||parsed.hostname!=='img.vietqr.io')throw Error('invalid_qr_host');
  link.href=parsed.href;link.hidden=false;
 }catch{link.removeAttribute('href');link.hidden=true}
}
function hideQrFallback(image){
 const link=image.nextElementSibling;
 if(link?.classList?.contains('at-qr-fallback'))link.hidden=true;
}
// One provider-independent QR image service for every AutoTax checkout.
async function saveQrImage(image,filename){
 const src=image?.src;
 if(!src||image.hidden)throw Error('Không có ảnh QR hợp lệ để tải.');
 const url=new URL(src);
 if(url.protocol!=='https:'||url.hostname!=='img.vietqr.io')
  throw Error('Nguồn QR không hợp lệ.');
 const res=await fetch(url.href,{mode:'cors',cache:'no-store'});
 if(!res.ok)throw Error('Không tải được ảnh QR.');
 const blob=await res.blob();
 if(!blob.type.startsWith('image/'))throw Error('Máy chủ không trả ảnh.');
 const objectUrl=URL.createObjectURL(blob);
 try{
  const link=document.createElement('a');link.href=objectUrl;link.download=filename;
  document.body.append(link);link.click();link.remove();
 }finally{setTimeout(()=>URL.revokeObjectURL(objectUrl),15000)}
}
window.AutoTaxSharedQr=Object.freeze({qrFallbackLink,hideQrFallback,saveQrImage});
function showPaymentActionStatus(message=""){
 const status=$("paymentActionStatus");
 status.textContent=message;status.hidden=!message;
}
function closePayment(){
 const ownerPopup=$("paymentArea");
 if(ownerPopup?.dataset.atCheckoutOwner==='tendoo365')
  ownerPopup.dispatchEvent(new Event('autotax:close-shared-checkout'));
 ++paymentRequestEpoch;
 $("paymentQrLoading").hidden=true;
 $("paymentCountdown").closest('[role="timer"]').hidden=true;
 const qr=$("paymentQr");qr.onload=null;qr.onerror=null;qr.hidden=true;hideQrFallback(qr);
 $("downloadPaymentQr").disabled=true;
 $("checkPaymentBtn").disabled=true;
 $("paymentCouponStatus").textContent="";
 showPaymentActionStatus();
 if(ordersWatch)clearInterval(ordersWatch);
 if(paymentCloseTimer)clearTimeout(paymentCloseTimer);
 if(paymentCountdownTimer)clearInterval(paymentCountdownTimer);
 if(postExpiryTimer)clearTimeout(postExpiryTimer);
 if(paymentChannel){void client.removeChannel(paymentChannel);paymentChannel=null}
 ordersWatch=null;paymentCloseTimer=null;paymentCountdownTimer=null;postExpiryTimer=null;
 paymentOrder=null;
 const popup=$("paymentArea");
 if(popup.open)popup.close();
 popup.hidden=true;
 delete popup.dataset.atCheckoutOwner;
 $("paymentQr").removeAttribute("src");
 $("paymentCouponCode").disabled=false;
 $("applyPaymentCoupon").disabled=false;
}
async function refresh(){
 if(checking)return;
 checking=true;
 const dashboard=$('dashboard'),waiting=$('accountSessionPending');
 if(dashboard.hidden){
  waiting.textContent='Đang tải thiết lập tài khoản…';
  waiting.hidden=false;
 }
 try{
  if(window.AutoTaxAuthBridgeReady)await window.AutoTaxAuthBridgeReady.catch(()=>{});
  const initial=await client.auth.getSession();
  if(initial.error)throw initial.error;
  let session=initial.data.session;
  if(!session)return;
  // A refresh already completed in the workspace can replace the credential
  // while this request is pending. Verify that newer credential at most once.
  let proof;
  for(let attempt=0;attempt<2;attempt++){
   proof=await window.AutoTaxFreshLogin.verify(session);
   const current=await client.auth.getSession();
   if(current.error)throw current.error;
   const latest=current.data.session;
   if(latest?.user?.id!==session.user.id)return;
   if(latest.access_token===session.access_token)break;
   if(attempt===1)return;
   session=latest;
  }
  const {data:userResult,error:userError}=proof;
  if(userError)throw userError;
  if(session.user.email){try{localStorage.setItem('autotax_recent_email',session.user.email)}catch{}}
  if(!userResult?.user)throw Error('Chưa xác minh được tài khoản. Vui lòng thử lại.');
  if(userResult.user.id!==session.user.id)throw Error('Tài khoản đã thay đổi trong lúc đồng bộ. Vui lòng tải lại thông tin.');
  const forceChange=!!(userResult?.user||session?.user)?.app_metadata?.autotax_force_password_change;
  $('dashboard').classList.toggle('autotax-force-password',forceChange);
  preparePackageView(session.user.id);
  dashboard.hidden=false;waiting.hidden=true;
  const forceDialog=$('forcedPasswordDialog');
  if(forceChange){
   $('passwordPanel').hidden=true;
   if(!forceDialog.open){
    $('forcedPasswordNew').value='';
    $('forcedPasswordConfirm').value='';
    $('forcedPasswordError').hidden=true;
    forceDialog.showModal();
   }
  }else if(forceDialog.open)forceDialog.close();
  void refreshAdminVisibility(session.user.id);
  void refreshExtensionDownloadLink();
  $("userEmail").textContent=session.user.email||"";
  if(document.documentElement.dataset.atEmbeddedPanel!=='account')return;
  // The server-side entitlements RPC already persists an automatic mode
  // switch in addon_usage_modes. Calling set_usage_mode and re-fetching here
  // added two sequential network round trips on EVERY login or account refresh.
  const entitlement=await rpc("autotax_my_entitlements_v118");
  const latest=await client.auth.getSession();
  if(latest.error)throw latest.error;
  if(latest.data.session?.user?.id!==session.user.id)return;
  const license=entitlement;
  const modeChoice=accountFlow.quotaModes(license);
  const hasInvoice=Number(license.packages?.invoice?.purchased||0)>0||
    modeChoice.invoiceUsable||!!license.can_reread_charged_invoices;
  const hasMst=modeChoice.mstUsable;
  const canInvoice=modeChoice.invoiceUsable;
  const canMst=modeChoice.mstUsable;
  state=license;
  const invoice=license.packages?.invoice||{};
  const mst=license.packages?.mst||{};
  const shareProfiles=uniqueSharedMsts(license);
  const invRemaining=Number(invoice.remaining||0);
  const invTotal=Number(invoice.purchased||0);
  const mstCapacity=Number(mst.active_quantity||0);
  const selected=modeChoice.selected;
  $("licenseTitle").textContent=selected==="invoice"&&invRemaining===0&&license.can_reread_charged_invoices?
    "Hết lượt mới · được đọc lại hóa đơn cũ":license.allowed?"":
    shareProfiles.length?"Đã nhận MST chia sẻ":"Chưa có gói hiệu lực";
  $("licenseTitle").hidden=!!license.allowed&&!(selected==="invoice"&&invRemaining===0&&license.can_reread_charged_invoices);
  $("invoiceBalance").textContent=invRemaining.toLocaleString("vi-VN")+" / "+invTotal.toLocaleString("vi-VN");
  $("mstCapacity").textContent=displayMstCapacity(license).label;
  $("mstExpiry").textContent=mstExpiryText(mst);
  $("rereadNote").hidden=!license.can_reread_charged_invoices;
  const modeCounts={invoice:Number(invoice.remaining||0),mst:Number(mst.active_quantity||0)+shareProfiles.length};
  const spendableInvoice=modeCounts.invoice>0,spendableMst=modeCounts.mst>0;
  const selectedCard=$(selected==='invoice'?'invoicePlanCard':'mstPlanCard');
  const otherCard=$(selected==='invoice'?'mstPlanCard':'invoicePlanCard');
  for(const card of [selectedCard,otherCard])card.classList.remove('is-selected-mode','is-other-mode');
  selectedCard.classList.add('is-selected-mode');otherCard.classList.add('is-other-mode');
  // Appearance only; entitlement totals remain server-authoritative.
  $('invoicePlanCard').classList.toggle('is-exhausted',!spendableInvoice);
  $('mstPlanCard').classList.toggle('is-exhausted',!spendableMst);
  selectedCard.setAttribute('aria-current','true');otherCard.removeAttribute('aria-current');
  const trialEnds=Date.parse(license.trial_expires_at||'');
  $("trialStatus").textContent=Number.isFinite(trialEnds)&&trialEnds>Date.now()?"Dùng thử 7 ngày đã tự động kích hoạt · Hạn đến "+vnDate(license.trial_expires_at):"";
  await loadUnifiedPackages(session.user.id);
  lastQuotaSnapshot=entitlementSnapshot(license);
  if($("accountMessage").textContent.includes("Chưa đồng bộ được dữ liệu Supabase V3.2"))showMessage("");
 }catch(error){
  const authProblem=isAuthSessionError(error)||
    /Phiên đăng nhập AutoTax đã hết hạn/i.test(String(error?.message||''));
  if(authProblem){
   // A temporary RPC/JWT failure does not mean that the user signed out.
   // Only redirect if Supabase can confirm the session really disappeared.
   const current=await client.auth.getSession().catch(e=>({data:null,error:e}));
   if(!current.error&&!current.data?.session)dashboard.hidden=true;
   showMessage('Tạm thời chưa xác minh được phiên đăng nhập. Vui lòng thử lại sau hoặc đăng nhập lại nếu phiên đã hết hạn.',true);
   return;
  }
  // Background/transient failures should not blank the existing dashboard.
  if(!state){
   $("packageList").replaceChildren(...packageSpecialCards());
   failPackageView();
  }
  if(isPendingV32Backend(error)){
   if(!state)$("licenseTitle").textContent="Đang chuyển đổi sang AutoTax V3.2";
   showMessage("Hệ thống cấp phép V3.2 chưa được triển khai trên Supabase. Đăng nhập vẫn hoạt động, nhưng mua gói, dùng thử và kích hoạt mã sẽ chỉ mở sau khi quản trị cập nhật SQL.",true);
  }else{
   showMessage("Chưa đồng bộ được dữ liệu Supabase V3.2: "+prettyError(error),true);
  }
 }finally{
  checking=false;
  const waiting=$('accountSessionPending');
  if(waiting){
   waiting.hidden=!dashboard.hidden;
   if(!waiting.hidden){
    waiting.textContent='Chưa tải được thiết lập tài khoản. ';
    const retry=addText(waiting,'button','Thử lại');
    retry.type='button';retry.addEventListener('click',()=>void refresh(),{once:true});
   }
  }
 }
}
const mstPackageCodes=new Set();
function chooseMstPurchaseMode(packageCode){
 const dialog=$('mstPurchaseModeDialog');
 const active=Number(state?.packages?.mst?.active_quantity||0);
 const quantity=Number(mstPackageMeta.get(packageCode)?.quantity||0);
 const days=Number(mstPackageMeta.get(packageCode)?.validity_days||365);
 const combo=Boolean(mstPackageMeta.get(packageCode)?.is_combo);
 const renew=Math.min(active,quantity),newSlots=Math.max(0,quantity-renew);
 $('mstPurchaseModeDescription').textContent='Gói '+packageCode+' · '+quantity+' MST · '+days+' ngày.';
 $('mstPurchaseModePreview').textContent=combo?
   ('Đây là gói Combo kết hợp MST và lượt hóa đơn. Gói Combo giữ quy tắc tăng số lượng như cũ.'):
   active>0?
   ('Hiện có '+active+' MST cá nhân. Nếu tăng thời gian: tối đa '+renew+
    ' MST đang dùng được gia hạn thêm '+days+' ngày từ ngày hết hạn cũ; '+
    newSlots+' MST mới (nếu có) nhận '+days+' ngày từ lúc thanh toán.'):
   ('Chưa có MST cá nhân còn hạn. Chọn Tăng số lượng dùng để thêm '+quantity+' MST.');
 const duration=$('mstPurchaseDuration');
 duration.disabled=active<1||combo;
 duration.title=combo?'Gói Combo không áp dụng gia hạn MST theo thời gian':
   active<1?'Chưa có MST đang còn hạn để gia hạn':'Ưu tiên cộng ngày cho MST hiện có';
 return new Promise(resolve=>{
  let settled=false;
  const finish=mode=>{if(settled)return;settled=true;dialog.close();cleanup();resolve(mode)};
  const onQty=()=>finish('capacity'),onDuration=()=>finish('duration'),onCancel=()=>finish(null),onClose=()=>finish(null);
  const cleanup=()=>{
   $('mstPurchaseQuantity').removeEventListener('click',onQty);
   $('mstPurchaseDuration').removeEventListener('click',onDuration);
   $('mstPurchaseCancel').removeEventListener('click',onCancel);
   dialog.removeEventListener('cancel',onClose);
   dialog.removeEventListener('close',onClose);
  };
  $('mstPurchaseQuantity').addEventListener('click',onQty);
  duration.addEventListener('click',onDuration);
  $('mstPurchaseCancel').addEventListener('click',onCancel);
  dialog.addEventListener('cancel',onClose);
  dialog.addEventListener('close',onClose);
  dialog.showModal();
 });
}
// Public package catalog: UI-only, short-lived and independent of account rights.
// Server-side order creation remains authoritative for price, availability,
// discounts and activation. Never use these cached rows to authorize a purchase.
const PACKAGE_CATALOG_UI_TTL_MS=30000;
let packageCatalogUiRows=null,packageCatalogUiPending=null,packageCatalogUiExpiresAt=0;
function clearPackageCatalogUiCache(){
 packageCatalogUiRows=null;packageCatalogUiPending=null;packageCatalogUiExpiresAt=0;
}
async function packageCatalogForUi(){
 if(packageCatalogUiPending)return packageCatalogUiPending;
 if(Array.isArray(packageCatalogUiRows)&&Date.now()<packageCatalogUiExpiresAt)
  return packageCatalogUiRows;
 let pending;
 pending=Promise.resolve().then(()=>rpc("addon_list_packages")).then(rows=>{
  if(!Array.isArray(rows))throw Error('Danh sách gói không hợp lệ.');
  if(packageCatalogUiPending===pending){
   packageCatalogUiRows=rows;
   packageCatalogUiExpiresAt=Date.now()+PACKAGE_CATALOG_UI_TTL_MS;
   packageCatalogUiPending=null;
  }
  return rows;
 }).catch(error=>{
  if(packageCatalogUiPending===pending)clearPackageCatalogUiCache();
  throw error;
 });
 packageCatalogUiPending=pending;
 return pending;
}
// One presentation factory for all purchasable catalog cards; payment remains server-specific.
const tendooPackageCard=$('tendoo365SaleContainer');
const cloudPackageCard=$('cloudPackagePanel');
const packageLoadStatus=$('packageLoadStatus');
const packageGrid=$('packageList');
const cloudInUnifiedGrid=!!(packageLoadStatus&&cloudPackageCard?.parentElement===packageGrid);
const packageSpecialCards=()=>[tendooPackageCard,cloudInUnifiedGrid?cloudPackageCard:null].filter(Boolean);
let packageViewOwner='',packageViewEpoch=0;
function preparePackageView(owner){
 if(!packageLoadStatus||packageViewOwner===owner)return;
 packageViewOwner=owner;++packageViewEpoch;
 packageGrid.hidden=true;packageGrid.setAttribute('aria-busy','true');
 packageLoadStatus.hidden=false;packageLoadStatus.textContent='Đang tải danh sách gói…';
 packageGrid.replaceChildren(...packageSpecialCards());
 packageRenderKey='';
 if(cloudPackageCard){cloudPackageCard.hidden=true;$('cloudPackageOffers').replaceChildren();$('cloudPackageOffers').hidden=true;}
}
function failPackageView(){
 if(!packageLoadStatus||!packageGrid.hidden)return;
 packageGrid.setAttribute('aria-busy','false');
 packageLoadStatus.hidden=false;packageLoadStatus.textContent='Chưa tải được danh sách gói. Mở lại trang hoặc tải lại để thử.';
}
function waitTendooCatalogLoader(){
 if(!tendooPackageCard)return Promise.resolve(null);
 if(window.AutoTaxLoadTendooCatalog)return Promise.resolve(window.AutoTaxLoadTendooCatalog);
 return new Promise(resolve=>{
  let timer;
  const finish=()=>{clearTimeout(timer);document.removeEventListener('autotax:tendoo-catalog-loader',finish);resolve(window.AutoTaxLoadTendooCatalog||null);};
  document.addEventListener('autotax:tendoo-catalog-loader',finish,{once:true});
  timer=setTimeout(finish,5000);
  if(window.AutoTaxLoadTendooCatalog)finish();
 });
}
async function loadUnifiedPackages(userId){
 if(!packageLoadStatus)return loadPackages(userId);
 const epoch=packageViewEpoch;
 const current=()=>epoch===packageViewEpoch&&packageViewOwner===userId;
 const slowTimer=setTimeout(()=>{if(current()&&packageGrid.hidden)packageLoadStatus.textContent='Danh sách gói đang tải lâu hơn bình thường. Có thể tải lại trang nếu mạng bị gián đoạn.';},12000);
 const extras=Promise.allSettled([
  waitTendooCatalogLoader().then(loader=>{if(current()&&tendooPackageCard){if(!loader)throw Error('Không tải được danh mục TENDOO365.');return loader();}}),
  refreshCloudOffers()
 ]);
 try{await loadPackages(userId,current)}catch(error){
  if(current())failPackageView();
  throw error;
 }finally{clearTimeout(slowTimer)}
 if(!current())return;
 packageGrid.setAttribute('aria-busy','false');
 packageGrid.hidden=false;
 packageLoadStatus.hidden=true;
 void extras.then(results=>{
  if(!current()||!results.some(result=>result.status==='rejected'))return;
  packageLoadStatus.hidden=false;
  packageLoadStatus.textContent='Một số gói chưa tải được. Tải lại trang để thử.';
 });
}
function packageCard({card=document.createElement('article'),title,description,price,note='',label='Chọn mua',disabled=false,onBuy}){
 card.classList.add('plan');card.replaceChildren();
 addText(card,'h3',title);addText(card,'p',description,'muted');
 const priceEl=addText(card,'strong',price,'price');
 const noteEl=addText(card,'p',note,'muted package-note');noteEl.hidden=!note;
 const button=addText(card,'button',label);button.type='button';button.disabled=disabled;
 if(onBuy)button.addEventListener('click',()=>onBuy(button));
 return {card,price:priceEl,note:noteEl,button};
}
window.AutoTaxPackageCard=packageCard;
const mstPackageMeta=new Map();
let packageRenderKey='';
async function loadPackages(userId,current=()=>true){
 const rows=await packageCatalogForUi();
 if(!current())return;
 const list=$('packageList');
 const key=JSON.stringify([userId,rows]);
 if(key===packageRenderKey&&list.childElementCount)return;
 const fragment=document.createDocumentFragment();
 mstPackageMeta.clear();
 const defaults=['MST1','MST5','MST10','MST20','MST50','T100','T200','T500','T1000','T5000'];
 const standard=defaults.map(code=>rows.find(p=>p.code===code)).filter(Boolean);
 const additional=rows.filter(p=>p.code!=='TRACUU'&&p.code!=='TENDOO365'&&!defaults.includes(p.code)&&p.family!=='storage');
 function append(item){
  if(item.family==='mst')mstPackageMeta.set(item.code,{quantity:item.quantity,validity_days:item.validity_days,is_combo:!!item.is_combo});
  const description=item.family==="invoice"
   ? item.quantity+" lượt hóa đơn (cộng dồn khi mua thêm)"+(item.validity_days?" · hiệu lực "+item.validity_days+" ngày.":" · không hết hạn.")+" Không giới hạn MST tra cứu theo số lượt đã mua; tối đa 100 hồ sơ MST lưu cùng lúc."
   : item.quantity+" MST · "+(item.validity_days?item.validity_days+" ngày":"Chưa mở thời hạn")+". Không giới hạn số hóa đơn tra cứu trong phạm vi MST được quản lý.";
  fragment.append(packageCard({title:item.name,description,price:vnMoney(item.price_vnd),disabled:item.family==='mst'&&!item.validity_days,onBuy:b=>buy(item.code,b)}).card);
 }
 standard.forEach(append);
 if(tendooPackageCard||additional.length){
  addText(fragment,'h3','Các gói bổ sung','package-group-title');
  if(tendooPackageCard)fragment.append(tendooPackageCard);
  additional.forEach(append);
 }
 if(cloudInUnifiedGrid)fragment.append(cloudPackageCard);
 if(!fragment.childNodes.length)addText(fragment,'p','Hiện chưa mở bán gói nào.','muted');
 list.replaceChildren(fragment);
 packageRenderKey=key;
}
// Bank QR is valid for ten minutes, based on the server-issued deadline.
// A transfer cannot be technically revoked at the bank; late confirmation
// continues to be accepted and reflected in the entitlement balance.
function qrRemainingMilliseconds(order){
 return Math.max(0,order.expiresAt-(Date.now()+order.serverOffset));
}
function qrCountdownText(ms){
 const seconds=Math.ceil(ms/1000);
 return String(Math.floor(seconds/60)).padStart(2,"0")+":"+
  String(seconds%60).padStart(2,"0");
}
// Payment status is authoritative in Supabase, never inferred from QR events.
 // Realtime gives immediate notifications; interval polling remains a fallback.
function paymentPollingInterval(status,expired=false){
 if(expired)return 10000;
 return status==='SUBSCRIBED'?15000:6000;
}
function armPaymentStatusPolling(order,intervalMs){
 if(paymentOrder!==order||order.completed)return;
 if(ordersWatch){clearInterval(ordersWatch);ordersWatch=null}
 ordersWatch=setInterval(()=>{void checkPaymentStatus()},intervalMs);
}
function expireQrDisplay(order){
 if(paymentOrder!==order||order.expired||order.completed)return;
 order.expired=true;
 $("paymentQr").hidden=true;hideQrFallback($("paymentQr"));
 $("downloadPaymentQr").disabled=true;
 $("paymentCountdown").textContent="00:00";
 $("paymentInfo").textContent="QR đã hết hạn sau 10 phút. Không chuyển qua QR cũ; bấm Đóng QR để thoát. Nếu đã chuyển khoản, hệ thống tiếp tục kiểm tra.";
 if(paymentCountdownTimer){clearInterval(paymentCountdownTimer);paymentCountdownTimer=null}
 // Keep checking after QR expiry in case the bank webhook arrives late.
 armPaymentStatusPolling(order,paymentPollingInterval('EXPIRED',true));
 /* Do not auto-close expired QR dialogs. */
 showMessage("QR đã hết thời gian thanh toán (10 phút). Không nên chuyển khoản bằng mã QR cũ. Nếu đã chuyển khoản, hệ thống vẫn theo dõi xác nhận từ ngân hàng.",true);
}
async function finishPaidOrder(order){
 if(paymentOrder!==order||order.completed)return;
 order.completed=true;
 if(ordersWatch){clearInterval(ordersWatch);ordersWatch=null}
 if(paymentCountdownTimer){clearInterval(paymentCountdownTimer);paymentCountdownTimer=null}
 if(paymentChannel){void client.removeChannel(paymentChannel);paymentChannel=null}
 let balancesText="Thông tin gói đã ghi nhận trên máy chủ.";
 try{
  if(order.cloudMst){
   const cloud=await rpc('autotax_cloud_paid_snapshot_v1',{p_mst:order.cloudMst});
   const parentApp=window.parent.WebInvoiceApp;
   if(cloud?.mst===order.cloudMst&&parentApp?.getAccount?.()?.id===order.userId){
    const refreshed=await parentApp.getClient().auth.refreshSession();
    if(!refreshed.error)await parentApp.refreshAccount();
   }
   balancesText=cloud?.mst===order.cloudMst&&Number.isSafeInteger(cloud.expiresAt)?
    'Cloud XML cho tài khoản (mọi MST đã cấp quyền) · Hạn đến '+vnDate(new Date(cloud.expiresAt).toISOString()):
    'Đã ghi nhận thanh toán Cloud XML. Quyền lưu trữ đang chờ xác minh.';
  }else{
   clearPackageCatalogUiCache();
   await refresh();
   const licenses=await rpc("autotax_my_entitlements_v118");
   state=licenses;
   const inv=licenses.packages?.invoice||{},mst=licenses.packages?.mst||{};
   const remaining=Number(inv.remaining||0),purchased=Number(inv.purchased||0);
   const capacity=Number(mst.active_quantity||0);
   $("invoiceBalance").textContent=remaining.toLocaleString("vi-VN")+" / "+purchased.toLocaleString("vi-VN");
   $("mstCapacity").textContent=displayMstCapacity(licenses).label;
   $("mstExpiry").textContent=mstExpiryText(mst);
   balancesText="Hóa đơn: "+remaining.toLocaleString("vi-VN")+" / "+purchased.toLocaleString("vi-VN")+
    " lượt\nMST hiện có: "+capacity.toLocaleString("vi-VN")+
    (mst.nearest_expiry?"\nHạn gần nhất: "+vnDate(mst.nearest_expiry):"");
  }
 }catch(error){
  balancesText="Thanh toán đã xác nhận. Không tải được số dư mới: "+prettyError(error)+". Bấm Làm mới để kiểm tra lại.";
 }
 if(paymentOrder!==order)return;
 $("paymentSuccessInfo").textContent="Đã nhận thanh toán cho gói "+order.packageCode+
   (order.purchaseMode==='duration'?" · Đã cộng thời gian cho các MST đang có và cấp thêm suất MST còn dư.":order.purchaseMode==='capacity'?" · Đã tăng số lượng MST.":".");
 $("paymentSuccessBalance").textContent=balancesText;
 $("paymentInfo").textContent=order.cloudMst?"✓ Thanh toán Cloud XML đã được xác nhận. "+balancesText:
  "✓ Thanh toán thành công! Gói "+order.packageCode+" đã được kích hoạt. "+balancesText.replace(/\n/g," · ");
 $("paymentQr").hidden=true;hideQrFallback($("paymentQr"));
 $("downloadPaymentQr").disabled=true;
 showPaymentActionStatus();
 $("paymentCountdown").closest('[role="timer"]').hidden=true;
 $("paymentCouponCode").disabled=true;
 $("applyPaymentCoupon").disabled=true;
 $("checkPaymentBtn").disabled=true;
 showMessage("Thanh toán thành công! Bấm Đóng QR để thoát.");
}
async function checkPaymentStatus(manual=false){
 const order=paymentOrder;
 if(!order)return;
 if(paymentStatusPromise)return paymentStatusPromise;
 paymentStatusPromise=(async()=>{
  try{
   const status=await rpc("addon_my_order_status",{p_order_id:order.id});
   if(paymentOrder!==order||!status)return;
   if(status.status==="paid"){await finishPaidOrder(order);return;}
   if(["cancelled","failed","refunded"].includes(status.status)){
    closePayment();
    showMessage("Đơn hàng không còn chờ thanh toán (trạng thái: "+status.status+"). Vui lòng tạo đơn khác.",true);
    return;
   }
   if(manual)showPaymentActionStatus(order.expired?"QR đã hết 10 phút, chưa ghi nhận thanh toán.":"Đơn hàng đang chờ ngân hàng xác nhận.");
  }catch(error){
   if(manual&&paymentOrder===order)showPaymentActionStatus("Không kiểm tra được thanh toán: "+prettyError(error));
  }
 })();
 try{return await paymentStatusPromise}finally{paymentStatusPromise=null}
}
const cloudCheckoutEnabled=()=>!!document.querySelector('meta[name="autotax-cloud-xml-checkout"]');
function activeCloudCheckoutScope(){
 try{
  if(window.parent!==window&&window.parent.location.origin===location.origin&&window.parent.AutoTaxCloudXml)
   return window.parent.WebInvoiceApp?.getCloudPurchaseScope?.();
 }catch{}
 return null;
}
function cloudCheckoutResponse(value,packageCode,mst){
 const p=value?.payment||{};
 if(value?.success!==true||value.package_code!==packageCode||value.mst!==mst||
    !/^[0-9a-f-]{36}$/i.test(value.order_id||'')||!/^ADDON[0-9A-F]{10}$/.test(p.transfer_content||'')||
    !/^[A-Z0-9]{2,16}$/.test(p.bank_code||'')||!/^\d{6,25}$/.test(p.bank_account||'')||
    !Number.isSafeInteger(p.amount_vnd)||p.amount_vnd<1000||p.amount_vnd>100000000||
    !Number.isFinite(Date.parse(p.expires_at))||Date.parse(p.expires_at)<=Date.now())
  throw Error('Máy chủ chưa xác nhận đơn Cloud XML.');
 const qr=new URL('https://img.vietqr.io/image/'+p.bank_code+'-'+p.bank_account+'-compact2.png');
 qr.searchParams.set('amount',String(p.amount_vnd));
 qr.searchParams.set('addInfo',p.transfer_content);
 qr.searchParams.set('accountName',String(p.account_name||'').slice(0,100));
 return {success:true,order:{order_id:value.order_id,amount_vnd:p.amount_vnd},payment:{...p,bank_name:p.bank_code,qr_url:qr.href}};
}
let cloudOfferRequest=0,cloudOfferKey='',cloudOfferLoading=false,cloudOfferExpiresAt=0;
let cloudCatalogFlight=null,cloudCatalogFlightKey=null;
function refreshCloudOffers(){
 const scope=activeCloudCheckoutScope();
 const key=JSON.stringify([scope?.userId||'',scope?.mst||'']);
 if(cloudCatalogFlight&&cloudCatalogFlightKey===key)return cloudCatalogFlight;
 const flight=refreshCloudOffersNow();
 cloudCatalogFlight=flight;cloudCatalogFlightKey=key;
 const clear=()=>{if(cloudCatalogFlight===flight){cloudCatalogFlight=null;cloudCatalogFlightKey=null;}};
 void flight.then(clear,clear);
 return flight;
}
async function refreshCloudOffersNow(){
 const panel=$('cloudPackagePanel');
 if(!cloudCheckoutEnabled()||!panel||$('dashboard').hidden)return;
 const scope=activeCloudCheckoutScope(),offers=$('cloudPackageOffers'),status=$('cloudPackageSaleStatus');
 const key=scope?.userId&&scope.mst?JSON.stringify([scope.userId,scope.mst]):'';
 if(!panel.hidden&&key===cloudOfferKey&&(!key||cloudOfferLoading||Date.now()<cloudOfferExpiresAt))return;
 cloudOfferKey=key;cloudOfferExpiresAt=0;
 const request=++cloudOfferRequest;
 const sameScope=()=>{
  const active=activeCloudCheckoutScope();
  return request===cloudOfferRequest&&!!scope?.userId&&active?.userId===scope.userId&&active.mst===scope.mst;
 };
 panel.hidden=false;
 offers.replaceChildren();offers.hidden=true;
 status.hidden=false;
 if(!key){
  cloudOfferLoading=false;
  status.textContent='Chọn MST cá nhân trên trang tra cứu để mua gói Cloud.';
  return;
 }
 cloudOfferLoading=true;
 status.textContent='Đang tải gói Cloud…';
 try{
  const packages=await rpc('autotax_cloud_checkout_catalog_v1',{p_mst:scope.mst});
  if(!sameScope())return;
  for(const plan of Array.isArray(packages)?packages:[]){
   if(!['CLOUDXML30','CLOUDXML365'].includes(plan?.code)||plan.days!==(plan.code==='CLOUDXML30'?30:365)||
      !Number.isSafeInteger(plan.priceVnd)||plan.priceVnd<1000||plan.priceVnd>100000000)continue;
   offers.append(packageCard({title:'Cloud XML',description:plan.days+' ngày',price:vnMoney(plan.priceVnd),
    onBuy:button=>{if(sameScope())void buy(plan.code,button,{cloudMst:scope.mst});}}).card);
  }
  offers.hidden=!offers.children.length;
  status.textContent=offers.hidden?'Chưa có gói Cloud cho hồ sơ đang chọn.':'';
  status.hidden=!offers.hidden;
  cloudOfferExpiresAt=Date.now()+30000;
 }catch{
  if(sameScope()){
   status.textContent='Chưa tải được gói Cloud. Mở lại mục mua gói để thử lại.';
   cloudOfferKey='';
  }
 }finally{
  if(request===cloudOfferRequest)cloudOfferLoading=false;
 }
}
if(cloudCheckoutEnabled()){
 document.addEventListener('autotax:account-panel-change',event=>{
  if(event.detail?.panel==='account')void refreshCloudOffers();
 });
 try{
  if(window.parent!==window&&window.parent.location.origin===location.origin){
   const parentDoc=window.parent.document;
   const active=()=>parentDoc.documentElement.classList.contains('at-account-open')&&document.documentElement.dataset.atEmbeddedPanel==='account';
   parentDoc.addEventListener('autotax-web-user-ready',()=>{if(active())void refreshCloudOffers();});
   parentDoc.addEventListener('autotax-query-profiles',()=>{if(active())void refreshCloudOffers();});
   parentDoc.addEventListener('change',event=>{
    if(active()&&['mst','mstFree','usageMode'].includes(event.target?.id))void refreshCloudOffers();
   });
  }
 }catch{}
}
// One consent dialog for all checkout types. No persistent client-side consent flag.
const legalPolicyVersion='2026-12-04';
let legalCheckoutPending=false,legalCheckoutOwner='';
const legalUuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function legalQuoteMatches(q,scope){
 const offer=q?.offer,request=q?.scope;
 return legalUuid(q?.quote_id)&&q.policy_version===legalPolicyVersion&&q.kind===scope.p_kind&&
  /^[0-9a-f]{64}$/.test(q.terms_sha256||'')&&/^[0-9a-f]{64}$/.test(q.privacy_sha256||'')&&
  Number.isFinite(Date.parse(q.expires_at))&&request?.package_code===scope.p_package_code&&
  (request.mst??null)===(scope.p_mst??null)&&(request.coupon_code??null)===(scope.p_coupon??null)&&
  (request.replace_order_id??null)===(scope.p_replace??null)&&request.purchase_mode===(scope.p_mode||'capacity')&&
  offer?.package_code===request.package_code&&offer.currency==='VND'&&
  Number.isSafeInteger(offer.amount_vnd)&&offer.amount_vnd>=0&&offer.amount_vnd<=100000000&&
  (offer.coupon_code??null)===(scope.p_coupon??null)&&
  (scope.p_kind==='tendoo'?offer.validity_days===365:
   Number.isSafeInteger(offer.quantity)&&offer.quantity>0&&offer.purchase_mode===request.purchase_mode&&
   (offer.validity_days===null||Number.isSafeInteger(offer.validity_days)&&offer.validity_days>0));
}
function legalQuoteText(q){
 const o=q.offer,s=q.scope;
 return ['Gói: '+o.package_code,s.mst?'MST: '+s.mst:'',
  o.quantity?'Số lượng: '+o.quantity:'',o.validity_days?'Thời hạn: '+o.validity_days+' ngày':'',
  s.purchase_mode==='duration'?'Gia hạn MST':'',s.coupon_code?'Mã ưu đãi: '+s.coupon_code:'',
  s.replace_order_id?'Thay thế đơn QR trước đó sau khi xác nhận thành công.':'',
  'Tổng thanh toán: '+o.amount_vnd.toLocaleString('vi-VN')+' đ',
  'Phiên bản điều khoản: '+q.policy_version].filter(Boolean).join('\n');
}
async function requestCheckoutConsent(scope,expectedOwner){
 if(legalCheckoutPending||!expectedOwner)return null;
 const dialog=$('atLegalCheckoutDialog'),check=$('atLegalCheckoutCheck');
 if(!dialog||!check)return null;
 legalCheckoutPending=true;legalCheckoutOwner=expectedOwner;
 try{
  const first=await client.auth.getSession();
  if(first.error||first.data?.session?.user?.id!==expectedOwner||legalCheckoutOwner!==expectedOwner)return null;
  const {data:quote,error}=await client.rpc('autotax_legal_quote_v1',{...scope,p_version:legalPolicyVersion});
  if(error||!legalQuoteMatches(quote,scope))throw Error('Chưa xác minh được báo giá và điều khoản. Anh/chị vui lòng thử lại.');
  const current=await client.auth.getSession();
  if(current.error||current.data?.session?.user?.id!==expectedOwner||legalCheckoutOwner!==expectedOwner)return null;
  $('atLegalCheckoutSummary').textContent=legalQuoteText(quote);
  check.checked=false;dialog.returnValue='';
  const accepted=await new Promise(resolve=>{
   const closed=()=>resolve(dialog.returnValue==='accept'&&check.checked===true);
   dialog.addEventListener('close',closed,{once:true});
   try{dialog.showModal()}catch{dialog.removeEventListener('close',closed);resolve(false)}
  });
  check.checked=false;
  if(!accepted||legalCheckoutOwner!==expectedOwner)return null;
  const after=await client.auth.getSession();
  if(after.error||after.data?.session?.user?.id!==expectedOwner||legalCheckoutOwner!==expectedOwner)return null;
  return {owner:expectedOwner,version:legalPolicyVersion,quoteId:quote.quote_id,scope:Object.freeze({...quote.scope}),offer:Object.freeze({...quote.offer})};
 }catch(error){showMessage(error.message||'Chưa xác minh được báo giá.',true);return null}
 finally{legalCheckoutPending=false;legalCheckoutOwner=''}
}
async function confirmCheckoutConsent(consent,isCurrent){
 if(!legalUuid(consent?.quoteId)||consent.version!==legalPolicyVersion||!isCurrent())throw Error('Yêu cầu đã thay đổi. Anh/chị vui lòng chọn mua lại.');
 const first=await client.auth.getSession();
 if(first.error||first.data?.session?.user?.id!==consent.owner||!isCurrent())throw Error('Phiên đã thay đổi. Anh/chị vui lòng chọn mua lại.');
 // Retry only with the original quote identity; never silently invoke a legacy checkout.
 const args={p_quote_id:consent.quoteId,p_version:consent.version,p_accepted:true};
 const {data,error}=await client.rpc('autotax_legal_confirm_v1',args);
 if(error)throw Error(/legal_(quote_expired|offer_changed|policy_not_current)/.test(String(error.message||''))?
  'Giá hoặc điều khoản đã thay đổi. Anh/chị vui lòng kiểm tra và xác nhận lại.':
  'Chưa xác minh được kết quả tạo đơn. Anh/chị kiểm tra giao dịch hiện có trước khi mua lại.');
 const after=await client.auth.getSession();
 if(after.error||after.data?.session?.user?.id!==consent.owner||!isCurrent())throw Error('Phiên đã thay đổi. Không tiếp tục giao dịch trên tài khoản khác.');
 if(data?.replayed===true)throw Error('Yêu cầu này đã được ghi nhận. Anh/chị kiểm tra đơn hàng hoặc quyền sử dụng; không mua lại.');
 if(data?.replayed!==false||!legalUuid(data.receipt_id)||!legalUuid(data.transaction_id)||data.result?.success!==true)
  throw Error('Chưa có biên nhận máy chủ hợp lệ. Anh/chị kiểm tra đơn hàng trước khi mua lại.');
 return data.result;
}
function legalPackageCheckoutResponse(value,consent){
 const amount=value?.amount_vnd,p=value?.payment;
 if(value?.success!==true||!legalUuid(value.order_id)||value.package_code!==consent.scope.package_code||
  value.mst_purchase_mode!==consent.scope.purchase_mode||amount!==consent.offer.amount_vnd)
  throw Error('Máy chủ chưa xác nhận đúng gói đã đồng ý.');
 if(amount===0&&value.auto_activated===true)return {success:true,order:value,auto_activated:true,payment:null};
 if(!p||amount<1000||p.amount_vnd!==amount||!/^ADDON[0-9A-F]{10}$/.test(p.transfer_content||'')||
  !/^[A-Z0-9]{2,16}$/.test(p.bank_code||'')||!/^\d{6,25}$/.test(p.bank_account||'')||
  !Number.isFinite(Date.parse(p.expires_at))||Date.parse(p.expires_at)<=Date.now())throw Error('Thông tin thanh toán chưa hợp lệ.');
 const qr=new URL('https://img.vietqr.io/image/'+p.bank_code+'-'+p.bank_account+'-compact2.png');
 qr.searchParams.set('amount',String(amount));qr.searchParams.set('addInfo',p.transfer_content);
 qr.searchParams.set('accountName',String(p.account_name||'').slice(0,100));
 return {success:true,order:value,payment:{...p,bank_name:p.bank_code==='MB'?'MB Bank':p.bank_code,qr_url:qr.href}};
}
window.AutoTaxRequestCheckoutConsent=requestCheckoutConsent;
window.AutoTaxConfirmCheckoutConsent=confirmCheckoutConsent;
async function buy(packageCode,button,options={}){
 if(paymentCreating||legalCheckoutPending||button.disabled)return;
 const cloudMst=options.cloudMst;
 const cloudScope=cloudMst?activeCloudCheckoutScope():null;
 const checkoutOwner=cloudScope?.userId||packageViewOwner;
 if(!checkoutOwner)return;
 const consentEpoch=paymentRequestEpoch;
 if(cloudMst&&(!cloudCheckoutEnabled()||cloudScope?.mst!==cloudMst||!cloudScope.userId))return;
 // Never silently reinterpret a duration purchase as additional seats.
 // The option must be saved on the pending server order before showing its QR.
 if(mstPackageMeta.has(packageCode)&&!options.purchaseMode){
  const mode=await chooseMstPurchaseMode(packageCode);
  if(!mode)return;
  options={...options,purchaseMode:mode};
 }
 const scope={p_kind:cloudMst?'cloud':'package',p_package_code:packageCode,p_mst:cloudMst||null,
  p_coupon:options.coupon||null,p_replace:options.replaceId||null,p_mode:options.purchaseMode||'capacity'};
 const consent=await requestCheckoutConsent(scope,checkoutOwner);
 if(!consent||paymentCreating||button.disabled||consentEpoch!==paymentRequestEpoch||(options.replaceId&&paymentOrder?.id!==options.replaceId))return;
 if(cloudMst){const active=activeCloudCheckoutScope();if(active?.userId!==consent.owner||active?.mst!==cloudMst)return;}
 else if(packageViewOwner!==consent.owner)return;
 paymentCreating=true;button.disabled=true;
 // Show the checkout immediately. Do not show a QR or permit payment until
 // the server has created a real order with a validated amount and expiry.
 closePayment();
 const requestEpoch=paymentRequestEpoch;
 $('paymentArea').dataset.atCheckoutOwner='autotax';
 $('paymentArea').hidden=false;
 if(!$('paymentArea').open)$('paymentArea').showModal();
 $('paymentInfo').textContent='Đang tạo đơn '+packageCode+' và mã QR bảo mật…';
 $('paymentQr').hidden=true;
 $('paymentQrLoading').textContent='Đang tải ảnh QR thanh toán…';
 $('paymentQrLoading').hidden=false;
 $('applyPaymentCoupon').disabled=true;
 $('paymentArea').scrollIntoView({behavior:'instant',block:'nearest'});
 showMessage('Đang yêu cầu mã QR thanh toán từ máy chủ…');
 try{
  const isCurrent=()=>requestEpoch===paymentRequestEpoch&&(cloudMst?
   activeCloudCheckoutScope()?.userId===consent.owner&&activeCloudCheckoutScope()?.mst===cloudMst:
   packageViewOwner===consent.owner);
  const raw=await confirmCheckoutConsent(consent,isCurrent);
  if(!isCurrent())return;
  const checkout={response:{ok:true,status:200},result:cloudMst?
   cloudCheckoutResponse(raw,packageCode,cloudMst):legalPackageCheckoutResponse(raw,consent)};
  const {response,result}=checkout;
  if(response.status===401)throw Error("Phiên AutoTax bị máy chủ từ chối (401). Vui lòng đăng nhập lại.");
  if(requestEpoch!==paymentRequestEpoch)return;
  if(!response.ok||!result.success)throw Error(result.error||("Không tạo được đơn hàng (HTTP "+response.status+")."));
  if(result.auto_activated||Number(result.order?.amount_vnd)<=0){
   closePayment();
   paymentOrder=null;
   await refresh();
   const note="Mã khuyến mãi đã giảm đơn về 0đ. Gói "+packageCode+" đã được cộng tự động thành công.";
   showMessage(note,false);
   const dlg=$('paymentSuccessDialog');
   if(dlg){
    const info=$('paymentSuccessInfo');if(info)info.textContent="Gói "+packageCode+" đã được kích hoạt bằng mã khuyến mãi.";
    const balance=$('paymentSuccessBalance');if(balance)balance.textContent="Không cần quét QR hoặc chuyển khoản.";
    // Always use the shared 5-second countdown instead of opening the
    // success dialog directly (which leaves it open indefinitely).
    showPaymentSuccess();
   }
   return;
  }
  if(!result.payment?.qr_url)throw Error("Máy chủ chưa trả mã QR thanh toán.");
  // Purchase mode is already validated by the atomic receipt; no post-confirm mutation.
  const expiresAt=Date.parse(result.payment.expires_at||result.order?.qr_expires_at);
  if(!Number.isFinite(expiresAt))throw Error("Hệ thống chưa trả về hạn QR. Vui lòng tải lại trang và thử lại.");
  // Keep the already-open checkout. Closing here would hide it and invalidate
  // a user request; only replace the placeholder with confirmed payment data.
  const serverTime=Date.parse(result.server_time);
  const order={
   id:result.order.order_id,packageCode,purchaseMode:options.purchaseMode||null,cloudMst,userId:cloudScope?.userId,
   expiresAt,serverOffset:Number.isFinite(serverTime)?serverTime-Date.now():0,
   completed:false,expired:false
  };
  paymentOrder=order;
  $("paymentCouponCode").value=options.coupon||"";
  $("paymentCouponCode").disabled=!!cloudMst;
  $("paymentCouponStatus").textContent=options.coupon?
   ("Đã áp dụng mã "+options.coupon+": giảm "+vnMoney(result.order?.discount_amount_vnd||0)+
   " · giá gốc "+vnMoney(result.order?.original_amount_vnd||result.payment.amount_vnd)+
   " · cần trả "+vnMoney(result.payment.amount_vnd)):
   (options.replaceId?"Đã bỏ mã giảm giá.":"");
  $("paymentInfo").textContent=vnMoney(result.payment.amount_vnd)+" · "+
   result.payment.bank_name+" · "+result.payment.account_name+
   (cloudMst?" · MST "+cloudMst:"")+" · Nội dung: "+result.payment.transfer_content;
  const qr=$('paymentQr'),loading=$('paymentQrLoading');
  qr.onload=()=>{
   if(paymentOrder!==order||requestEpoch!==paymentRequestEpoch||order.completed||order.expired)return;
   loading.hidden=true;qr.hidden=false;hideQrFallback(qr);
   $("downloadPaymentQr").disabled=false;
  };
  qr.onerror=()=>{if(paymentOrder!==order||requestEpoch!==paymentRequestEpoch)return;
   loading.textContent='Ảnh QR không tải được; dùng thông tin chuyển khoản đã xác nhận hoặc mở ảnh gốc.';
   qrFallbackLink(qr,result.payment.qr_url);
  };
  loading.textContent='Đã có thông tin thanh toán. Đang tải ảnh QR…';
  qr.decoding='async';qr.loading='eager';qr.fetchPriority='high';
  qr.src=result.payment.qr_url;
  $('paymentCountdown').closest('[role="timer"]').hidden=false;
  $('checkPaymentBtn').disabled=false;
  $('applyPaymentCoupon').disabled=!!cloudMst;
  $('paymentArea').hidden=false;
  const reducedMotion=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  $("paymentArea").scrollIntoView({behavior:reducedMotion?"instant":"smooth",block:"center"});
  showMessage("Đã tạo đơn "+packageCode+(order.purchaseMode==='duration'?" · Tăng thời gian dùng":order.purchaseMode==='capacity'?" · Tăng số lượng dùng":"")+
    ". QR có thời hạn 10 phút; hộp thanh toán chỉ đóng khi bạn bấm Đóng QR.");
  function tick(){
   if(paymentOrder!==order||order.completed||order.expired)return;
   const remaining=qrRemainingMilliseconds(order);
   $("paymentCountdown").textContent=qrCountdownText(remaining);
   if(remaining<=0)void checkPaymentStatus().then(()=>{
    if(paymentOrder===order&&!order.completed)expireQrDisplay(order);
   });
  }
  tick();
  paymentCountdownTimer=setInterval(tick,1000);
  armPaymentStatusPolling(order,paymentPollingInterval('CONNECTING'));
  // Realtime is immediate when available. Poll less often only after SUBSCRIBED.
  // If the channel disconnects, restore a faster bounded polling fallback.
  paymentChannel=client.channel("autotax-order-"+order.id)
   .on("postgres_changes",{
    event:"UPDATE",schema:"public",table:"addon_orders",filter:"id=eq."+order.id
   },()=>{void checkPaymentStatus()})
   .subscribe(status=>{
    if(paymentOrder!==order||order.completed||order.expired)return;
    if(status==='SUBSCRIBED'){
     armPaymentStatusPolling(order,paymentPollingInterval(status));
     void checkPaymentStatus();
    }else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)){
     armPaymentStatusPolling(order,paymentPollingInterval(status));
    }
   });
  void checkPaymentStatus();
 }catch(error){
  if(requestEpoch===paymentRequestEpoch){
   $('paymentInfo').textContent='Không tạo được mã QR: '+prettyError(error);
   $('paymentQrLoading').hidden=true;
   showMessage('Không tạo được đơn: '+prettyError(error),true);
  }
 }finally{paymentCreating=false;button.disabled=false;
  if(requestEpoch===paymentRequestEpoch)$('applyPaymentCoupon').disabled=!!cloudMst;
 }
}
$("applyPaymentCoupon").addEventListener("click",()=>{
 if($("paymentArea").dataset.atCheckoutOwner==='tendoo365')return;
 if(paymentOrder?.cloudMst)return;
 if(!paymentOrder)return showMessage("Chưa có QR để áp dụng mã.",true);
 const coupon=$("paymentCouponCode").value.trim().toUpperCase();
 void buy(paymentOrder.packageCode,$("applyPaymentCoupon"),{coupon,replaceId:paymentOrder.id,
   purchaseMode:paymentOrder.purchaseMode});
});
async function action(id,fn){
 const button=$(id);button.disabled=true;
 try{await fn()}catch(error){showMessage(prettyError(error),true,"accountMessage")}
 finally{button.disabled=false}
}
// The customer portal does not accept credentials. Sign in/up/reset on / only.
$("logoutBtn").addEventListener("click",()=>action("logoutBtn",async()=>{
 closePayment();
 let workspace=null;
 try{
  if(window.parent!==window&&window.parent.AutoTaxSignOut)workspace=window.parent;
 }catch{}
 try{
  // The Add-on content script runs only in the top-level Web page.
  if(workspace)await workspace.AutoTaxSignOut();
  else if(window.AutoTaxSignOut)await window.AutoTaxSignOut();
  else await client.auth.signOut({scope:'local'});
 }finally{
  try{if(workspace?.AutoTaxWorkspaceSignIn){workspace.AutoTaxWorkspaceSignIn(true);return}}
  catch{}
  location.replace('/signin/?manual=1');
 }
}));

$("passwordOpenBtn").addEventListener("click",()=>{
 $("passwordPanel").hidden=false;
 $("passwordPanel").scrollIntoView({behavior:"smooth",block:"center"});
 $("newPassword").focus();
});
$("passwordCloseBtn").addEventListener("click",()=>{$("passwordPanel").hidden=true});

window.addEventListener('message',event=>{
 if(event.source!==window.parent||event.origin!==location.origin||event.data?.type!=='autotax:usage-mode-changed')return;
 void refresh();
});
$("closePaymentBtn").addEventListener("click",()=>{
 if($("paymentArea").dataset.atCheckoutOwner==='tendoo365')return;
 closePayment();
});
$("paymentArea").addEventListener("cancel",e=>e.preventDefault());
$("downloadPaymentQr").addEventListener("click",async()=>{
 if($("paymentArea").dataset.atCheckoutOwner==='tendoo365')return;
 const btn=$("downloadPaymentQr"),image=$("paymentQr"),src=image.src;
 if(!paymentOrder||paymentOrder.expired||paymentOrder.completed||!src||image.hidden)return;
 btn.disabled=true;
 try{
  await saveQrImage(image,"AutoTax-QR-"+paymentOrder.packageCode+".png");
 }catch{
  window.open(src,"_blank","noopener,noreferrer");
  showMessage("Ảnh QR đã mở ở tab mới; nếu trình duyệt chặn tải, hãy chọn Lưu ảnh.",true);
 }finally{btn.disabled=image.hidden}
});
$("checkPaymentBtn").addEventListener("click",()=>{
 if($("paymentArea").dataset.atCheckoutOwner==='tendoo365')return;
 void checkPaymentStatus(true);
});
$("closePaymentSuccessBtn").addEventListener("click",closePaymentSuccess);
// Force-password reset uses the signed-in token, validated again by Supabase.
const resetDialog=$('forcedPasswordDialog');
resetDialog.addEventListener('cancel',e=>{e.preventDefault()});
resetDialog.addEventListener('click',e=>{if(e.target===resetDialog)e.preventDefault()});
$('forcedPasswordForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const password=$('forcedPasswordNew').value,confirmPassword=$('forcedPasswordConfirm').value;
 const error=$('forcedPasswordError'),button=$('forcedPasswordSave');
 const fail=message=>{error.textContent=message;error.hidden=false};
 error.hidden=true;
 if(password.length<10||password.length>128)return fail('Mật khẩu mới phải từ 10 đến 128 ký tự.');
 if(password==='000000'||password==='123aA@')
  return fail('Không được dùng lại mật khẩu tạm.');
 if(password!==confirmPassword)return fail('Hai lần nhập mật khẩu chưa trùng khớp.');
 button.disabled=true;
 try{
  const {data:{session}}=await client.auth.getSession();
  if(!session?.access_token)throw Error('Phiên đăng nhập đã hết hạn.');
  const res=await fetch('https://lggtdlxztweyyzdcjkbg.supabase.co/functions/v1/autotax-admin-password-reset',{
   method:'POST',headers:{Authorization:'Bearer '+session.access_token,
    apikey:'sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn',
    'Content-Type':'application/json'},
   body:JSON.stringify({action:'complete',new_password:password})
  });
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.ok)throw Error(data.error||'Không cập nhật được mật khẩu mới.');
  // Successful reset: close popup immediately, before refresh or sign-out.
  if(resetDialog.open)resetDialog.close();
  try{await window.AutoTaxSharedMstVault?.rekey(password)}
  catch(vaultError){console.warn('Đổi mật khẩu thành công, cần khôi phục khóa MST:',vaultError.message)}
  await client.auth.signOut();
  $('forcedPasswordNew').value='';
  $('forcedPasswordConfirm').value='';
  location.replace('/');
 }catch(err){fail('Không lưu được mật khẩu: '+(err.message||String(err)))}
 finally{button.disabled=false}
});
$("changePasswordBtn").addEventListener("click",()=>action("changePasswordBtn",async()=>{
 const password=$("newPassword").value;
 const forced=$('dashboard').classList.contains('autotax-force-password');
 if(password.length<(forced?10:8))throw Error('Mật khẩu mới phải có ít nhất '+(forced?10:8)+' ký tự.');
 if(forced){
  const {data:{session}}=await client.auth.getSession();
  if(!session?.access_token)throw Error('Bạn cần đăng nhập lại.');
  const res=await fetch('https://lggtdlxztweyyzdcjkbg.supabase.co/functions/v1/autotax-admin-password-reset',{
   method:'POST',headers:{Authorization:'Bearer '+session.access_token,
    apikey:'sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn',
    'Content-Type':'application/json'},
   body:JSON.stringify({action:'complete',new_password:password})
  });
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.ok)throw Error(data.error||'Không đổi được mật khẩu tạm.');
  try{await window.AutoTaxSharedMstVault?.rekey(password)}
  catch(e){showMessage('Cần cập nhật lại khóa dữ liệu MST: '+e.message,true)}
  await client.auth.signOut();
  $('newPassword').value='';
  location.replace('/');
  return;
 }else{
  const {error}=await client.auth.updateUser({password});
  if(error)throw error;
  try{await window.AutoTaxSharedMstVault?.rekey(password)}
  catch(e){showMessage('Khóa mật khẩu MST chưa chuyển sang mật khẩu tài khoản mới: '+e.message,true)}
 }
 $('newPassword').value='';
 showMessage('Mật khẩu đã được thay đổi.');
 await refresh();
}));
client.auth.onAuthStateChange((event)=>{if(event==="PASSWORD_RECOVERY")location.replace("/");});
// Membership and quota figures are live entitlements, never permanent account balances.
// Re-query the server when returning to the page, so removal from a team drops its
// contributed quota without touching the member's personal quota or history.
let lastQuotaRefresh=0;
document.addEventListener('autotax:account-panel-change',event=>{
 if(event.detail?.panel==='account'&&packageGrid.hidden)void refresh();
});
function accountVisible(){
 try{
  const panel=window.parent.document.getElementById('atAccountPanel');
  return panel&&!panel.hidden&&!window.frameElement?.hidden&&document.documentElement.dataset.atEmbeddedPanel==='account';
 }catch{return false}
}
async function refreshShareBalances(){
 if(!accountVisible()||document.hidden||$("dashboard").hidden||checking||quotaProbeBusy||
   document.querySelector('dialog[open]')||
   document.activeElement?.matches('input,select,textarea,[contenteditable="true"]'))return;
 const now=Date.now();
 if(now-lastQuotaRefresh<12000)return;
 lastQuotaRefresh=now;
 quotaProbeBusy=true;
 try{
  const {data,error}=await client.rpc("autotax_my_entitlements_v118");
  if(error)throw error;
  // A tab focus or periodic check must not re-create MST checkboxes, plans,
  // scroll position and active settings when nothing actually changed.
  if(entitlementSnapshot(data)!==lastQuotaSnapshot){
   await refresh();
   if(window.parent!==window)window.parent.postMessage({type:'autotax:share-refresh'},location.origin);
  }
 }catch(error){
  console.warn('AutoTax: chưa cập nhật được quyền sử dụng nền:',error.message||error);
 }finally{quotaProbeBusy=false}
}
// Focusing another browser tab is NOT a request to reload the User portal.
// Keep a low-frequency background quota check, skipping hidden pages and edits.
setInterval(()=>{void refreshShareBalances()},30000);
document.addEventListener('autotax-share-msts-changed',()=>{lastQuotaRefresh=0;void refreshShareBalances()});
window.addEventListener('focus',()=>{void refreshShareBalances()});
// Reconcile pending payments immediately when returning to this tab.
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden&&paymentOrder&&!paymentOrder.completed)void checkPaymentStatus();
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshShareBalances()});
// A cross-tab SIGNED_OUT event must not force a full-page redirect or leave
// account details exposed. Confirm the session, then hide the workspace only.
client.auth.onAuthStateChange((event,session)=>{
 if(legalCheckoutPending&&(event==='SIGNED_OUT'||(session?.user?.id&&session.user.id!==legalCheckoutOwner))){
  legalCheckoutOwner='';const d=$('atLegalCheckoutDialog');if(d?.open)d.close('cancel');
 }
 if(event==='SIGNED_OUT'){
  queueMicrotask(async()=>{
   const {data,error}=await client.auth.getSession().catch(e=>({error:e,data:null}));
   if(error||data?.session)return;
   state=null;lastQuotaSnapshot='';packageRenderKey='';cloudOfferKey='';cloudOfferExpiresAt=0;cloudOfferLoading=false;cloudOfferRequest++;cloudCatalogFlight=null;cloudCatalogFlightKey=null;
   preparePackageView('');
   $("dashboard").hidden=true;
   $("accountSessionPending").hidden=true;
  });
 }else if(event==='SIGNED_IN'&&session?.user&&!state&&!checking){
  queueMicrotask(()=>{void refresh()});
 }
});
window.AutoTaxCustomerRefresh=refresh;
refresh();
})();
