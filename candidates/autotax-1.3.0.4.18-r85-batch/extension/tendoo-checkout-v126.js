/* AutoTax TENDOO365 production checkout (Chrome Side Panel).
 * Uses the existing signed-in AutoTax user session; never stores banking
 * secrets or pretends a paid license when checkout/RPC is unavailable.
 */
const validMst=v=>/^(?:\d{10}|\d{12}|\d{13})$/.test(String(v||''));
const fmt=n=>Number(n).toLocaleString('vi-VN')+'đ';
const contract=()=>globalThis.AutoTaxContract?.supabase||{};
let dlg=null,stage=null,invoiceMst='',pollTimer=0,pollOrder='',pending=false,qrUrl='',couponCode='';
const token=async()=>{
 const key=globalThis.AutoTaxContract?.auth?.sessionKey||'autotax_license_session_v1';
 const row=(await chrome.storage.local.get(key))[key];
 return row?.access_token||'';
};
const text=(id,s)=>{const el=document.getElementById(id);if(el)el.textContent=String(s||'')};
function stop(){if(pollTimer){clearTimeout(pollTimer);pollTimer=0}pollOrder=''}
function create(){
 if(dlg)return;
 dlg=document.getElementById('autotaxTendoo365Dialog');
 if(!dlg)throw Error('Không tìm thấy popup TENDOO365.');
 stage=document.createElement('section');stage.id='autotaxTendooCheckoutStage';stage.hidden=true;
 dlg.className='license-gift-dialog';
 dlg.style.cssText='max-width:min(95vw,430px);width:100%';
 stage.innerHTML='<h2 id="autotaxTendooCheckoutTitle">Thanh toán TENDOO365</h2>'+ 
  '<p id="autotaxTendooCheckoutDetail"></p>'+
  '<p id="autotaxTendooCheckoutPrice"></p>'+
  '<div id="autotaxTendooCheckoutQr" hidden>'+
  '<img id="autotaxTendooCheckoutQrImg" alt="QR chuyển khoản TENDOO365" '+
  'style="max-width:240px;width:100%;display:block;margin:auto">'+
  '<p id="autotaxTendooCheckoutBank" style="white-space:pre-line"></p>'+ 
  '<button id="autotaxTendooCheckoutDownload" type="button" hidden>Tải QR</button></div>'+
  '<div class="license-coupon" style="margin:12px 0">'+
  '<label for="autotaxTendooCheckoutCoupon">Mã giảm giá</label>'+
  '<input id="autotaxTendooCheckoutCoupon" type="text" autocomplete="off" maxlength="32" '+
  'placeholder="Nhập mã giảm giá" style="display:block;width:100%;box-sizing:border-box;margin:7px 0">'+
  '<button id="autotaxTendooCheckoutApplyCoupon" type="button">Áp dụng mã</button>'+
  '<small id="autotaxTendooCheckoutCouponStatus" role="status" style="display:block;margin:6px 0"></small></div>'+
  '<p id="autotaxTendooCheckoutStatus" role="status"></p>'+
  '<div class="license-buttons">'+
  '<button id="autotaxTendooCheckoutBuy" type="button">Tạo lại QR</button>'+
  '<button id="autotaxTendooCheckoutClose" type="button">Đóng</button></div>';
 dlg.append(stage);
 stage.querySelector('#autotaxTendooCheckoutApplyCoupon').addEventListener('click',()=>{
  const entered=stage.querySelector('#autotaxTendooCheckoutCoupon').value.trim().toUpperCase();
  if(entered&&!/^[A-Z0-9_-]{3,32}$/.test(entered)){
   text('autotaxTendooCheckoutCouponStatus','Mã giảm giá không hợp lệ.');return;
  }
  couponCode=entered;
  text('autotaxTendooCheckoutCouponStatus',entered?
   'Đang xác minh mã giảm giá trên máy chủ…':'Đã bỏ mã giảm giá.');
  void buy();
 });
 stage.querySelector('#autotaxTendooCheckoutClose').addEventListener('click',()=>dlg.close());
 dlg.querySelector('#autotaxTendooCheckoutBuy').addEventListener('click',()=>void buy());
 dlg.querySelector('#autotaxTendooCheckoutDownload').addEventListener('click',async()=>{
  if(!qrUrl||!/^https:\/\/img\.vietqr\.io\/image\//.test(qrUrl))return;
  try{
   await chrome.downloads.download({
    url:qrUrl,filename:'QR_TENDOO365_'+invoiceMst+'.png',saveAs:true
   });
  }catch(error){text('autotaxTendooCheckoutStatus','Không tải được QR: '+String(error.message||error))}
 });
 dlg.addEventListener('close',()=>{
  stop();couponCode='';stage.hidden=true;
  for(const child of dlg.children)if(child!==stage)child.hidden=false;
 });
}
async function request(url,body){
 const cfg=contract(),auth=await token();
 if(!auth||!/https:\/\/[a-z0-9-]+\.supabase\.co/.test(String(cfg.url||''))||
  !cfg.publishableKey)throw Error('Vui lòng đăng nhập AutoTax và kiểm tra kết nối.');
 const response=await fetch(url,{
  method:'POST',headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth,
   'Content-Type':'application/json'},body:JSON.stringify(body),
  signal:AbortSignal.timeout(12000),cache:'no-store'
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok){
  const errors={
   mst_mode_required:'Hãy chuyển Chế độ sử dụng sang MST rồi mua lại.',
   mst_not_authorized:'MST chưa liên kết với tài khoản AutoTax này.',
   too_many_pending_tendoo_orders:'Đã có 3 đơn QR đang chờ. Hãy dùng QR còn hạn hoặc đợi hết hạn.',
   tendoo_sale_not_ready:'Gói TENDOO365 đang tạm dừng mở bán.',
   sepay_channel_disabled:'Kênh thanh toán chưa sẵn sàng; không chuyển tiền.',
   invalid_checkout_scope:'Hồ sơ MST không hợp lệ.',
   coupon_invalid_or_expired:'Mã giảm giá không hợp lệ, chưa hiệu lực hoặc đã hết hạn.',
   coupon_limit_reached:'Mã giảm giá đã hết lượt sử dụng.',
   coupon_amount_not_eligible:'Mã giảm giá không áp dụng được cho giá trị này.',
   coupon_already_redeemed_for_mst:'Mã miễn phí đã được sử dụng cho MST này.',
   old_order_not_replaceable:'Đơn QR trước không thể thay thế; kiểm tra lại đơn đang chờ.'
  };
  throw Error(errors[String(data?.error||'')]||
   'Máy chủ chưa xác nhận đơn TENDOO365 (HTTP '+response.status+'). Không chuyển tiền.');
 }
 return data;
}
async function open(mst){
 create();stop();invoiceMst=String(mst||'');qrUrl='';couponCode='';
 for(const child of dlg.children)child.hidden=child!==stage;
 stage.hidden=false;
 stage.querySelector('#autotaxTendooCheckoutCoupon').value='';
 text('autotaxTendooCheckoutCouponStatus','');
 document.getElementById('autotaxTendooCheckoutQr').hidden=true;
 document.getElementById('autotaxTendooCheckoutDownload').hidden=true;
 text('autotaxTendooCheckoutDetail','MST đang tra cứu: '+invoiceMst);
 text('autotaxTendooCheckoutPrice','Đang kiểm tra giá gói…');
 text('autotaxTendooCheckoutStatus','');
 if(!dlg.open)dlg.showModal();
 if(!validMst(invoiceMst)){text('autotaxTendooCheckoutStatus','Hãy chọn MST hợp lệ trước khi mua gói.');return}
 // A user already clicked Mua gói in the plan dialog: request a real QR
 // immediately, without another confirm/button click.
 void buy();
 try{
  const cfg=contract(),auth=await token();
  if(!auth)throw Error('Chưa đăng nhập.');
  const resp=await fetch(cfg.url+'/rest/v1/rpc/autotax_tendoo_catalog_v126',{
   method:'POST',headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth,
    'Content-Type':'application/json'},body:'{}',
   signal:AbortSignal.timeout(8000),cache:'no-store'});
  if(!resp.ok)throw Error('Gói chưa mở bán');
  const p=await resp.json();
  if(p?.code!=='TENDOO365')throw Error('Chưa có gói đồng bộ');
  text('autotaxTendooCheckoutPrice','TENDOO365 · '+fmt(p.price_vnd)+
   ' / '+p.validity_days+' ngày');
 }catch{text('autotaxTendooCheckoutPrice','Gói TENDOO365 chưa được kích hoạt trên máy chủ.')}
}
async function buy(){
 if(pending||!validMst(invoiceMst))return;
 const mst=invoiceMst;
 const existingOrder=pollOrder||'';
 const existingQrVisible=!document.getElementById('autotaxTendooCheckoutQr').hidden;
 pending=true;document.getElementById('autotaxTendooCheckoutBuy').disabled=true;
 text('autotaxTendooCheckoutStatus','Đang tạo đơn đúng MST '+mst+'…');
 document.getElementById('autotaxTendooCheckoutQr').hidden=true;
 try{
  const cfg=contract();
  const body={mst,...(couponCode?{coupon_code:couponCode}:{}),
   ...(existingOrder?{replace_order_id:existingOrder}:{})};
  const data=await request(cfg.url+'/functions/v1/autotax-tendoo-checkout-v126',body);
  if(data?.success!==true||data?.mst!==mst)throw Error('Máy chủ chưa tạo đơn hợp lệ.');
  if(data.auto_activated===true){
   if(!couponCode||data.coupon_code!==couponCode||data.amount_vnd!==0||
      !/^[0-9a-f-]{36}$/i.test(String(data.entitlement_id||'')))
    throw Error('Máy chủ chưa xác nhận quyền miễn phí.');
   // A successful coupon grant is checked again against the same user's MST.
   const conf=contract(),auth=await token();
   const verify=await fetch(conf.url+'/rest/v1/rpc/autotax_tendoo_entitlement_v125',{
    method:'POST',headers:{apikey:conf.publishableKey,Authorization:'Bearer '+auth,
      'Content-Type':'application/json'},body:JSON.stringify({p_mst:mst}),
    signal:AbortSignal.timeout(8000),cache:'no-store'});
   const right=await verify.json().catch(()=>null);
   if(!verify.ok||right?.allowed!==true||right?.mst!==mst)
    throw Error('Máy chủ đã ghi nhận mã giảm giá nhưng quyền MST chưa kiểm chứng được. Không thao tác lại.');
   stop();qrUrl='';
   document.getElementById('autotaxTendooCheckoutQr').hidden=true;
   text('autotaxTendooCheckoutCouponStatus','✓ Đã áp dụng '+couponCode+' · giảm '+fmt(data.discount_amount_vnd)+'.');
   text('autotaxTendooCheckoutPrice','TENDOO365 · Đã kích hoạt miễn phí cho MST '+mst);
   text('autotaxTendooCheckoutStatus','✓ Gói đã kích hoạt 365 ngày cho MST '+mst+'. Hạn đến '+new Date(right.expires_at).toLocaleDateString('vi-VN')+'.');
   return;
  }
  const p=data.payment||{},amount=Number(p.amount_vnd),exp=Date.parse(p.expires_at);
  if(!Number.isSafeInteger(amount)||amount<1000||amount>100000000||
   !/^[A-Z0-9]{2,16}$/.test(p.bank_code||'')||
   !/^[0-9]{6,25}$/.test(p.bank_account||'')||
   !/^TDO[0-9A-F]{14}$/.test(p.transfer_content||'')||
   !(exp>Date.now())||!/^[0-9a-f-]{36}$/i.test(data.order_id||''))
    throw Error('Phản hồi QR chưa đủ điều kiện xác thực.');
  const qs=new URLSearchParams({amount:String(amount),addInfo:p.transfer_content,
   accountName:String(p.account_name||'')});
  qrUrl='https://img.vietqr.io/image/'+encodeURIComponent(p.bank_code)+'-'+
   encodeURIComponent(p.bank_account)+'-compact2.png?'+qs;
  document.getElementById('autotaxTendooCheckoutQrImg').src=qrUrl;
  document.getElementById('autotaxTendooCheckoutDownload').hidden=false;
  text('autotaxTendooCheckoutBank','MST: '+mst+'\nSố tiền: '+fmt(amount)+
   '\nNgân hàng: '+p.bank_code+'\nSố tài khoản: '+p.bank_account+
   '\nNội dung: '+p.transfer_content+'\nHạn QR: '+new Date(exp).toLocaleString('vi-VN'));
  document.getElementById('autotaxTendooCheckoutQr').hidden=false;
  text('autotaxTendooCheckoutCouponStatus',data.coupon_code?
    '✓ Áp dụng '+data.coupon_code+' · giảm '+fmt(data.discount_amount_vnd)+'.':'');
  text('autotaxTendooCheckoutPrice',data.coupon_code?
   'Giá gốc '+fmt(data.original_amount_vnd)+' · Còn '+fmt(amount):'TENDOO365 · '+fmt(amount));
  text('autotaxTendooCheckoutStatus','Chờ SePay xác minh thanh toán. Không chuyển sai số tiền/nội dung.');
  poll(mst,data.order_id,exp);
 }catch(e){
  const m=String(e.message||e);
  text('autotaxTendooCheckoutStatus',couponCode?'Mã giảm giá chưa được máy chủ xác nhận. Không tạo QR sai tiền. '+m:m);
  text('autotaxTendooCheckoutCouponStatus',couponCode?'Mã chưa được xác nhận; đơn trước vẫn còn nguyên.':'');
  if(existingQrVisible)document.getElementById('autotaxTendooCheckoutQr').hidden=false;
 }
 finally{pending=false;document.getElementById('autotaxTendooCheckoutBuy').disabled=false}
}
function poll(mst,id,exp){
 stop();pollOrder=id;
 async function tick(){
  if(pollOrder!==id||!dlg.open||invoiceMst!==mst)return;
  if(Date.now()>=exp){text('autotaxTendooCheckoutStatus',
   'QR đã hết hạn. Nếu đã chuyển khoản, cần đối soát; không tự thanh toán hai lần.');return}
  try{
   const cfg=contract(),auth=await token();
   const params=new URLSearchParams({select:'status',id:'eq.'+id,mst:'eq.'+mst,limit:'1'});
   const r=await fetch(cfg.url+'/rest/v1/autotax_tendoo_orders_v125?'+params,{
    headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth},
    signal:AbortSignal.timeout(7000),cache:'no-store'});
   if(r.ok){
    const rows=await r.json();
    if(rows[0]?.status==='paid'){
     // Payment record alone is not authority; verify exact MST grant first.
     const granted=await fetch(cfg.url+'/rest/v1/rpc/autotax_tendoo_entitlement_v125',{
       method:'POST',headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+auth,
       'Content-Type':'application/json'},body:JSON.stringify({p_mst:mst}),
       signal:AbortSignal.timeout(7000),cache:'no-store'});
     const grant=await granted.json().catch(()=>null);
     if(granted.ok&&grant?.allowed===true&&grant.mst===mst){
      text('autotaxTendooCheckoutStatus','✓ SePay đã xác nhận thanh toán. TENDOO365 đã kích hoạt cho MST '+mst+'.');
      stop();
     }else{
      text('autotaxTendooCheckoutStatus','Đơn đã thanh toán, quyền đang chờ đối soát. Không chuyển khoản lần nữa.');
      pollTimer=setTimeout(tick,8000);
     }
     return;
    }
   }
  }catch{/* no frontend success on network error */}
  pollTimer=setTimeout(tick,8000);
 }
 pollTimer=setTimeout(tick,8000);
}
export {open as openTendooCheckout};
