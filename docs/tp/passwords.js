export async function requestPasswordReset(auth,email){
 const {error}=await auth.resetPasswordForEmail(email.trim().toLowerCase(),{redirectTo:location.origin+'/tp/'});
 if(error)return {error:true,message:error.status===429?
  'Đã gửi yêu cầu gần đây. Vui lòng chờ rồi thử lại.':
  'Chưa gửi được email đặt lại mật khẩu. Vui lòng thử lại.'};
 return {error:false,message:'Nếu email đã đăng ký, anh/chị sẽ nhận được liên kết đặt lại mật khẩu. Hãy kiểm tra cả mục Spam.'};
}

export async function temporaryPasswordRequest(auth,body){
 const {data,error}=await auth.getSession();
 if(error||!data?.session)return {ok:false,code:'session'};
 const response=await fetch('/tp/_password',{
  method:body?'POST':'GET',
  headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},
  body:body?JSON.stringify(body):undefined
 });
 const result=await response.json().catch(()=>({code:'upstream'}));
 return {ok:response.ok,code:result.code};
}

export function bindPasswords({auth,newAuth,getUser,toast}){
 const $=id=>document.getElementById(id);
 const dialog=$('passwordDialog');
 const form=$('passwordForm');
 const field=name=>form.elements.namedItem(name);
 let mode='',account=null,recoveryAuth=null;
 const setField=(name,wrapper,enabled)=>{
  $(wrapper).hidden=!enabled;
  field(name).disabled=!enabled;
  field(name).required=enabled;
 };
 function message(value){
  $('passwordStatus').textContent=value;
 }
 function open(next,user=null){
  mode=next;
  account=user;
  form.reset();
  const forgot=next==='forgot';
  $('passwordTitle').textContent={
   forgot:'Quên mật khẩu',recover:'Đặt lại mật khẩu',change:'Đổi mật khẩu',
   issue:'Cấp mật khẩu tạm cho CTV',rotate:'Đổi mật khẩu tạm để tiếp tục'
  }[next];
  $('passwordAccount').hidden=!user?.email;
  $('passwordAccount').textContent=user?.email||'';
  $('savePassword').textContent=forgot?'Gửi liên kết qua email':next==='issue'?'Cấp mật khẩu tạm':'Lưu mật khẩu';
  $('closePassword').textContent=next==='rotate'?'Đăng xuất':'×';
  $('closePassword').setAttribute('aria-label',next==='rotate'?'Đăng xuất':'Đóng');
  $('currentPasswordLabel').textContent=next==='rotate'?'Mật khẩu tạm':'Mật khẩu hiện tại';
  setField('email','recoveryEmailWrap',forgot);
  setField('current_password','currentPasswordWrap',next==='change'||next==='rotate');
  setField('new_password','newPasswordWrap',!forgot);
  setField('confirm_password','confirmPasswordWrap',!forgot);
  if(forgot)field('email').value=$('authForm').elements.namedItem('email').value.trim();
  message('');
  if(!dialog.open)dialog.showModal();
 }
 async function endRecovery(){
  const session=recoveryAuth;
  recoveryAuth=null;
  if(session)await session.signOut({scope:'local'});
 }
 $('forgotPassword').addEventListener('click',()=>open('forgot'));
 $('changePassword').addEventListener('click',()=>{
  const user=getUser();
  if(user?.email)open('change',user);
 });
 $('closePassword').addEventListener('click',async()=>{
  if(mode==='rotate'){
   const {error}=await auth.signOut({scope:'local'});
   if(error){message('Chưa đăng xuất được. Vui lòng thử lại.');return}
  }
  dialog.close();
 });
 dialog.addEventListener('cancel',event=>{if($('savePassword').disabled||mode==='rotate')event.preventDefault()});
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  form.reset();
  void endRecovery().catch(()=>{});
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const submit=$('savePassword');
  if(submit.disabled)return;
  submit.disabled=true;
  $('closePassword').disabled=true;
  message('');
  try{
   if(mode==='forgot'){
    const feedback=await requestPasswordReset(auth,field('email').value);
    message(feedback.message);
    return;
   }
   const password=field('new_password').value;
   if(password.length<8||new TextEncoder().encode(password).length>72||password!==field('confirm_password').value){
    message('Mật khẩu cần ít nhất 8 ký tự, tối đa 72 byte và hai ô phải giống nhau.');
    return;
   }
   if(mode==='issue'||mode==='rotate'){
    const issue=mode==='issue';
    if(!issue&&password===field('current_password').value){
     message('Mật khẩu mới phải khác mật khẩu tạm.');
     return;
    }
    const result=await temporaryPasswordRequest(auth,issue?
     {action:'issue',memberId:account?.user_id,password}:
     {action:'rotate',temporary:field('current_password').value,password});
    if(!result.ok){
     message({
      unavailable:'Cấp mật khẩu tạm chưa được kích hoạt trên máy chủ.',
      temporary:'Mật khẩu tạm chưa đúng hoặc đã hết hiệu lực.',
      password_rejected:'Mật khẩu không đáp ứng yêu cầu của HSTP.',
      new_password:'Mật khẩu mới phải khác mật khẩu tạm.',
      member:'CTV không còn trong nhóm.',
      session:'Phiên đăng nhập đã hết hạn.'
     }[result.code]||'Chưa lưu được mật khẩu. Vui lòng thử lại.');
     return;
    }
    if(!issue){
     const {error}=await auth.signOut({scope:'local'});
     if(error){location.reload();return}
     $('authForm').elements.namedItem('email').value=account?.email||'';
    }
    dialog.close();
    toast(issue?'Đã cấp mật khẩu tạm. CTV phải đặt mật khẩu mới trước khi xem hồ sơ.':
     'Đã đổi mật khẩu. Vui lòng đăng nhập lại bằng mật khẩu mới.');
    return;
   }
   let client=recoveryAuth;
   if(mode==='change'){
    const current=field('current_password').value;
    if(password===current){message('Hãy nhập mật khẩu mới khác mật khẩu hiện tại.');return}
    if(!account?.email||getUser()?.id!==account.id){message('Phiên đăng nhập đã thay đổi. Vui lòng mở lại biểu mẫu.');return}
    client=newAuth();
    const result=await client.signInWithPassword({email:account.email,password:current});
    if(result.error||result.data?.user?.id!==account.id){
     message(result.error?.status===400?'Mật khẩu hiện tại chưa đúng.':'Chưa xác nhận được tài khoản. Vui lòng thử lại.');
     return;
    }
   }
   if(!client){message('Liên kết đã hết hiệu lực. Hãy yêu cầu email mới.');return}
   try{
    const {error}=await client.updateUser({password});
    if(error){
     message(error.code==='same_password'?'Hãy chọn mật khẩu khác mật khẩu hiện tại.':
      error.code==='weak_password'?'Mật khẩu chưa đáp ứng yêu cầu của hệ thống. Hãy thử mật khẩu mạnh hơn.':
      error.status===401||error.status===403?'Phiên xác nhận đã hết hạn. Vui lòng mở lại biểu mẫu hoặc yêu cầu email mới.':
      'Chưa lưu được mật khẩu. Vui lòng thử lại.');
     return;
    }
   }finally{
    if(mode==='change')await client.signOut({scope:'local'}).catch(()=>{});
   }
   await endRecovery().catch(()=>{});
   dialog.close();
   toast('Đã lưu mật khẩu mới.');
  }catch{
   message('Kết nối gián đoạn. Vui lòng thử lại.');
  }finally{
   submit.disabled=false;
   $('closePassword').disabled=false;
  }
 });

 async function acceptRecoveryLink(){
  const url=new URL(location.href);
  const hash=new URLSearchParams(url.hash.slice(1));
  const recovery=hash.get('type')==='recovery'||url.searchParams.get('type')==='recovery';
  const error=hash.has('error_code')||url.searchParams.has('error_code');
  if(!recovery&&!error)return;
  const access_token=hash.get('access_token');
  const refresh_token=hash.get('refresh_token');
  const token_hash=url.searchParams.get('token_hash');
  url.hash='';
  for(const name of ['type','token_hash','error','error_code','error_description'])url.searchParams.delete(name);
  history.replaceState(history.state,'',url.pathname+url.search);
  if(error||(!token_hash&&!(access_token&&refresh_token))){
   toast('Liên kết xác thực đã hết hạn hoặc không hợp lệ. Vui lòng yêu cầu email mới.',true);
   return;
  }
  try{
   const client=newAuth();
   const result=token_hash?await client.verifyOtp({type:'recovery',token_hash}):
    await client.setSession({access_token,refresh_token});
   if(result.error||!result.data?.user?.email)throw new Error('Invalid recovery session');
   await endRecovery().catch(()=>{});
   recoveryAuth=client;
   open('recover',result.data.user);
  }catch{
   toast('Liên kết đặt lại mật khẩu đã hết hạn hoặc không hợp lệ. Vui lòng yêu cầu email mới.',true);
  }
 }
 return {
  acceptRecoveryLink,
  giveTemporaryPassword:member=>open('issue',member),
  requireNewPassword:user=>open('rotate',user)
 };
}
