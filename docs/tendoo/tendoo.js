/* AutoTax Tendoo Web 1.2.30.5 Candidate: full homepage clone.
 * Uses existing WebResults selection, SKU, encrypted catalog cache and Supabase.
 * No new user database, no Tendoo POST and no privileged keys in frontend.
 */
(()=>{
'use strict';
if(window.__AutoTaxTendooWorkspaceV12305)return;
window.__AutoTaxTendooWorkspaceV12305=true;
const el=id=>document.getElementById(id);
const state={user:null,mst:''};
const statusBox=el('tendooWebStatus');
function status(message,error=false){
 if(!statusBox)return;
 statusBox.textContent=String(message||'');
 statusBox.dataset.error=error?'true':'false';
}
function selectedMst(){
 const raw=String(el('mstFree')?.value||el('mst')?.value||'').trim();
 return /^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/.test(raw)?raw:'';
}
function shopKey(){
 if(!state.user?.id||!state.mst)return null;
 return 'autotax:tendoo:store-candidate:'+state.user.id+':'+state.mst;
}
function clearShop(){
 el('tendooWebShopName').value='';
 el('tendooWebShopPhone').value='';
}
function restoreShop(){
 clearShop();
 const key=shopKey();if(!key)return;
 try{
  const saved=JSON.parse(sessionStorage.getItem(key)||'null');
  if(saved&&typeof saved==='object'&&typeof saved.phone==='string'){
   el('tendooWebShopPhone').value=saved.phone.slice(0,15);
   el('tendooWebShopName').value=String(saved.name||'').slice(0,160);
  }
 }catch{}
}
// UI safety guard only. Real invoice authorization remains on the
// authenticated AutoTax GDT/Team Mode backend, not in browser JavaScript.
function selectedPurchaseScope(){
 const mst=selectedMst();
 try{
  const result=window.WebResults?.exportRows?.()||[];
  if(!Array.isArray(result))return {valid:[],mismatched:0};
  const purchases=result.filter(r=>r?.kind==='purchase');
  const valid=purchases.filter(r=>
    mst&&String(r.nmmst||'').replace(/[^0-9]/g,'')===mst);
  return {valid,mismatched:purchases.length-valid.length};
 }catch{return {valid:[],mismatched:0}}
}
function selectedPurchases(){return selectedPurchaseScope().valid}
function renderScope(){
 const visible=!el('results')?.hidden;
 const rows=visible?selectedPurchases():[];
 // Web exportRows intentionally expands an empty checkbox selection to all.
 // Direct Tendoo mutations must use explicit selectedRows + server invoice proof.
 const explicit=visible?(window.WebResults?.selectedRows?.()||[])
  .filter(r=>r?.kind==='purchase'&&state.mst&&
   String(r.nmmst||'').replace(/[^0-9]/g,'')===state.mst):[];
 el('tendooWebScope').textContent=!visible?
  'Tra cứu hóa đơn trước; sau đó chọn hóa đơn mua vào để lập file Tendoo.':
  !rows.length?'Chưa có hóa đơn mua vào đúng MST hiện tại.':
  explicit.length?
   'Đã tick '+explicit.length+' hóa đơn mua vào · phạm vi xuất file Web: '+rows.length+' hóa đơn.':
   'Chưa tick hóa đơn riêng. Xuất file Web sẽ sử dụng '+rows.length+
    ' hóa đơn mua vào đang lọc; nhập trực tiếp sau này bắt buộc phải tick và được backend xác minh.';
}
function renderAccount(){
 el('tendooWebAccount').textContent=state.user?
  'AutoTax: '+String(state.user.email||'Đã đăng nhập')+
  ' · MST: '+(state.mst||'chưa chọn'):
  'Chưa đăng nhập AutoTax. Phiên đăng nhập dùng chung với trang chủ.';
 renderScope();
}
async function refreshSession(){
 const client=window.AutoTaxSharedClient;
 if(!client?.auth){state.user=null;clearShop();state.mst='';renderAccount();return}
 try{
  const {data,error}=await client.auth.getSession();
  if(error)throw error;
  const user=data?.session?.user||null;
  const priorUser=state.user?.id||null,priorMst=state.mst;
  state.user=user;state.mst=selectedMst();
  if(priorUser!==user?.id||priorMst!==state.mst)restoreShop();
  renderAccount();
 }catch{
  state.user=null;state.mst='';clearShop();renderAccount();
 }
}
async function delegate(nativeId){
 await refreshSession();
 if(!state.user){status('Đăng nhập AutoTax ở phía trên để tiếp tục.',true);return}
 if(!state.mst){status('Chọn MST hợp lệ trước khi dùng Tendoo.',true);return}
 // Every Tendoo workspace entry point must verify the server-bound MST
 // before accessing imported stock actions, not just the final file export.
 const gate=window.AutoTaxTendooSubscription;
 if(!gate||!await gate.check(state.mst))return;
 const original=el(nativeId);
 if(!original){status('Bộ xử lý Web chưa khởi tạo: '+nativeId,true);return}
 if(nativeId==='stockMapBtn'&&original.hidden){
  status('Cần tra cứu hóa đơn và cập nhật danh mục trước khi liên kết SKU.',true);return;
 }
 if(nativeId==='stockCreateProductsBtn'&&original.hidden){
  status('Chưa phát hiện sản phẩm thiếu SKU. Hãy cập nhật danh mục và chọn hóa đơn mua vào.',true);return;
 }
 const purchaseScope=selectedPurchaseScope();
 if(nativeId!=='stockSkuOpen'&&purchaseScope.mismatched>0){
  status('Có hóa đơn thuộc MST khác hoặc thiếu MST người mua. Tra cứu lại trước khi xuất.',true);return;
 }
 if(nativeId!=='stockSkuOpen'&&(el('results')?.hidden||!purchaseScope.valid.length)){
  status('Hãy tra cứu và chọn hóa đơn mua vào trước khi tạo file nhập hàng.',true);return;
 }
 if(el('stockPlatform')?.value!=='tendoo'){
  el('stockPlatform').value='tendoo';
  el('stockPlatform').dispatchEvent(new Event('change',{bubbles:true}));
 }
 original.click();
 status(nativeId==='stockSkuOpen'?'Đã mở danh mục SKU của Web AutoTax.':
  'Đã chuyển thao tác sang bộ xử lý nhập kho dùng chung. Xem kết quả tại khu vực hóa đơn.');
}
function saveShop(){
 if(!state.user?.id||!state.mst){status('Đăng nhập AutoTax và chọn MST trước khi lưu.',true);return}
 const phone=el('tendooWebShopPhone').value.replace(/[^0-9]/g,'');
 const name=el('tendooWebShopName').value.replace(/\s+/g,' ').trim();
 if(!/^0[0-9]{9,10}$/.test(phone)){
  status('SĐT cửa hàng phải có 10–11 chữ số và bắt đầu bằng 0.',true);return;
 }
 try{
  sessionStorage.setItem(shopKey(),JSON.stringify({name:name.slice(0,160),phone}));
  status('Đã lưu thông tin chỉ trên phiên trình duyệt này. SĐT chưa được Tendoo xác minh.');
 }catch{status('Trình duyệt không cho lưu dữ liệu phiên. Thông tin sẽ mất khi đóng trang.',true)}
}
function init(){
 const mapped={
  tendooWebCatalog:'stockSkuOpen',
  tendooWebMapSku:'stockMapBtn',
  tendooWebExportProducts:'stockCreateProductsBtn',
  tendooWebExportStock:'stockDownloadBtn'
 };
 for(const [button,nativeId] of Object.entries(mapped))
  el(button)?.addEventListener('click',()=>void delegate(nativeId));
 el('tendooWebSaveShop')?.addEventListener('click',saveShop);
 const onMstChange=()=>{const next=selectedMst();if(next!==state.mst){
  state.mst=next;restoreShop();renderAccount();
 }};
 el('mstFree')?.addEventListener('change',onMstChange);
 el('mst')?.addEventListener('change',onMstChange);
 document.addEventListener('autotax-web-user-ready',()=>void refreshSession());
 document.addEventListener('autotax-team-msts-revoked',()=>void refreshSession());
 for(const event of ['change','click']){
  el('resultRows')?.addEventListener(event,renderScope);
  el('visibleKind')?.addEventListener(event,renderScope);
  el('visibleMonth')?.addEventListener(event,renderScope);
 }
 const scopeText=el('selectionCount');
 if(scopeText&&typeof MutationObserver==='function'){
  const observer=new MutationObserver(renderScope);
  observer.observe(scopeText,{subtree:true,characterData:true,childList:true});
  window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
 }
 window.AutoTaxSharedClient?.auth?.onAuthStateChange?.(
  ()=>queueMicrotask(()=>void refreshSession()));
 void refreshSession();
}
if(document.readyState==='loading')
 document.addEventListener('DOMContentLoaded',init,{once:true});
else init();
})();