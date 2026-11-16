/* AutoTax SePay v203: Admin-only fresh-bank and HMAC setup.
 * New bank and generated secret are never persisted in browser storage.
 * All authority and financial activation gates are enforced in Supabase.
 */
(()=>{
'use strict';
const client=window.AutoTaxSharedClient;
const $=id=>document.getElementById(id);
if(!client||!$('sepaySetupPanel'))return;
const WEBHOOK='https://lggtdlxztweyyzdcjkbg.supabase.co/functions/v1/autotax-sepay-v203';
const status=$('sepaySetupStatus'),form=$('sepayBankForm'),rotate=$('sepayRotateHmac');
const secretArea=$('sepaySecretWrap'),secretField=$('sepaySecretValue');
let secretTimeout=null,working=false;
$('sepayWebhookUrl').textContent=WEBHOOK;
function notice(message,isError=false){
 status.textContent=message;
 status.classList.toggle('error',isError);
}
function clearSecret(){
 if(secretTimeout){clearTimeout(secretTimeout);secretTimeout=null;}
 secretField.value='';
 secretArea.hidden=true;
}
async function refresh(){
 const {data,error}=await client.rpc('autotax_admin_sepay_setup_status_v203');
 if(error)throw error;
 const bank=data?.bank_configured?(String(data.bank_code||'')+' ••••'+String(data.bank_last4||'')):'Chưa thiết lập';
 const key=data?.has_webhook_secret?'Đã tạo':'Chưa tạo';
 const gate=data?.bank_enabled?'ĐANG NHẬN TIỀN':'Đang tắt – an toàn';
 notice('Tài khoản: '+bank+' | Khóa HMAC: '+key+' | Thanh toán: '+gate+
   '\nXác minh: HMAC '+(data?.hmac_verified?'đạt':'chưa')+
   ', webhook SePay '+(data?.provider_verified?'đạt':'chưa')+
   ', kiểm thử cuối '+(data?.end_to_end_verified?'đạt':'chưa')+'.');
 return data;
}
async function guarded(task){
 if(working)return;
 working=true;
 for(const id of ['sepaySaveBank','sepayRotateHmac','sepayRefreshStatus'])$(id).disabled=true;
 try{await task()}
 catch(err){notice('SePay: '+String(err?.message||err||'Không thực hiện được'),true)}
 finally{
  working=false;
  for(const id of ['sepaySaveBank','sepayRotateHmac','sepayRefreshStatus'])$(id).disabled=false;
 }
}
form.addEventListener('submit',event=>{
 event.preventDefault();
 void guarded(async()=>{
  const bank=$('sepayBankCode').value.trim().toUpperCase();
  const account=$('sepayBankNumber').value.trim();
  const holder=$('sepayBankHolder').value.trim();
  if(!/^[A-Z0-9]{2,16}$/.test(bank)||!/^[0-9]{6,25}$/.test(account)||holder.length<3||holder.length>140)
   throw Error('Kiểm tra mã ngân hàng, số tài khoản và tên người nhận.');
  const {data,error}=await client.rpc('autotax_admin_sepay_save_new_bank_v203',{
   p_bank_code:bank,p_account_number:account,p_account_name:holder
  });
  if(error)throw error;
  if(data?.success!==true)throw Error('Máy chủ chưa xác nhận lưu.');
  $('sepayBankNumber').value='';
  $('sepayBankHolder').value='';
  notice('Đã lưu tài khoản mới (đuôi '+data.account_last4+'). Kênh thanh toán vẫn tắt.');
  await refresh();
 });
});
rotate.addEventListener('click',()=>{
 if(!window.confirm('Tạo khóa HMAC mới? Mọi khóa trước sẽ hết hiệu lực. Khóa mới chỉ hiển thị một lần, hãy sao chép trực tiếp sang SePay.'))return;
 void guarded(async()=>{
  clearSecret();
  const {data,error}=await client.rpc('autotax_admin_rotate_sepay_secret_v203');
  if(error)throw error;
  if(data?.success!==true||!/^[a-f0-9]{64}$/.test(String(data.secret_key||'')))throw Error('Không tạo được khóa hợp lệ.');
  secretField.value=data.secret_key;
  secretArea.hidden=false;
  notice('Khóa HMAC mới đã được tạo. Sao chép sang SePay trước khi khóa tự ẩn sau 2 phút.');
  secretTimeout=setTimeout(clearSecret,120000);
 });
});
$('sepayCopySecret').addEventListener('click',async()=>{
 if(!secretField.value)return notice('Khóa đã ẩn. Hãy tạo khóa mới.',true);
 try{
  await navigator.clipboard.writeText(secretField.value);
  notice('Đã sao chép khóa HMAC. Dán vào SePay → Webhooks → HMAC-SHA256. Không gửi qua chat.');
 }catch{
  secretField.focus();secretField.select();
  notice('Trình duyệt chặn sao chép tự động. Hãy sao chép nội dung đang được chọn.');
 }
});
$('sepayDismissSecret').addEventListener('click',clearSecret);
$('sepayCopyWebhook').addEventListener('click',async()=>{
 try{await navigator.clipboard.writeText(WEBHOOK);notice('Đã sao chép URL webhook v203.')}
 catch{notice('Sao chép URL trong khung bên dưới để tạo webhook SePay.',true)}
});
$('sepayRefreshStatus').addEventListener('click',()=>void guarded(refresh));
void client.auth.getSession().then(({data})=>{
 if(data?.session)void refresh().catch(error=>notice('Không đọc được cấu hình SePay: '+error.message,true));
});

/* Real-bank one-time test: only a verified Admin can request a T100 trial.
 * The server enforces exact price 49000 VND, bank snapshot, ownership,
 * one active order and 10-minute expiry; public checkout remains disabled.
 */
const trialStart=$('sepayStartTrial'),trialCheck=$('sepayCheckTrial');
const trialPane=$('sepayTrialPanel'),trialStatus=$('sepayTrialStatus');
let trialOrder=null,trialTimer=null,trialChecking=false,trialStarting=false;
function stopTrialTimer(){
 if(trialTimer){clearInterval(trialTimer);trialTimer=null}
}
function trialNotice(message,error=false){
 trialStatus.textContent=message;
 trialStatus.classList.toggle('error',error);
}
function trialTick(){
 if(!trialOrder)return;
 const remaining=Math.max(0,Date.parse(trialOrder.expires_at)-Date.now());
 const clock=$('sepayTrialCountdown');
 if(remaining===0){
  clock.textContent='HẾT HẠN – KHÔNG CHUYỂN TIỀN';
  $('sepayTrialQr').hidden=true;
  trialNotice('QR đã hết hạn. Không chuyển tiền theo mã này. Bấm Tạo QR thử để nhận mã mới.',true);
  // Expired QR: prohibit payment, but permit checking transfers made before expiry.
  trialCheck.disabled=false;
  stopTrialTimer();
  return;
 }
 const mm=Math.floor(remaining/60000),ss=Math.floor((remaining%60000)/1000);
 clock.textContent=String(mm).padStart(2,'0')+':'+String(ss).padStart(2,'0');
}
function showTrial(data){
 const amount=Number(data?.amount_vnd),ref=String(data?.payment_reference||'');
 const bank=String(data?.bank_code||''),account=String(data?.bank_account||'');
 if(data?.success!==true||data?.test_only!==true||
   data?.package_code!=='T100'||amount!==49000||bank!=='MB'||
   !/^ADDON[0-9A-F]{10}$/.test(ref)||!/^[0-9]{6,25}$/.test(account)||
   !/^[a-f0-9-]{36}$/i.test(String(data.order_id||''))||
   !(Date.parse(data.expires_at)>Date.now()))
  throw Error('Máy chủ trả đơn thử không hợp lệ. Không chuyển khoản.');
 trialOrder=data;
 trialPane.hidden=false;
 $('sepayTrialReference').textContent=ref;
 $('sepayTrialBank').textContent='MB Bank ••••'+account.slice(-4)+' · '+String(data.account_name||'');
 $('sepayTrialAmount').textContent=amount.toLocaleString('vi-VN')+'đ';
 const qrParams=new URLSearchParams({amount:String(amount),addInfo:ref,
   accountName:String(data.account_name||'')});
 const img=$('sepayTrialQr');
 img.hidden=false;
 img.src='https://img.vietqr.io/image/MB-'+encodeURIComponent(account)+
   '-compact2.png?'+qrParams.toString();
 trialCheck.disabled=false;
 trialNotice('Đơn thử của tài khoản Admin đã sẵn sàng. Chỉ chuyển đúng 49.000đ và nội dung '+ref+'.');
 stopTrialTimer();
 trialTick();
 trialTimer=setInterval(trialTick,1000);
}
trialStart?.addEventListener('click',()=>{
 if(trialStarting)return;
 trialStarting=true;
 trialStart.disabled=true;
 trialNotice('Đang tạo đơn thử giới hạn cho Admin…');
 trialPane.hidden=false;
 void (async()=>{
  try{
   const {data,error}=await client.rpc('autotax_admin_prepare_one_time_sepay_trial_v204');
   if(error)throw error;
   showTrial(data);
  }catch(error){
   trialNotice('Không tạo được QR thử: '+String(error?.message||error),true);
  }finally{
   trialStarting=false;trialStart.disabled=false;
  }
 })();
});
async function checkTrial(){
 if(trialChecking||!trialOrder)return;
 trialChecking=true;trialCheck.disabled=true;
 try{
  const {data,error}=await client.rpc('addon_my_order_status',{p_order_id:trialOrder.order_id});
  if(error)throw error;
  if(data?.status==='paid'){
   stopTrialTimer();
   $('sepayTrialCountdown').textContent='ĐÃ THANH TOÁN';
   $('sepayTrialQr').hidden=true;
   trialNotice('✓ Đơn T100 đã thanh toán, máy chủ ghi nhận và cộng gói. Không chuyển khoản lần nữa.');
  }else if(data?.status==='pending'){
   trialNotice('Chưa ghi nhận thanh toán. Nếu vừa chuyển khoản, đợi ngân hàng gửi webhook và kiểm tra lại.');
   trialTick();
  }else{
   trialNotice('Trạng thái đơn thử: '+String(data?.status||'không xác định')+'. Không chuyển khoản nếu đơn không còn pending.',true);
  }
 }catch(error){
  trialNotice('Chưa kiểm tra được đơn thử: '+String(error?.message||error),true);
 }finally{
  trialChecking=false;
  if(trialOrder)trialCheck.disabled=false;
 }
}
trialCheck?.addEventListener('click',()=>void checkTrial());
$('sepayCopyTrialReference')?.addEventListener('click',async()=>{
 const ref=trialOrder?.payment_reference;
 if(!ref)return;
 try{await navigator.clipboard.writeText(ref);trialNotice('Đã sao chép mã chuyển khoản '+ref+'.')}
 catch{trialNotice('Hãy sao chép mã trong khung thông tin thanh toán.',true)}
});

window.addEventListener('pagehide',clearSecret);
window.addEventListener('pagehide',stopTrialTimer);
})();