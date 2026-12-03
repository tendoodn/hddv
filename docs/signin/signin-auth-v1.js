/* AutoTax /signin route — same Supabase production as Web/Lite.
 * Dedicated authentication only: never handles invoice data or PDFs. */
(()=>{'use strict';
 const $=id=>document.getElementById(id);
 // Native password reveal controls for login, signup, confirmation and recovery.
 document.addEventListener('click',event=>{
  const button=event.target.closest?.('button[data-password-target]');
  if(!button)return;
  const input=$(button.dataset.passwordTarget);
  if(!input||input.type!=='password'&&input.type!=='text')return;
  const showing=input.type==='password';
  input.type=showing?'text':'password';
  button.textContent=showing?'Ẩn':'Hiện';
  button.setAttribute('aria-label',showing?'Ẩn mật khẩu':'Hiện mật khẩu');
  button.setAttribute('aria-pressed',String(showing));
  input.focus({preventScroll:true});
 });
 const authFlow=window.AutoTaxAccountFlow;
 const supa=window.supabase;
 const status=$('webLoginStatus');
 if(!supa||!authFlow){
  if(status){status.hidden=false;status.textContent='Không kết nối được thư viện đăng nhập. Hãy kiểm tra Internet và tải lại trang.'}
  return;
 }
 const client=window.AutoTaxSharedClient||(window.AutoTaxSharedClient=supa.createClient(
  'https://lggtdlxztweyyzdcjkbg.supabase.co',
  'sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn'));
 const screens=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
 const allowedEmail=v=>/^[^@\s]+@(gmail\.com)$/i.test(v);
 const redirectTo=location.origin+'/signin/';
 const recovery=location.hash.includes('type=recovery')||new URLSearchParams(location.search).get('type')==='recovery';
 const manualRecovery=new URLSearchParams(location.search).get('manual')==='1'||new URLSearchParams(location.search).get('otp_reset')==='done'||new URLSearchParams(location.search).get('reset')==='done';
 let passwordRecovery=recovery,loginPending=false,signupPending=false,resetTimeout=null,loginGeneration=0;
 let activeScreen='webLoginForm';
 let otpEmail='',otpType='',otpSentAt=0,otpBusy=false,otpRecoveryClient=null,otpRecoveryVerified=false,otpRequestPending=false;
 function recoveryClient(){
  return otpRecoveryClient||(otpRecoveryClient=supa.createClient(
   'https://lggtdlxztweyyzdcjkbg.supabase.co',
   'sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn',
   {auth:{storageKey:'autotax-otp-inline-recovery',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}));
 }
 function clearOtp(){
  if(otpRecoveryClient){void otpRecoveryClient.auth.signOut({scope:'local'}).catch(()=>{});otpRecoveryClient=null}
  otpEmail='';otpType='';otpSentAt=0;otpRecoveryVerified=false;
  if($('webOtpCode'))$('webOtpCode').value='';
  if($('webNewPassword'))$('webNewPassword').value='';
  if($('webNewPasswordConfirm'))$('webNewPasswordConfirm').value='';
 }
 function otpCooldown(){
  const button=$('webOtpResend');if(!button)return;
  const seconds=Math.max(0,Math.ceil((otpSentAt+60000-Date.now())/1000));
  button.disabled=otpBusy||!otpEmail||seconds>0;
  button.textContent=seconds?'Gửi lại sau '+seconds+' giây':'Gửi lại mã';
 }
 setInterval(()=>{if(activeScreen==='webResetSentDialog')otpCooldown()},1000);
 function errorText(err){return authFlow.message(err)}
 function message(id,value='',error=false){
  const el=$(id);if(!el)return;el.textContent=value;el.hidden=!value;
  el.classList.toggle('error',error);
 }
 let screenChangeId=0,finishScreenTransition=null;
 function showScreen(id,focus=true){
  if(!screens.includes(id))return;
  if(resetTimeout){clearTimeout(resetTimeout);resetTimeout=null}
  // Finish any older swipe synchronously, preventing stale forms after rapid taps.
  finishScreenTransition?.();
  finishScreenTransition=null;
  const previous=activeScreen, outgoing=$(previous), incoming=$(id);
  const stage=$('atAuthSwipeViewport');
  const panel=document.querySelector('#webLoginDialog .at-login-form-panel');
  const paper=$('webLoginDialog');
  const changed=previous!==id,token=++screenChangeId;
  const focusNew=()=>{
    if(!focus||id==='webLoginForm'||token!==screenChangeId)return;
    const target=incoming?.querySelector('input:not([type=hidden])')||
                 incoming?.querySelector('h2');
    target?.focus?.({preventScroll:true});
  };
  if(paper&&!paper.open)paper.show();
  activeScreen=id;
  // The shared title dissolves independently; paper and all four anchors stay still.
  window.AutoTaxAuthPinnedHeader?.setScreen(id,changed&&
   new URLSearchParams(location.search).get('motion')!=='off');
  const animate=changed&&outgoing&&incoming&&stage&&
   typeof outgoing.animate==='function'&&typeof incoming.animate==='function'&&
   new URLSearchParams(location.search).get('motion')!=='off';
  for(const key of screens){
   const element=$(key);
   if(element)element.hidden=key!==id&&!(animate&&key===previous);
  }
  if(panel)panel.dataset.authScreen=id;
  if(!animate){
   requestAnimationFrame(focusNew);
   return;
  }
  // A real vertical screen swap: the old form moves completely beyond the
  // viewport's top edge while the next form travels up from below its bottom.
  // No opacity fade and no transform on the border/background of the paper.
  const distance=Math.max(240,Math.ceil(stage.getBoundingClientRect().height));
  stage.dataset.atAuthSwiping='true';
  const options={duration:570,easing:'cubic-bezier(.32,.04,.22,1)',fill:'both'};
  const leaving=outgoing.animate([
   {transform:'translate3d(0,0,0)'},
   {transform:'translate3d(0,-'+distance+'px,0)'}
  ],options);
  const entering=incoming.animate([
   {transform:'translate3d(0,'+distance+'px,0)'},
   {transform:'translate3d(0,0,0)'}
  ],options);
  let cleaned=false;
  const cleanup=()=>{
   if(cleaned)return;
   cleaned=true;
   outgoing.hidden=true;
   leaving.cancel();entering.cancel();
   delete stage.dataset.atAuthSwiping;
   if(finishScreenTransition===cleanup)finishScreenTransition=null;
  };
  finishScreenTransition=cleanup;
  entering.finished.then(()=>{
   if(token!==screenChangeId)return;
   cleanup();
   requestAnimationFrame(focusNew);
  }).catch(()=>{});
 }
 function loginView(){if(otpBusy||otpRequestPending||signupPending)return;showScreen('webLoginForm',false)}
 function showModal(id){showScreen(id)}
 async function confirmFreshSession(session){
  if(!session?.user?.id||!session.access_token||!session.refresh_token)throw Error('Không nhận được phiên đăng nhập hợp lệ.');
  const proof=await client.auth.getUser(session.access_token);
  if(proof.error)throw proof.error;
  if(proof.data?.user?.id!==session.user.id)throw Error('Tài khoản xác thực không khớp.');
  const saved=await client.auth.getSession();
  const current=saved.data?.session;
  if(saved.error&&!['session_not_found','refresh_token_not_found','refresh_token_already_used'].includes(saved.error.code))throw saved.error;
  if(!saved.error&&current?.user?.id===session.user.id&&current.access_token===session.access_token)return current;
  if(current?.user?.id&&current.user.id!==session.user.id)throw Error('Tài khoản đã thay đổi. Vui lòng đăng nhập lại.');
  if(current?.access_token&&current.access_token!==session.access_token){
   const valid=await client.auth.getUser(current.access_token);
   if(!valid.error&&valid.data?.user?.id===session.user.id)return current;
   if(!['session_not_found','refresh_token_not_found'].includes(valid.error?.code))throw valid.error||Error('Phiên đăng nhập đã thay đổi.');
   const latest=await client.auth.getSession();
   if(latest.data?.session&&latest.data.session.access_token!==current.access_token)throw Error('Phiên đăng nhập đã thay đổi.');
  }
  const installed=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
  if(installed.error)throw installed.error;
  if(installed.data?.session?.user?.id!==session.user.id)throw Error('Không lưu được phiên đăng nhập hợp lệ.');
  return installed.data.session;
 }
 function proceed(user=null){
  try{sessionStorage.setItem('autotax_auth_login_grace_v19',String(Date.now()))}catch{}
  const requested=new URLSearchParams(location.search).get('next')||'/';
  let destination='/';
  // Only the main Web/Lite pages are destinations; never redirect to arbitrary
  // URLs or resurrect the retired /user route.
  try{
   const parsed=new URL(requested,location.origin);
   if(parsed.origin===location.origin&&['/','/lite/','/lite'].includes(parsed.pathname)){
    const root=parsed.pathname.startsWith('/lite')?'/lite/':'/';
    const qs=new URLSearchParams();
    const p=parsed.searchParams.get('panel');
    if(['account','team','inbox','plans','mst','feedback','pricing','profile'].includes(p))
     qs.set('panel',p);
    const mst=parsed.searchParams.get('mst');
    if(p==='mst'&&/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/.test(mst||''))qs.set('mst',mst);
    destination=root+(qs.toString()?'?'+qs:'');
   }
  }catch{}
  // Temporary-password sessions open account settings immediately for the
  // mandatory change-password dialog already implemented by customer.js.
  if(user?.app_metadata?.autotax_force_password_change===true)
   destination='/?panel=account';
  location.replace(destination);
 }
 function openOtp(email,type){
  clearOtp();
  otpEmail=email;otpType=type;otpSentAt=Date.now();
  $('webOtpRecipient').textContent=email;
  $('webOtpCode').value='';
  $('webOtpSubmit').disabled=false;
  message('webOtpStatus','Mã xác thực đã được gửi. Kiểm tra email và thư mục Spam.');
  showModal('webResetSentDialog');otpCooldown();
 }
 $('webOtpCode')?.addEventListener('input',event=>{
  event.target.value=event.target.value.replace(/[^0-9]/g,'').slice(0,6);
 });
 $('webOtpForm')?.addEventListener('submit',async event=>{
  event.preventDefault();
  if(otpBusy||activeScreen!=='webResetSentDialog'||!otpEmail)return;
  const token=$('webOtpCode').value.trim();
  if(!/^\d{6}$/.test(token))return message('webOtpStatus','Vui lòng nhập đủ 6 chữ số.',true);
  otpBusy=true;$('webOtpSubmit').disabled=true;otpCooldown();
  try{
   const recovering=otpType==='recovery';
   const auth=(recovering?recoveryClient():client).auth;
   const {data,error}=await auth.verifyOtp({email:otpEmail,token,type:otpType});
   if(error)throw error;
   if(!data?.session?.user?.id||String(data.session.user.email||'').toLowerCase()!==otpEmail)throw Error('Phiên xác thực không hợp lệ.');
   $('webOtpCode').value='';
   if(recovering){otpRecoveryVerified=true;passwordRecovery=true;message('webNewPasswordStatus');resetView();return}
   saveEmail(otpEmail);
   window.AutoTaxAuthBridgeExplicitLogin?.(data.session);
   proceed(data.session.user);
  }catch(e){message('webOtpStatus',/otp_expired|expired|invalid.*token/i.test(String(e?.code||'')+' '+String(e?.message||''))?'Mã OTP sai hoặc đã hết hạn. Hãy yêu cầu mã mới.':errorText(e),true)}
  finally{otpBusy=false;$('webOtpSubmit').disabled=false;otpCooldown()}
 });
 $('webOtpResend')?.addEventListener('click',async()=>{
  if(otpBusy||activeScreen!=='webResetSentDialog'||!otpEmail||Date.now()<otpSentAt+60000)return;
  otpBusy=true;$('webOtpSubmit').disabled=true;otpCooldown();
  try{
   const result=otpType==='recovery'?await client.auth.resetPasswordForEmail(otpEmail,{redirectTo:redirectTo+'?type=recovery'}):
    await client.auth.resend({type:'signup',email:otpEmail,options:{emailRedirectTo:redirectTo}});
   if(result.error)throw result.error;
   otpSentAt=Date.now();$('webOtpCode').value='';message('webOtpStatus','Đã yêu cầu gửi lại mã xác thực.');
  }catch(e){message('webOtpStatus',errorText(e),true)}
  finally{otpBusy=false;$('webOtpSubmit').disabled=false;otpCooldown()}
 });
 function saveEmail(email){try{localStorage.setItem('autotax_recent_email',email)}catch{}}
 function recentEmail(){try{return localStorage.getItem('autotax_recent_email')||''}catch{return ''}}
 function resetView(){
  passwordRecovery=true;
  showModal('webNewPasswordDialog');
 }
 function displaySession(user){
  if(!user?.id)return false;
  if(passwordRecovery){resetView();return true}
  if(manualRecovery){if(new URLSearchParams(location.search).get('otp_reset')!=='done')message('webLoginStatus','Phiên đăng nhập cũ vẫn được lưu. Bạn có thể đăng nhập lại hoặc chọn Đăng xuất phiên bị kẹt bên dưới.');return true}
  proceed(user);return true;
 }
 document.querySelectorAll('[data-auth-back]').forEach(btn=>btn.addEventListener('click',()=>{
  if(otpBusy||otpRequestPending||signupPending||$('webNewPasswordSave')?.disabled)return;
  if(activeScreen==='webNewPasswordDialog'){
   passwordRecovery=false;
   if(!otpRecoveryVerified)void client.auth.signOut({scope:'local'}).catch(()=>{});
   history.replaceState(null,'','/signin/');
  }
  clearOtp();loginView();
 }));
 document.querySelectorAll('[data-web-close]').forEach(btn=>btn.addEventListener('click',()=>loginView()));
 $('webLoginToSignup')?.addEventListener('click',()=>{
  if(otpBusy||otpRequestPending||signupPending||$('webNewPasswordSave')?.disabled||passwordRecovery)return;
  clearOtp();$('webSignupName').value='';$('webSignupUsername').value='';
  $('webSignupEmail').value=$('webLoginEmail').value.includes('@')?$('webLoginEmail').value:'';
  $('webSignupPassword').value='';$('webSignupConfirm').value='';
  message('webSignupStatus');showModal('webSignupDialog');
 });
 $('webLoginToForgot')?.addEventListener('click',()=>{
  if(otpBusy||otpRequestPending||signupPending||$('webNewPasswordSave')?.disabled||passwordRecovery)return;
  clearOtp();$('webForgotEmail').value=$('webLoginEmail').value.includes('@')?$('webLoginEmail').value:recentEmail();
  message('webForgotStatus');showModal('webForgotDialog');
 });
 $('webLoginForm')?.addEventListener('submit',async event=>{
  event.preventDefault();
  if(loginPending||otpRequestPending||otpBusy)return;loginPending=true;loginGeneration++;window.__autotaxLoginBusy=true;
  const name=$('webLoginEmail').value.trim().toLowerCase(),pass=$('webLoginPassword').value;
  const btn=$('webLoginSubmit'),old=btn.textContent;
  btn.disabled=true;btn.textContent='Đang đăng nhập…';
  message('webLoginStatus','Đang xác thực tài khoản…');$('webLoginRecoveryActions').hidden=true;
  try{
   const login=name.includes('@')?await client.auth.signInWithPassword({email:name,password:pass}):
    await (async()=>{
     const data=await authFlow.usernameSession(name,pass);
     return client.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});
    })();
   if(login.error)throw login.error;
   const session=await confirmFreshSession(login.data?.session);
   saveEmail(session.user.email||name);
   window.AutoTaxAuthBridgeExplicitLogin?.(session);
   // Auth is complete. Give only read-only vault preparation a short window.
   // Existing device keys stay in IndexedDB. Never persist the typed password.
   let vaultTimer;
   try{
    await Promise.race([
     Promise.resolve().then(()=>window.AutoTaxSharedMstVault?.unlockForLogin(client,session,pass,{deferRekey:true})),
     new Promise(resolve=>{vaultTimer=setTimeout(resolve,4000)})
    ]);
   }catch(error){console.warn('Kho MST sẽ mở riêng khi cần:',error.message);}
   finally{clearTimeout(vaultTimer);}
   $('webLoginPassword').value='';
   proceed(session.user);
  }catch(e){
   const detail=errorText(e);
   message('webLoginStatus',detail,true);
   $('webLoginRecoveryActions').hidden=!/chưa được xác minh/i.test(detail);
  }finally{loginPending=false;window.__autotaxLoginBusy=false;btn.disabled=false;btn.textContent=old}
 });
 $('webSignupForm')?.addEventListener('submit',async event=>{
  event.preventDefault();
  if(signupPending)return;
  const name=authFlow.normalizeName($('webSignupName').value),
   email=authFlow.normalizeEmail($('webSignupEmail').value),
   pass=$('webSignupPassword').value,confirm=$('webSignupConfirm').value,
   username=$('webSignupUsername').value.trim().toLowerCase();
  const invalid=authFlow.validateSignup({name,email,password:pass,confirmPassword:confirm});
  if(invalid)return message('webSignupStatus',invalid,true);
  if(!/^[a-z][a-z0-9]{3,31}$/.test(username))
   return message('webSignupStatus','Tên đăng nhập phải có 4–32 ký tự, bắt đầu bằng chữ, chỉ gồm chữ thường hoặc số.',true);
  signupPending=true;const btn=$('webSignupSubmit');btn.disabled=true;message('webSignupStatus','Đang kiểm tra tài khoản…');
  try{
   const check=await client.rpc('autotax_username_available_v130',{p_username:username});
   if(check.error)throw Error('Chưa kiểm tra được tên đăng nhập. Hãy thử lại.');
   if(!check.data)throw Error('Tên đăng nhập đã có người sử dụng.');
   const {data,error}=await client.auth.signUp({
    email,password:pass,options:{emailRedirectTo:redirectTo,data:{full_name:name,display_name:name,username}}
   });
   if(error)throw error;
   if(authFlow.duplicateSignup(data))throw Error('Email đã tồn tại.');
   // Signup must not silently authenticate a new account before verification.
   if(data?.session)await client.auth.signOut({scope:'local'});
   saveEmail(email);
   $('webSignupPassword').value='';$('webSignupConfirm').value='';
   openOtp(email,'email');
  }catch(e){message('webSignupStatus',errorText(e),true)}
  finally{signupPending=false;btn.disabled=false}
 });
 $('webLoginOpenEmail')?.addEventListener('click',()=>{
  window.open('https://mail.google.com/mail/','_blank','popup,width=780,height=620,noopener,noreferrer');
 });
 $('webLoginResend')?.addEventListener('click',async()=>{
  const email=$('webLoginEmail').value.trim().toLowerCase(),btn=$('webLoginResend');
  if(!allowedEmail(email))return message('webLoginStatus','Nhập địa chỉ email đã đăng ký để gửi lại xác minh.',true);
  if(btn.disabled||otpRequestPending)return;btn.disabled=true;otpRequestPending=true;
  message('webLoginStatus','Đang yêu cầu gửi lại email xác minh…');
  try{
   const {error}=await client.auth.resend({type:'signup',email,options:{emailRedirectTo:redirectTo}});
   if(error)throw error;
   $('webLoginRecoveryActions').hidden=true;openOtp(email,'email');
  }catch(e){message('webLoginStatus',errorText(e),true)}
  finally{btn.disabled=false;otpRequestPending=false}
 });
 $('webForgotForm')?.addEventListener('submit',async event=>{
  event.preventDefault();
  const email=$('webForgotEmail').value.trim().toLowerCase(),btn=$('webForgotSubmit');
  if(!allowedEmail(email))return message('webForgotStatus','Nhập địa chỉ email đã đăng ký.',true);
  if(btn.disabled||otpRequestPending)return;btn.disabled=true;otpRequestPending=true;
  try{
   const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:redirectTo+'?type=recovery'});
   if(error)throw error;
   openOtp(email,'recovery');
  }catch(e){message('webForgotStatus',errorText(e),true)}
  finally{btn.disabled=false;otpRequestPending=false}
 });
 $('webResetSentClose')?.addEventListener('click',()=>{if(!otpBusy){clearOtp();loginView()}});
 $('webNewPasswordForm')?.addEventListener('submit',async event=>{
  event.preventDefault();const pass=$('webNewPassword').value,confirm=$('webNewPasswordConfirm').value,btn=$('webNewPasswordSave');
  if(pass.length<8||pass.length>128)return message('webNewPasswordStatus','Mật khẩu phải từ 8 đến 128 ký tự.',true);
  if(pass!==confirm)return message('webNewPasswordStatus','Hai mật khẩu chưa khớp.',true);
  if(btn.disabled)return;btn.disabled=true;
  try{
   const auth=otpRecoveryVerified&&otpRecoveryClient?otpRecoveryClient.auth:client.auth;
   if(!passwordRecovery||(!otpRecoveryVerified&&!recovery))throw Error('Cần xác thực mã trước khi đổi mật khẩu.');
   const {data:{session}}=await auth.getSession();
   if(!session?.user)throw Error('Phiên khôi phục không còn hiệu lực.');
   const {error}=await auth.updateUser({password:pass});if(error)throw error;
   passwordRecovery=false;
   // For safety, require new login after a password recovery operation.
   await auth.signOut({scope:'local'});
   otpRecoveryClient=null;clearOtp();
   history.replaceState(null,'','/signin/');
   loginView();message('webLoginStatus','Đã đổi mật khẩu. Vui lòng đăng nhập bằng mật khẩu mới.');
  }catch(e){message('webNewPasswordStatus',errorText(e),true)}
  finally{btn.disabled=false}
 });
 client.auth.onAuthStateChange((event,session)=>{
  setTimeout(()=>{
   if(event==='PASSWORD_RECOVERY'){passwordRecovery=true;resetView();return}
   if(event==='SIGNED_IN'&&session?.user)restoreSavedSession();
  });
 });
 loginView();
 if(new URLSearchParams(location.search).get('otp_reset')==='done')message('webLoginStatus','Đã đổi mật khẩu. Vui lòng đăng nhập bằng mật khẩu mới.');
 let restoreFlight=null;
 function mayRestore(generation){
  return generation===loginGeneration&&!loginPending&&!signupPending&&!otpBusy&&!otpEmail&&!otpRequestPending&&!passwordRecovery&&!manualRecovery;
 }
 function restoreSavedSession(){
  if(restoreFlight||!mayRestore(loginGeneration))return;
  const generation=loginGeneration;
  restoreFlight=client.auth.getSession().then(async({data,error})=>{
   const session=data?.session;
   if(error||!session?.user?.id||!session.access_token||!mayRestore(generation))return;
   const verified=await client.auth.getUser(session.access_token);
   if(verified.error||verified.data?.user?.id!==session.user.id||!mayRestore(generation))return;
   const saved=await client.auth.getSession();
   if(saved.error||saved.data?.session?.access_token!==session.access_token||!mayRestore(generation))return;
   displaySession(verified.data.user);
  }).catch(()=>{}).finally(()=>{restoreFlight=null});
  return restoreFlight;
 }
 window.addEventListener('online',restoreSavedSession);
 window.addEventListener('pageshow',restoreSavedSession);
 // Recovery links still go through their dedicated flow.
 if(passwordRecovery)client.auth.getSession().then(({data})=>{if(data?.session?.user)displaySession(data.session.user)}).catch(()=>{});
 else restoreSavedSession();
})();
