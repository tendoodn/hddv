/* AutoTax TENDOO365 production checkout: validated orders and MST-bound entitlements. */
(()=>{
'use strict';
if(window.__AutoTaxTendooCheckoutV126)return;
window.__AutoTaxTendooCheckoutV126=true;
const client=window.AutoTaxSharedClient,root=document.getElementById('tendoo365SaleContainer');
if(!client||!root)return;
// The .grid author CSS must not override the HTML hidden attribute.
root.style.display='none';
const elem=(tag,content)=>{const e=document.createElement(tag);if(content!==undefined)e.textContent=content;return e};
const allowedMst=s=>/^(?:\d{10}|\d{12}|\d{13})$/.test(String(s||''));
const money=n=>Number(n).toLocaleString('vi-VN')+'đ';
const card=elem('div');card.className='plan';
const title=elem('h3','TENDOO365 · Đồng bộ nhập kho Tendoo');
const price=elem('strong','Đang đọc giá…');price.className='price';
const note=elem('p','Đang kiểm tra điều kiện mở bán…');note.className='muted';
const button=elem('button','Chưa mở thanh toán');button.type='button';button.disabled=true;
card.append(title,elem('p','Gói theo MST, thời hạn 365 ngày. Chỉ được cấp quyền sau khi máy chủ xác minh thanh toán.'),price,note,button);
root.append(card);
let active=false,busy=false,generation=0,dialog=null,timer=null,currentOrderId='',currentMst='';
const validPlan=x=>x?.code==='TENDOO365'&&x.feature==='tendoo_import_stock'&&
 x.validity_days===365&&Number.isSafeInteger(x.price_vnd)&&
 x.price_vnd>=1000&&x.price_vnd<=100000000;
async function catalog(){
 const {data,error}=await client.rpc('autotax_tendoo_catalog_v126');
 if(error||!validPlan(data))throw Error('Chưa xác minh được bảng giá TENDOO365.');
 return data;
}
function cancelTimer(){if(timer){clearInterval(timer);timer=null}}
function close(){cancelTimer();currentOrderId='';currentMst='';if(dialog?.open)dialog.close()}
async function refresh(){
 const i=++generation;
 try{
  const {data:{session}}=await client.auth.getSession();
  if(i!==generation)return;
  root.hidden=!session;
  root.style.display=session?'grid':'none';
  if(!session){active=false;return}
  const data=await catalog();if(i!==generation)return;
  price.textContent=money(data.price_vnd)+' / 365 ngày';
  active=data.active===true;
  note.textContent=active?'Đang mở bán TENDOO365. Chỉ thanh toán theo QR được máy chủ xác nhận; quyền nhập hàng tính riêng theo MST.':
   'Gói TENDOO365 hiện tạm dừng mở bán.';
  button.textContent=active?'Mua TENDOO365':'Chưa mở thanh toán';
  button.disabled=!active||busy;
 }catch(error){if(i===generation){active=false;button.disabled=true;note.textContent=error.message}}
}
function buildDialog(){
 if(dialog)return dialog;
 dialog=elem('dialog');dialog.id='tendoo365CheckoutDialog';
 dialog.style.cssText='width:min(450px,92vw);padding:18px;border-radius:14px;border:1px solid #eab4c2;background:#fff;color:#222';
 const heading=elem('h2','Thanh toán TENDOO365');
 const info=elem('p','');info.id='tendoo365CheckoutInfo';
 const select=elem('select');select.id='tendoo365CheckoutMst';select.style.cssText='width:100%;padding:10px;margin:12px 0';
 const qr=elem('img');qr.id='tendoo365CheckoutQr';qr.hidden=true;qr.alt='QR thanh toán Tendoo365';qr.referrerPolicy='no-referrer';qr.style.cssText='max-width:100%;width:300px;margin:auto';
 const couponWrap=elem('div');couponWrap.style.cssText='margin:12px 0;padding:10px;border:1px solid #fecdd3;border-radius:10px';
 const couponLabel=elem('label','Mã giảm giá');couponLabel.htmlFor='tendoo365CheckoutCoupon';
 const couponInput=elem('input');couponInput.id='tendoo365CheckoutCoupon';couponInput.maxLength=32;couponInput.placeholder='Nhập mã giảm giá';couponInput.autocomplete='off';couponInput.style.cssText='width:100%;box-sizing:border-box;min-height:40px;margin:7px 0';
 const couponApply=elem('button','Áp dụng mã');couponApply.type='button';
 couponApply.id='tendoo365CheckoutApplyCoupon';
 const couponStatus=elem('small','');couponStatus.id='tendoo365CheckoutCouponStatus';couponStatus.style.cssText='display:block;margin:6px 0';
 couponWrap.append(couponLabel,couponInput,couponApply,couponStatus);
 const pay=elem('button','Tạo lại QR');pay.type='button';pay.id='tendoo365CheckoutCreate';
 const download=elem('button','Tải QR');download.type='button';download.id='tendoo365CheckoutDownload';download.hidden=true;
 const cancel=elem('button','Đóng');cancel.type='button';cancel.addEventListener('click',close);
 dialog.append(heading,select,info,qr,download,couponWrap,pay,cancel);document.body.append(dialog);
 couponApply.addEventListener('click',()=>{
  const c=couponInput.value.trim().toUpperCase();
  if(c&&!/^[A-Z0-9_-]{3,32}$/.test(c)){
   couponStatus.textContent='Mã giảm giá không hợp lệ.';return;
  }
  couponStatus.textContent=c?'Đang xác minh mã với máy chủ…':'Đã bỏ mã giảm giá.';
  void checkout(select,info,qr,pay);
 });
 dialog.addEventListener('close',cancelTimer);
 pay.addEventListener('click',()=>void checkout(select,info,qr,pay));
 download.addEventListener('click',async()=>{
  if(qr.hidden||!qr.src)return;
  try{
   const res=await fetch(qr.src,{mode:'cors',cache:'no-store'});
   if(!res.ok)throw Error('qr_download_failed');
   const blob=await res.blob();
   if(!blob.type.startsWith('image/'))throw Error('invalid_qr_image');
   const url=URL.createObjectURL(blob),a=elem('a');
   a.href=url;a.download='QR_TENDOO365_'+select.value+'.png';
   document.body.append(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),30000);
  }catch{
   // VietQR's CORS policy may prevent browser blob downloads.
   info.textContent='Trình duyệt không tải ảnh QR trực tiếp được. Hãy mở ảnh QR rồi chọn Lưu ảnh.';
   window.open(qr.src,'_blank','noopener');
  }
 });
 return dialog;
}
async function open(){
 if(!active||busy)return;
 const d=buildDialog(),list=d.querySelector('#tendoo365CheckoutMst'),
  info=d.querySelector('#tendoo365CheckoutInfo'),qr=d.querySelector('#tendoo365CheckoutQr'),
  pay=d.querySelector('#tendoo365CheckoutCreate');
 list.replaceChildren();qr.hidden=true;qr.style.display='none';pay.disabled=true;
 currentOrderId='';currentMst='';
 d.querySelector('#tendoo365CheckoutCoupon').value='';
 d.querySelector('#tendoo365CheckoutCouponStatus').textContent='';
 d.querySelector('#tendoo365CheckoutDownload').hidden=true;
 info.textContent='Đang tải danh sách MST đã liên kết…';
 if(!d.open)d.showModal();
 try{
  const {data,error}=await client.rpc('addon_list_my_mst_assignments');
  if(error||!Array.isArray(data))throw Error('Không tải được hồ sơ MST.');
  const msts=[...new Set(data.map(x=>String(x.mst||'').replace(/\D/g,'')).filter(allowedMst))];
  if(!msts.length)throw Error('Chưa có hồ sơ MST. Vào Thông tin tài khoản để liên kết trước.');
  if(msts.length>1){
   const option=elem('option','Chọn MST cần mua gói');option.value='';list.append(option);
  }
  for(const mst of msts){const opt=elem('option',mst);opt.value=mst;list.append(opt)}
  info.textContent=msts.length===1?'MST đang tra cứu: '+msts[0]+' · TENDOO365 / 365 ngày':
    'Chọn MST cần kích hoạt TENDOO365. QR được tạo ngay khi chọn.';
  pay.disabled=msts.length!==1;
  if(msts.length===1)void checkout(list,info,qr,pay);
  else list.onchange=()=>{
   pay.disabled=!allowedMst(list.value);
   if(allowedMst(list.value))void checkout(list,info,qr,pay);
  };
 }catch(error){
  if(wasQrVisible&&prevOrder){
   qr.hidden=false;qr.style.display='block';
   dialog.querySelector('#tendoo365CheckoutDownload').hidden=false;
  }
  info.textContent=error.message
 }
}
async function checkout(select,info,qr,pay){
 if(busy||!active||!allowedMst(select.value))return;
 busy=true;pay.disabled=true;cancelTimer();
 const wasQrVisible=!qr.hidden,prevOrder=currentMst===select.value?currentOrderId:'';
 qr.hidden=true;qr.style.display='none';
 dialog.querySelector('#tendoo365CheckoutDownload').hidden=true;
 info.textContent='Đang yêu cầu đơn hàng có giá và MST do máy chủ xác minh…';
 try{
  const plan=await catalog();
  if(plan.active!==true)throw Error('Gói đang tạm đóng; không tạo đơn, không chuyển tiền.');
  const {data:{session}}=await client.auth.getSession();
  if(!session?.user?.id)throw Error('Phiên AutoTax đã hết hạn.');
  const mst=select.value;
  const coupon=dialog.querySelector('#tendoo365CheckoutCoupon').value.trim().toUpperCase();
  if(coupon&&!/^[A-Z0-9_-]{3,32}$/.test(coupon))
    throw Error('Mã giảm giá không hợp lệ.');
  const body={mst,...(coupon?{coupon_code:coupon}:{}),
   ...(prevOrder?{replace_order_id:prevOrder}:{})};
  const {data,error}=await client.functions.invoke('autotax-tendoo-checkout-v126',{body});
  if(error||data?.success!==true||data.mst!==mst){
   let reason=String(data?.error||'');
   if(error?.context&&typeof error.context.json==='function'){
    try{reason=String((await error.context.json())?.error||reason)}catch{}
   }
   const messages={
    mst_mode_required:'Hãy chuyển Chế độ sử dụng sang MST rồi tạo đơn lại.',
    mst_not_authorized:'MST chưa liên kết với tài khoản AutoTax này.',
    too_many_pending_tendoo_orders:'Đã có 3 mã QR còn hạn cho MST. Hãy dùng mã còn hạn hoặc thử lại khi hết hạn.',
    tendoo_sale_not_ready:'Gói TENDOO365 tạm dừng bán; không chuyển tiền.',
    sepay_channel_disabled:'Kênh thanh toán chưa sẵn sàng; không chuyển tiền.',
    invalid_checkout_scope:'Dữ liệu MST chưa hợp lệ.',
    coupon_invalid_or_expired:'Mã giảm giá không hợp lệ hoặc đã hết hạn.',
    coupon_limit_reached:'Mã giảm giá đã hết lượt sử dụng.',
    coupon_amount_not_eligible:'Mã không áp dụng được cho giá trị gói này.',
    coupon_already_redeemed_for_mst:'Mã miễn phí này đã sử dụng cho MST.',
    old_order_not_replaceable:'Đơn QR cũ không thể thay thế.'
   };
   throw Error(messages[reason]||'Máy chủ chưa xác nhận đơn. Không chuyển tiền.');
  }
  if(data.auto_activated===true){
   if(!coupon||data.coupon_code!==coupon||data.amount_vnd!==0||
     !/^[0-9a-f-]{36}$/i.test(String(data.entitlement_id||'')))
    throw Error('Máy chủ chưa xác nhận cấp gói bằng mã giảm giá.');
   const {data:grant,error:grantErr}=await client.rpc('autotax_tendoo_entitlement_v125',{p_mst:mst});
   if(grantErr||grant?.allowed!==true||grant.mst!==mst)
    throw Error('Đơn miễn phí đã ghi nhận, đang chờ xác minh quyền. Không áp mã lần nữa.');
   currentOrderId='';currentMst=mst;
   qr.hidden=true;qr.style.display='none';
   dialog.querySelector('#tendoo365CheckoutDownload').hidden=true;
   dialog.querySelector('#tendoo365CheckoutCouponStatus').textContent='✓ Đã áp dụng '+coupon+' · giảm '+money(data.discount_amount_vnd)+'.';
   info.textContent='✓ TENDOO365 đã kích hoạt miễn phí cho MST '+mst+
     (grant.expires_at?' · Hết hạn '+new Date(grant.expires_at).toLocaleDateString('vi-VN'):'')+'.';
   return;
  }
  const payinfo=data.payment||{};
  if(!/^[0-9a-f-]{36}$/i.test(String(data.order_id||''))||
     !/^[A-Z0-9]{2,16}$/.test(String(payinfo.bank_code||''))||
     !/^[0-9]{6,25}$/.test(String(payinfo.bank_account||''))||
     !/^TDO[0-9A-F]{14}$/.test(String(payinfo.transfer_content||''))||
     !Number.isSafeInteger(Number(payinfo.amount_vnd))||
     Number(payinfo.amount_vnd)<1000||Number(payinfo.amount_vnd)>100000000||
     !(Date.parse(String(payinfo.expires_at||''))>Date.now()))
   throw Error('Dữ liệu thanh toán không hợp lệ, không hiện QR.');
  const url=new URL('https://img.vietqr.io/image/'+payinfo.bank_code+'-'+payinfo.bank_account+'-compact2.png');
  url.searchParams.set('amount',String(payinfo.amount_vnd));
  url.searchParams.set('addInfo',payinfo.transfer_content);
  url.searchParams.set('accountName',String(payinfo.account_name||'').slice(0,100));
  qr.src=url.toString();qr.hidden=false;qr.style.display='block';
  dialog.querySelector('#tendoo365CheckoutDownload').hidden=false;
  currentOrderId=data.order_id;currentMst=mst;
  dialog.querySelector('#tendoo365CheckoutCouponStatus').textContent=data.coupon_code?
   '✓ Mã '+data.coupon_code+' · giảm '+money(data.discount_amount_vnd)+'.':'';
  info.textContent=(data.coupon_code?'Giá gốc '+money(data.original_amount_vnd)+' → còn ':'Giá ')+
   money(payinfo.amount_vnd)+' · MST '+mst+' · Nội dung '+payinfo.transfer_content+
   '. Chỉ chuyển theo QR máy chủ xác nhận.';
  const expires=Date.parse(payinfo.expires_at),orderId=data.order_id;
  timer=setInterval(()=>void (async()=>{
   if(!dialog?.open||Date.now()>=expires){cancelTimer();return}
   const {data:row,error:err}=await client.from('autotax_tendoo_orders_v125')
    .select('status').eq('id',orderId).maybeSingle();
   if(err)return;
   if(row?.status==='paid'){
    cancelTimer();qr.hidden=true;qr.style.display='none';
    // Payment and entitlement are settled in one server transaction. Verify
    // this exact MST's current authority before claiming activation in UI.
    try{
     const {data:grant,error:grantError}=await client.rpc('autotax_tendoo_entitlement_v125',{p_mst:mst});
     if(!grantError&&grant?.allowed===true&&grant.mst===mst){
      info.textContent='✓ Thanh toán thành công. TENDOO365 đã kích hoạt cho MST '+mst+
       (grant.expires_at?' · Hạn đến '+new Date(grant.expires_at).toLocaleDateString('vi-VN'):'')+'.';
     }else if(grant?.reason==='mst_mode_required'){
      info.textContent='Đơn đã thanh toán. Chuyển sang chế độ sử dụng MST để kiểm tra quyền nhập hàng. Không chuyển tiền lần nữa.';
     }else{
      info.textContent='Đã xác nhận thanh toán nhưng quyền MST chưa xác minh được. Không chuyển tiền lần nữa; liên hệ hỗ trợ để đối soát.';
     }
    }catch{info.textContent='Đã xác nhận thanh toán. Chưa đọc được quyền MST; không chuyển tiền lần nữa.'}
    void refresh();
   }
   if(['cancelled','failed','refunded'].includes(row?.status)){cancelTimer();
    qr.hidden=true;qr.style.display='none';info.textContent='Đơn không còn hiệu lực.';}
  })(),8000);
 }catch(error){info.textContent=error.message}
 finally{busy=false;pay.disabled=!active}
}
button.addEventListener('click',()=>void open());
client.auth.onAuthStateChange(()=>setTimeout(()=>void refresh(),0));
void refresh();
})();