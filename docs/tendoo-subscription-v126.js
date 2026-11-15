/* AutoTax TENDOO365 Candidate purchase UI for Web/PWA.
 * Paid entitlement is checked on Supabase for the currently selected MST.
 * Never invent QR/payment amounts, never flip local access to "paid".
 */
(()=>{'use strict';
if(window.AutoTaxTendooSubscription)return;
const validMst=v=>/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/.test(String(v||''));
const money=v=>Number(v).toLocaleString('vi-VN')+'đ';
let currentMst='',pollTimer=0,pollExpires=0,pollId='',busy=false;
const $=id=>document.getElementById(id);
const client=()=>window.AutoTaxSharedClient;
const text=(id,value)=>{const el=$(id);if(el)el.textContent=String(value||'')};
function create(){
 if($('autotaxTendooPlanDialog'))return;
 const dialog=document.createElement('dialog');dialog.id='autotaxTendooPlanDialog';
 dialog.setAttribute('aria-labelledby','autotaxTendooPlanTitle');
 dialog.style.cssText='border:1px solid #fecdd3;border-radius:16px;padding:22px;max-width:min(94vw,465px);width:100%;background:#fff;color:#26151a;box-shadow:0 12px 55px #2005';
 const title=document.createElement('h2');title.id='autotaxTendooPlanTitle';title.textContent='Gói đồng bộ nhập kho Tendoo';
 const desc=document.createElement('p');desc.id='autotaxTendooPlanMessage';
 const price=document.createElement('p');price.id='autotaxTendooPlanPrice';
 const status=document.createElement('p');status.id='autotaxTendooPlanStatus';status.setAttribute('role','status');
 const qr=document.createElement('div');qr.id='autotaxTendooQr';qr.hidden=true;
 const img=document.createElement('img');img.id='autotaxTendooQrImage';img.alt='Mã QR chuyển khoản TENDOO365';img.style.cssText='max-width:245px;width:100%;display:block;margin:8px auto';
 const detail=document.createElement('p');detail.id='autotaxTendooQrDetail';detail.style.whiteSpace='pre-line';
 qr.append(img,detail);
 const actions=document.createElement('div');actions.style.cssText='display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap';
 const close=document.createElement('button');close.type='button';close.textContent='Đóng';close.className='secondary';
 const buy=document.createElement('button');buy.type='button';buy.id='autotaxTendooBuy';buy.textContent='Mua gói';
 close.addEventListener('click',()=>dialog.close());
 buy.addEventListener('click',()=>void purchase());
 actions.append(close,buy);dialog.append(title,desc,price,status,qr,actions);
 dialog.addEventListener('close',()=>{stopPoll();busy=false});
 document.body.append(dialog);
}
function stopPoll(){if(pollTimer){clearTimeout(pollTimer);pollTimer=0}pollId=''}
function setBusy(value){busy=value;const b=$('autotaxTendooBuy');if(b)b.disabled=value}
async function plan(){
 const {data,error}=await client().rpc('autotax_tendoo_catalog_v126');
 if(error||!data||data.code!=='TENDOO365')return null;
 return data;
}
async function open(mst,reason=''){
 create();stopPoll();
 if(!validMst(mst)){text('autotaxTendooPlanStatus','Chưa chọn MST hợp lệ.');return false}
 currentMst=String(mst);
 text('autotaxTendooPlanMessage','MST '+currentMst+' chưa có gói đồng bộ Tendoo. '+String(reason||''));
 text('autotaxTendooPlanPrice','Đang lấy giá gói từ máy chủ…');
 text('autotaxTendooPlanStatus','');
 $('autotaxTendooQr').hidden=true;
 if(!$('autotaxTendooPlanDialog').open)$('autotaxTendooPlanDialog').showModal();
 try{
  const p=await plan();
  text('autotaxTendooPlanPrice',p?
   'TENDOO365 · '+money(p.price_vnd)+' / '+p.validity_days+' ngày / MST':
   'Gói TENDOO365 hiện chưa được mở bán trên máy chủ.');
 }catch{text('autotaxTendooPlanPrice','Chưa kết nối được danh mục gói.')}
 return true;
}
async function check(mst,{promptIfMissing=true}={}){
 const m=String(mst||'');
 if(!validMst(m)){if(promptIfMissing)await open(m,'MST không hợp lệ.');return false}
 try{
  if(!client())throw Error('Chưa đăng nhập AutoTax');
  const {data,error}=await client().rpc('autotax_tendoo_entitlement_v125',{p_mst:m});
  if(error)throw error;
  if(data?.allowed===true&&data?.package_code==='TENDOO365'&&
   data?.mst===m&&data?.mode==='mst'&&Date.parse(data?.expires_at)>Date.now())return true;
  if(promptIfMissing)await open(m,'');
 }catch{
  if(promptIfMissing)await open(m,'Chưa xác minh được quyền sử dụng với Supabase.');
 }
 return false;
}
async function purchase(){
 if(busy||!validMst(currentMst))return;
 const mst=currentMst;
 if(!window.confirm('Anh/chị muốn mua gói đồng bộ Tendoo cho MST '+mst+' phải không?'))return;
 setBusy(true);text('autotaxTendooPlanStatus','Đang tạo đơn hàng cho MST '+mst+'…');
 $('autotaxTendooQr').hidden=true;
 try{
  const c=client();if(!c)throw Error('Vui lòng đăng nhập AutoTax.');
  const {data,error}=await c.functions.invoke('autotax-tendoo-checkout-v126',{body:{mst}});
  if(error||data?.success!==true||data?.mst!==mst)throw Error(
   'Máy chủ chưa sẵn sàng tạo đơn Tendoo. Chưa có QR hoặc giao dịch nào được xác nhận.');
  const p=data.payment||{},v=Number(p.amount_vnd),expires=Date.parse(p.expires_at);
  if(!Number.isSafeInteger(v)||v<1000||v>100000000||
   !/^[A-Z0-9]{2,16}$/.test(String(p.bank_code||''))||
   !/^[0-9]{6,25}$/.test(String(p.bank_account||''))||
   !/^TDO[0-9A-F]{14}$/.test(String(p.transfer_content||''))||
   !(expires>Date.now())||
   !/^[a-f0-9-]{36}$/i.test(String(data.order_id||'')))
    throw Error('Dữ liệu ngân hàng hoặc đơn hàng chưa được máy chủ xác minh.');
  const qs=new URLSearchParams({amount:String(v),addInfo:String(p.transfer_content),
   accountName:String(p.account_name||'')});
  $('autotaxTendooQrImage').src='https://img.vietqr.io/image/'+
   encodeURIComponent(p.bank_code)+'-'+encodeURIComponent(p.bank_account)+
   '-compact2.png?'+qs;
  text('autotaxTendooQrDetail','MST: '+mst+'\nSố tiền: '+money(v)+
   '\nNgân hàng: '+p.bank_code+'\nSố tài khoản: '+p.bank_account+
   '\nNội dung: '+p.transfer_content+'\nHạn QR: '+new Date(expires).toLocaleString('vi-VN'));
  $('autotaxTendooQr').hidden=false;
  text('autotaxTendooPlanStatus','Vui lòng chuyển đúng số tiền và nội dung trên QR. Đang chờ hệ thống xác nhận thanh toán…');
  pollExpires=expires;pollId=data.order_id;
  schedulePoll(mst,data.order_id,expires);
 }catch(e){text('autotaxTendooPlanStatus',e?.message||'Chưa tạo được QR; không chuyển khoản thủ công.')}
 finally{setBusy(false)}
}
function schedulePoll(mst,orderId,expires){
 stopPoll();pollId=orderId;pollExpires=expires;
 async function tick(){
  if(pollId!==orderId||currentMst!==mst||!$('autotaxTendooPlanDialog')?.open)return;
  if(Date.now()>=expires){text('autotaxTendooPlanStatus','QR đã hết hạn. Nếu đã chuyển khoản, vui lòng chờ đối soát; không tự chuyển khoản lần nữa.');return}
  try{
   const {data,error}=await client().from('autotax_tendoo_orders_v125').select('status').eq('id',orderId).eq('mst',mst).maybeSingle();
   if(error)throw error;
   if(data?.status==='paid'){
    const ready=await check(mst,{promptIfMissing:false});
    if(ready){text('autotaxTendooPlanStatus','Thanh toán đã được xác nhận và quyền TENDOO365 đã cấp cho MST '+mst+'.');
     window.dispatchEvent(new CustomEvent('autotax-tendoo-entitlement-updated',{detail:{mst}}));return}
    text('autotaxTendooPlanStatus','Đã ghi nhận thanh toán, đang đối soát quyền. Không thanh toán lần hai.');return;
   }
  }catch{ /* network failures are not a paid state */ }
  pollTimer=setTimeout(tick,5000);
 }
 pollTimer=setTimeout(tick,5000);
}
window.AutoTaxTendooSubscription=Object.freeze({check,open,
 selectedMst:()=>String($('mstFree')?.value||$('mst')?.value||'').trim()});
})();
