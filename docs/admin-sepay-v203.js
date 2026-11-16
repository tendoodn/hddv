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
 if(!data?.session)return;
 void refresh().catch(error=>notice('Không đọc được cấu hình SePay: '+error.message,true));

});

window.addEventListener('pagehide',clearSecret);
window.addEventListener('pagehide',()=>{stopTrialTimer();stopTrialPolling();
 if(trialDismissTimer){clearTimeout(trialDismissTimer);trialDismissTimer=null}
});
})();