(() => {
 const CONTRACT=globalThis.AutoTaxContract;
 const BASE=CONTRACT?.supabase.url||'https://lggtdlxztweyyzdcjkbg.supabase.co';
 const KEY=CONTRACT?.supabase.publishableKey||'sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
 const STORE=CONTRACT?.auth.sessionKey||'autotax_license_session_v1';
 const SYNC=CONTRACT?.auth.syncKey||'autotax_auth_sync_v1';
 const MANUAL_SIGNOUT=CONTRACT?.auth.manualLogoutKey||'autotax_extension_explicit_logout_v12412';
 let session=null,license=null,timer=null,checking=false,packages=[],trialActivationConfirmed=false,profileMsts=[],profileAllowedMsts=[],profileNames={};
 let renderedPackagesFingerprint=null,invoiceQuotaPopupUser='',sharedProfileMsts=[],data365Active=false;
 const showInvoiceQuotaPopup=()=>{const dialog=$('lic-invoice-limit-dialog');if(dialog&&!dialog.open)dialog.showModal()};
 const LOGIN_PREF_KEY='autotax-remembered-login-v113';
 const migratedLegacyMst=new Set();
 const PENDING_MST_PREFIX='autotax_mst_pwd_pending_v12412:';
 let vaultUnlockedUser='',flushMstPromise=null;
 async function flushPendingMstPasswords(){
  if(flushMstPromise)return flushMstPromise;
  flushMstPromise=(async()=>{
   const owner=session?.user?.id;
   if(!owner||!(await window.AutoTaxSharedMstVault?.unlocked())||!profileMsts.length)return 0;
   const key=PENDING_MST_PREFIX+owner;
   const queued=(await chrome.storage.local.get(key))[key];
   let synced=0;
   for(const mst of Array.isArray(queued)?queued:[]){
    if(session?.user?.id!==owner)break;
    if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(String(mst)))continue;
    if(!profileMsts.includes(mst)||sharedProfileMsts.includes(mst))continue;
    try{
     const credential='gdt:'+owner+':'+mst;
     const original=await globalThis.DemoSecureStorage?.getItem(credential);
     if(original){
      // Legacy queued entries may come from cache reads. Never overwrite a cloud password.
      await window.AutoTaxSharedMstVault.importLocal(mst,original,owner);
      if((await globalThis.DemoSecureStorage?.getItem(credential))!==original)continue;
     }
     const fresh=(await chrome.storage.local.get(key))[key];
     if(Array.isArray(fresh))await chrome.storage.local.set({[key]:fresh.filter(item=>item!==mst)});
     synced++;
    }catch(error){
     console.warn('MST '+mst+' chờ đồng bộ:',error.message);
     const status=$('lic-mst-vault-status');
     if(status&&session?.user?.id===owner){status.dataset.owner=owner;status.textContent='MST '+mst+' đã lưu trên máy, đồng bộ chưa xong.';}
    }
   }
   if(synced){
    const status=$('lic-mst-vault-status');
    if(status&&session?.user?.id===owner){status.dataset.owner=owner;status.textContent='Đã đồng bộ '+synced+' mật khẩu MST.';}
   }
   return synced;
  })().finally(()=>{flushMstPromise=null});
  return flushMstPromise;
 }
 document.addEventListener('autotax-mst-password-pending',event=>{
  if(event.detail?.userId===session?.user?.id)
   void flushPendingMstPasswords().catch(e=>console.warn('Đồng bộ MST chờ:',e.message));
 });

 async function migratePreviousMstPasswords(msts){
  const owner=session?.user?.id;
  if(!owner||!await window.AutoTaxSharedMstVault?.unlocked())return;
  // Migration is non-destructive and never overwrites existing encrypted cloud data.
  for(const mst of msts){
   if(session?.user?.id!==owner)break;
   if(!profileMsts.includes(mst)||sharedProfileMsts.includes(mst))continue;
   const id=owner+':'+mst;
   if(migratedLegacyMst.has(id))continue;
   try{
    const password=await globalThis.DemoSecureStorage.getItem('gdt:'+id);
    if(password)await window.AutoTaxSharedMstVault.importLocal(mst,password,owner);
    migratedLegacyMst.add(id);
   }catch(e){console.warn('MST legacy sync pending for '+mst+':',e.message)}
  }
 }
 window.AutoTaxSharedMstVault?.setAuthProvider(async()=>{
  if(session?.expires_at&&session.expires_at*1000<Date.now()+30000)
   await refreshToken();
  return {userId:session?.user?.id,token:session?.access_token};
 });
 async function rememberLogin(email,password){
  // Encrypt credentials in device-local IndexedDB, never in cleartext chrome.storage.
  await globalThis.DemoSecureStorage.setItem(LOGIN_PREF_KEY,JSON.stringify({email,password}));
 }
 async function restoreLogin(){
  try{const raw=await globalThis.DemoSecureStorage.getItem(LOGIN_PREF_KEY);
   if(!raw)return;
   const data=JSON.parse(raw);
   if(data?.email&&!$('lic-email').value)$('lic-email').value=data.email;
   if(data?.password&&!$('lic-password').value)$('lic-password').value=data.password;
  }catch(error){console.warn('Không khôi phục được tài khoản đã nhớ:',error.message)}
 }
 const $=id=>document.getElementById(id),emit=()=>document.dispatchEvent(new CustomEvent('autotax-license-change',{detail:{license,session}}));
 const headers=token=>({apikey:KEY,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})});
 async function request(path,options={},token=session?.access_token){const res=await fetch(BASE+path,{...options,headers:{...headers(token),...(options.headers||{})}});const data=await res.json().catch(()=>({}));if(!res.ok)throw new Error(data.msg||data.message||data.error_description||data.error||'Máy chủ trả về lỗi '+res.status);return data}
 const emitProfiles=()=>document.dispatchEvent(new CustomEvent('autotax-mst-profiles',{
  detail:{msts:[...profileMsts],allowed:[...profileAllowedMsts],labels:{...profileNames},userId:session?.user?.id||null}
 }));
 // Session writes are serialized so a late token refresh cannot undo Logout.
 let sessionWriteQueue=Promise.resolve(),authActionEpoch=0;
 const serializeSessionWrite=task=>{
  const result=sessionWriteQueue.then(task,task);
  sessionWriteQueue=result.catch(()=>{});
  return result;
 };
 const save=({clearManualSignout=false,startedAt=Date.now()}={})=>{
  const snapshot=session?structuredClone(session):null,epoch=authActionEpoch;
  return serializeSessionWrite(async()=>{
   if(epoch!==authActionEpoch)return false;
   const result=await chrome.runtime.sendMessage({type:'autotax-auth-commit-v12',state:snapshot?'signed_in':'signed_out',session:snapshot,syncedAt:startedAt,explicitLogin:clearManualSignout,explicitLogout:!snapshot});
   if(!result?.ok)throw Error('Không lưu được phiên AutoTax.');
   return result.applied===true;
  });
 };
 let tokenRefreshInFlight=null;
 // Sessions survive Side Panel closing/reopening. Never erase them on a
 // network timeout: only explicit logout clears local credentials.
 async function refreshToken(){
  if(!session?.refresh_token)return false;
  if(tokenRefreshInFlight)return tokenRefreshInFlight;
  const previous=session;
  tokenRefreshInFlight=(async()=>{
   try{
    const renewed=await request('/auth/v1/token?grant_type=refresh_token',{
     method:'POST',body:JSON.stringify({refresh_token:previous.refresh_token}),
     signal:AbortSignal.timeout(12000)
    },null);
    if(!renewed?.access_token||!renewed?.refresh_token||session?.user?.id!==previous.user?.id)return false;
    session={...previous,...renewed,user:renewed.user||previous.user};
    if(!await save())return false;
    emit();
    return true;
   }catch(error){
    // Concurrent panels may rotate a token. Prefer the newer stored session.
    try{
     const latest=(await chrome.storage.local.get(STORE))[STORE];
     if(latest?.refresh_token&&latest.refresh_token!==previous.refresh_token&&
        latest.user?.id===previous.user?.id&&session?.user?.id===previous.user?.id){
      session=latest;emit();return true;
     }
    }catch{}
    console.warn('Chưa làm mới được phiên AutoTax; vẫn giữ đăng nhập đã lưu:',error.message||error);
    return false;
   }
  })();
  try{return await tokenRefreshInFlight}finally{tokenRefreshInFlight=null}
 }
 async function authed(path,options={}){
  if(!session?.access_token)throw new Error('Vui lòng đăng nhập.');
  if(session.expires_at&&session.expires_at*1000<Date.now()+30000&&!(await refreshToken()))
   throw new Error('Chưa làm mới được phiên AutoTax. Kiểm tra mạng rồi thử lại; tài khoản vẫn được ghi nhớ.');
  try{return await request(path,options)}
  catch(error){
   if(!/401|JWT|token|unauthorized/i.test(error.message)||!(await refreshToken()))throw error;
   return request(path,options);
  }
 }
 const rpc=(name,args={})=>authed('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(args)});
 function message(t,error=false){for(const el of [$('lic-message'),$('lic-login-status')]){if(!el)continue;el.textContent=t;el.className='lic-message'+(error?' error':'');el.hidden=!t}}
 function gate(){document.dispatchEvent(new CustomEvent('autotax-license-gate',{detail:{allowed:!!license?.allowed}}))}
 function money(v){return Number(v||0).toLocaleString('vi-VN')+'đ'}
 function render(){
  if(!$('license-card'))return;
  const active=!!session?.access_token;
  const vaultStatus=$('lic-mst-vault-status');if(vaultStatus&&(!active||vaultStatus.dataset.owner!==session?.user?.id)){vaultStatus.textContent='';delete vaultStatus.dataset.owner;}
  document.body.classList.toggle('autotax-account-signed-out',!active);
  const displayName=String(session?.user?.user_metadata?.full_name||session?.user?.user_metadata?.display_name||'').trim();
  $('lic-header-email').hidden=!active;$('lic-header-email').textContent=active?'Xin chào '+(displayName||String(session?.user?.email||'').split('@')[0]||'người dùng'):'';
  $('lic-logout').hidden=!active;$('lic-manage-account').hidden=!active;$('lic-renew-now').hidden=!active;
  $('lic-auth').hidden=active;$('lic-account').hidden=!active;
  // MST passwords already on the same browser are imported from the Web vault silently.
  $('lic-account-quick-actions').hidden=!active;
  const rows=license?.packages||{},inv=rows.invoice||{},mst=rows.mst||{};
  const invLeft=Number(inv.remaining||0),invBought=Number(inv.purchased||0),mstCount=Number(mst.active_quantity||0);
  const sharedReadOnly=Array.isArray(license?.share_profiles)?license.share_profiles:[];
  const hasInvoice=invBought>0||!!license?.can_reread_charged_invoices;
  const canInvoice=invLeft>0;
  const hasMst=mstCount>0||sharedReadOnly.length>0;
  const choice=globalThis.AutoTaxAccountFlow.quotaModes(license);
  const mode=choice.selected;
  $('lic-mode-wrap').hidden=!active;
  for(const option of $('lic-mode').options){
   const visible=choice.options.includes(option.value);
   option.hidden=!visible;option.disabled=!visible;
  }
  $('lic-mode').value=mode;
  $('lic-mode').disabled=choice.options.length<2;
  $('lic-mode').title='Gói MST và gói số tờ cá nhân. MST chia sẻ không chuyển lượt tiêu dùng.';
  const quotaUser=session?.user?.id||'';
  const isQuotaExhausted=active&&mode==='invoice'&&invBought>0&&invLeft<=0;
  if(isQuotaExhausted&&invoiceQuotaPopupUser!==quotaUser){
   invoiceQuotaPopupUser=quotaUser;
   showInvoiceQuotaPopup();
  }
  if(!isQuotaExhausted)invoiceQuotaPopupUser='';
  const holder=$('lic-entitlements');holder.replaceChildren();
  const card=document.createElement('div');card.className='license-entitlement';
  const info=document.createElement('div'),heading=document.createElement('b'),detail=document.createElement('small'),value=document.createElement('strong');
   if(mode==='invoice'){
    heading.textContent='Số tờ hóa đơn còn lại / đã mua';
    detail.textContent='Cá nhân: '+invLeft.toLocaleString('vi-VN');
    value.textContent=invLeft.toLocaleString('vi-VN')+' / '+invBought.toLocaleString('vi-VN');
   }else{
    heading.textContent='Số MST được quản lý';
    detail.textContent='Hạn gói cá nhân: '+(mst.farthest_expiry?new Date(mst.farthest_expiry).toLocaleDateString('vi-VN'):'—')+
      (sharedReadOnly.length?' · MST chia sẻ chỉ đọc: '+sharedReadOnly.length:'');
    info.append(heading,detail);
    const whitelistHint=document.createElement('small');
    whitelistHint.textContent='MST được cấp quyền: '+profileAllowedMsts.length+'/'+mstCount+
     ' · Thiết lập trong Quản lý tài khoản';
    info.append(whitelistHint);
    if(mst.nearest_expiry){
     const exp=document.createElement('small');
     exp.textContent=Number(mst.expiring_quantity||0)+' MST hết hạn ngày '+new Date(mst.nearest_expiry).toLocaleDateString('vi-VN');
     info.append(exp);
    }
    value.textContent=mstCount.toLocaleString('vi-VN')+' MST'+
       (sharedReadOnly.length?' · chia sẻ '+sharedReadOnly.length:'');
   }
  if(mode==='invoice')info.append(heading,detail);
  if(mode==='mst')card.classList.add('mst-entitlement-card');
  card.append(info,value);
  // Profile selection is managed exclusively on the customer portal.
  holder.append(card);
  $('lic-state').textContent=mode==='invoice'&&invLeft===0&&license?.can_reread_charged_invoices?'Hết lượt mới · được đọc lại hóa đơn cũ':license?.allowed?'Đã kích hoạt':sharedReadOnly.length?'Đã nhận MST chia sẻ':'Chưa có quyền sử dụng';
  $('lic-state').className='lic-state '+(license?.allowed?'active':'locked');
  $('lic-state').hidden=license?.allowed===true;
  const trialPanel=$('lic-trial-panel');if(trialPanel)trialPanel.hidden=!active||!!license?.allowed||!!license?.ever_had_package||!!license?.trial_used||trialActivationConfirmed;
  gate();
 }
 async function status(){
  if(!session?.access_token){license={allowed:false,reason:'Đăng nhập để xem gói sử dụng.'};emit();return license}
  const requestedUserId=session.user?.id;
  // Fetch identity and entitlement concurrently, saving one network round trip
  // without bypassing the server's mandatory-reset/authorization checks.
  const [authResult,quotaResult]=await Promise.allSettled([
   authed('/auth/v1/user',{method:'GET'}),
   rpc('autotax_my_entitlements_v118')
  ]);
  // A late response must not restore data from a user who just signed out
  // or switched to another account.
  if(!requestedUserId||session?.user?.id!==requestedUserId)return license;
  if(authResult.status==='fulfilled'){
   const latest=authResult.value;
   if(latest?.id&&latest.id===session?.user?.id){session.user=latest;void save()}
  }else console.warn('Chưa cập nhật được trạng thái tài khoản:',authResult.reason?.message);
  if(session?.user?.app_metadata?.autotax_force_password_change){
   await globalThis.DemoSecureStorage?.removeItem(LOGIN_PREF_KEY).catch(()=>{});
   license={allowed:false,force_password_change:true,reason:'Mật khẩu tạm: cần thay đổi ngay'};
   $('lic-password-box').hidden=true;
   const popup=$('lic-forced-password-dialog');
   if(popup&&!popup.open){
    $('lic-forced-password-new').value='';
    $('lic-forced-password-confirm').value='';
    $('lic-forced-password-error').hidden=true;
    popup.showModal();
   }
   message('Mật khẩu đã được Admin đặt lại. Hãy nhập hai lần mật khẩu mới trong popup.',true);
   emit();return license;
  }
  if($('lic-forced-password-dialog')?.open)$('lic-forced-password-dialog').close();
  if(quotaResult.status==='rejected')throw quotaResult.reason;
  license=quotaResult.value;
  // Server-side permissions remain authoritative; cached login never grants access.
  emit();return license;
 }
 let lastAccountCatalogueAt=0;
 async function check(){
  if(checking)return license;
  checking=true;
  try{await status()}
  catch(e){
   license={allowed:false,offline:true,reason:e.message};emit();
   message('Đang chờ đồng bộ quyền sử dụng: '+e.message,true);
  }finally{checking=false}
  render();
  if(session?.access_token&&Date.now()-lastAccountCatalogueAt>150000){
   lastAccountCatalogueAt=Date.now();
   // Download MST list and prices without blocking the signed-in screen.
   void Promise.allSettled([loadMyMst(Array.isArray(license?.share_profiles)?license.share_profiles:null),loadPackages()]).catch(e=>
    console.warn('Đồng bộ danh mục tài khoản chưa hoàn tất:',e.message));
  }
  return license;
 }
 // Console only needs a fresh quota snapshot. Do not download profiles,
 // re-check packages or reset the session while the invoice scan is active.
 async function refreshQuota(){
  if(checking||!session?.access_token)return license;
  checking=true;
  try{
   // Lightweight polling: avoid full auth/profile reload while scanning.
   const current=await authed('/rest/v1/rpc/autotax_my_entitlements_v118',{
    method:'POST',body:'{}',signal:AbortSignal.timeout(12000)
   });
   if(current)license=current;
  }catch(error){console.warn('Chưa làm mới được hạn mức phiên quét:',error.message)}
  finally{checking=false}
  return license;
 }
 const accountFlow=globalThis.AutoTaxAccountFlow;
 let authScreen='login',otpEmail='',otpType='',otpSentAt=0,otpBusy=false,recoverySession=null,pendingSignupPassword='';
 const authBusy=()=>otpBusy||$('lic-login').disabled||$('lic-register-submit').disabled||$('lic-forgot-submit').disabled;
 function showAuthScreen(screen){
  authScreen=screen;const root=$('lic-auth');root.dataset.authScreen=screen;
  for(const el of root.querySelectorAll('[data-screen]'))el.hidden=el.dataset.screen!==screen;
  const title=$('lic-auth-title');title.textContent={login:'Chào mừng quay lại!',signup:'Đăng ký',forgot:'Quên mật khẩu',otp:'Xác thực OTP'}[screen];
  $('lic-auth-tag').textContent={login:'Đăng nhập',signup:'Đăng ký',forgot:'Quên mật khẩu',otp:'OTP'}[screen];
  $('lic-auth-back').hidden=screen==='login';
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)root.querySelector('[data-screen="'+screen+'"]').animate([{opacity:.3,transform:'translateY(20px)'},{opacity:1,transform:'translateY(0)'}],{duration:320,easing:'ease-out'});
 }
 function otpMessage(value){$('lic-otp-status').textContent=value||''}
 function revokeOtpSession(data){return data?.access_token?request('/auth/v1/logout?scope=local',{method:'POST'},data.access_token).catch(()=>{}):Promise.resolve()}
 function clearOtp(){
  if(recoverySession)void revokeOtpSession(recoverySession);
  recoverySession=null;otpEmail='';otpType='';otpSentAt=0;pendingSignupPassword='';
  for(const id of ['lic-otp-code','lic-otp-password','lic-otp-confirm','lic-register-password','lic-register-confirm'])$(id).value='';
  $('lic-otp-form').hidden=false;$('lic-otp-reset').hidden=true;otpMessage('');
 }
 function openOtp(email,type){
  otpEmail=email;otpType=type;otpSentAt=Date.now();$('lic-otp-recipient').textContent=email;$('lic-otp-code').value='';
  $('lic-register-password').value='';$('lic-register-confirm').value='';
  $('lic-otp-form').hidden=false;$('lic-otp-reset').hidden=true;showAuthScreen('otp');otpMessage('Kiểm tra email và thư mục Spam. Mã có hiệu lực 5 phút.');updateOtpButtons();
 }
 function updateOtpButtons(){const sec=Math.max(0,Math.ceil((otpSentAt+60000-Date.now())/1000));$('lic-otp-resend').disabled=otpBusy||!otpEmail||!!recoverySession||sec>0;$('lic-otp-resend').textContent=sec?'Gửi lại mã ('+sec+'s)':'Gửi lại mã';$('lic-otp-submit').disabled=otpBusy;$('lic-otp-save').disabled=otpBusy}
 function sendRecovery(email){return request('/auth/v1/recover?redirect_to='+encodeURIComponent('https://tracuuhoadon.top/signin/?type=recovery'),{method:'POST',body:JSON.stringify({email})},null)}
 const DUPLICATE_EMAIL_MESSAGE='Email đã tồn tại.';
 function signupEmailExists(error){
  return /user_already_exists|email_exists|identity_already_exists|user already registered|email already (registered|exists|in use)|already registered/i.test(String(error?.message||error||''));
 }
 function registerStatus(value,failed=false){
  const el=$('lic-register-status');el.hidden=!value;el.textContent=value||'';
  el.classList.toggle('error',failed);
 }
 async function finishAccountLogin(email,password,startedAt=Date.now()){
  const signedInUserId=session?.user?.id||'',epoch=authActionEpoch;
  const committed=await save({clearManualSignout:true,startedAt});
  if(epoch!==authActionEpoch||session?.user?.id!==signedInUserId)return;
  if(!committed){session=null;render();emit();return;}
  localLogoutAt=0;vaultUnlockedUser='';
  license={allowed:false,reason:'Đang đồng bộ quyền sử dụng…'};
  $('lic-password').value='';
  // Register the one unlock flight BEFORE rendering or emitting a profile event.
  // Every MST read waits for the password from this successful login.
  const task=Promise.resolve().then(async()=>{
   if(epoch!==authActionEpoch||session?.user?.id!==signedInUserId)return false;
   if(session?.user?.app_metadata?.autotax_force_password_change){await globalThis.DemoSecureStorage?.removeItem(LOGIN_PREF_KEY).catch(()=>{});return false;}
   try{
    await serializeSessionWrite(async()=>{
     if(epoch!==authActionEpoch||session?.user?.id!==signedInUserId)return;
     if($('lic-remember-login')?.checked!==false)await rememberLogin(session.user.email||email,password).catch(()=>{});
     else await globalThis.DemoSecureStorage?.removeItem(LOGIN_PREF_KEY).catch(()=>{});
    });
    if(epoch!==authActionEpoch||session?.user?.id!==signedInUserId)return false;
    const result=await window.AutoTaxSharedMstVault.unlock(signedInUserId,password);
    if(epoch!==authActionEpoch||session?.user?.id!==signedInUserId||!result?.unlocked)return false;
    return notifyVaultReady(signedInUserId);
   }catch(error){if(epoch===authActionEpoch&&session?.user?.id===signedInUserId)message('Đã đăng nhập. Kho MST chưa đồng bộ: '+error.message,true);return false;}
  });
  unlockFlight={owner:signedInUserId,task};
  void task.finally(()=>{if(unlockFlight?.task===task)unlockFlight=null;});
  render();emit();message('Đăng nhập thành công. Đang mở kho MST…');
  await task;
  if(epoch!==authActionEpoch||session?.user?.id!==signedInUserId)return;
  void check().catch(error=>message('Chưa đồng bộ quyền sử dụng: '+error.message,true));
 }
 async function auth(kind){
  const operationEpoch=authActionEpoch,operationStartedAt=Date.now();
  const registering=kind==='register';if(!registering){$('lic-login-recovery').hidden=true;message('');}
  const email=accountFlow.normalizeEmail($(registering?'lic-register-email':'lic-email').value),password=$(registering?'lic-register-password':'lic-password').value;
  if(!email||!password){
   if(registering)return registerStatus('Vui lòng nhập email và mật khẩu AutoTax.',true);
   return message('Nhập email và mật khẩu.',true);
  }
  if(kind==='register'&&!/^[^@\s]+@gmail\.com$/i.test(email))
   return registerStatus('Chỉ hỗ trợ đăng ký bằng Gmail.',true);
  $('lic-login').disabled=$('lic-register').disabled=true;
  if(registering){$('lic-register-submit').disabled=true;registerStatus('Đang đăng ký tài khoản trên máy chủ…')}
  try{
   if(kind==='register'){
    const name=accountFlow.normalizeName($('lic-register-name').value);
    const username=$('lic-register-username').value.trim().toLowerCase();
    const invalid=accountFlow.validateSignup({name,email,password,confirmPassword:$('lic-register-confirm').value});
    if(!accountFlow.validUsername(username))return registerStatus('User đăng nhập phải có 4–32 ký tự hợp lệ.',true);
    if(invalid)return registerStatus(invalid,true);
    const available=await request('/rest/v1/rpc/autotax_username_available_v130',
       {method:'POST',body:JSON.stringify({p_username:username}),signal:AbortSignal.timeout(15000)},null);
    if(!available)return registerStatus('User đăng nhập đã được sử dụng.',true);
    const signup=await request('/auth/v1/signup',
       {method:'POST',body:JSON.stringify({email,password,data:{full_name:name,display_name:name,username}}),signal:AbortSignal.timeout(25000)},null);
    // Supabase may return an obfuscated user with no identities instead of an error.
    if(accountFlow.duplicateSignup(signup))
     return registerStatus(DUPLICATE_EMAIL_MESSAGE,true);
    if(signup?.access_token){
     await request('/auth/v1/logout?scope=local',{method:'POST'},signup.access_token).catch(()=>{});
     throw Error('Máy chủ chưa bật xác minh email.');
    }
    if(operationEpoch!==authActionEpoch||authScreen!=='signup'||session?.access_token)return;
    pendingSignupPassword=password;openOtp(email,'email');
    return;
   }else{
    const authenticated=email.includes('@')?await request('/auth/v1/token?grant_type=password',
     {method:'POST',body:JSON.stringify({email,password})},null):await accountFlow.usernameSession(email,password);
    // A pending login started before a logout must never revive that session.
    if(operationEpoch!==authActionEpoch)return;
    session=authenticated;
   }
   await finishAccountLogin(email,password,operationStartedAt);
  }catch(e){
   const timedOut=e.name==='TimeoutError'||e.name==='AbortError';
   if(registering)registerStatus(timedOut?'Máy chủ phản hồi quá chậm. Kiểm tra mạng rồi thử lại.':signupEmailExists(e)?DUPLICATE_EMAIL_MESSAGE:accountFlow.message(e),true);
   else {message(accountFlow.message(e),true);$('lic-login-recovery').hidden=!/email_not_confirmed|email not confirmed|chưa xác (?:minh|thực)/i.test(String(e.message||e.code||''));}
  }finally{
   $('lic-login').disabled=$('lic-register').disabled=false;
   if(registering)$('lic-register-submit').disabled=false;
  }
 }
 async function loadPackages(){
  try{
   packages=await rpc('addon_list_packages');data365Active=false;
   const fingerprint=JSON.stringify([packages||[],data365Active]);
   if(fingerprint===renderedPackagesFingerprint&&$('lic-package-list')?.childElementCount)return;
   renderedPackagesFingerprint=fingerprint;
   const holder=$('lic-package-list');holder.replaceChildren();
   const defaults=['T100','T200','T500','T1000','T5000','MST1','MST5','MST10','MST20','MST50'];
   const ordered=[...defaults.map(code=>(packages||[]).find(p=>p.code===code)).filter(Boolean),
     ...(packages||[]).filter(p=>!defaults.includes(p.code)&&p.code!=='DATA365'&&p.family!=='storage')];
   let customHeading=false;
   for(const p of ordered){
    if(!defaults.includes(p.code)&&!customHeading){
     const heading=document.createElement('strong');heading.textContent='Gói bổ sung';
     heading.style.cssText='display:block;width:100%;padding:8px 0;color:#b80010';
     holder.append(heading);customHeading=true;
    }
    const card=document.createElement('div');card.className='license-package';
    const details=document.createElement('div');
    const name=document.createElement('b');name.textContent=p.name||p.code;
    const description=document.createElement('small');
    description.textContent=p.family==='storage'
      ? (p.description||'Đồng bộ file danh mục hàng hóa giữa các thiết bị')+' · '+(p.validity_days||365)+' ngày. Không ảnh hưởng số lượt/MST.'
      : p.family==='mst'
      ? (p.description?p.description+' · ':'')+(p.validity_days?p.validity_days+' ngày · ':'')+'Không giới hạn số hóa đơn tra cứu trong phạm vi MST được quản lý.'
      : (p.description?p.description+' · ':'')+'Không giới hạn MST tra cứu theo số lượt đã mua; tối đa 100 hồ sơ MST lưu cùng lúc.';
    const price=document.createElement('strong');price.textContent=money(p.price_vnd);
    details.append(name,description,price);
    const button=document.createElement('button');button.type='button';button.textContent='Chọn mua';
    button.dataset.package=p.code;
    button.disabled=p.family==='mst'&&!p.validity_days;
    card.append(details,button);holder.append(card);
   }
   if(!holder.childElementCount){const empty=document.createElement('small');empty.textContent='Hiện chưa có gói mở bán.';holder.append(empty)}
  }catch(e){message('Không tải được danh sách gói: '+e.message,true)}
 }
 async function chooseMstPurchaseMode(p){
  const dialog=$('lic-mst-purchase-mode-dialog'),qty=$('lic-mst-purchase-quantity'),
   duration=$('lic-mst-purchase-duration'),cancel=$('lic-mst-purchase-cancel');
  const current=Number(license?.packages?.mst?.active_quantity||0);
  const units=Number(p.quantity||0),days=Number(p.validity_days||365);
  const combo=!!p.is_combo;
  const renewing=Math.min(current,units),additional=Math.max(0,units-renewing);
  $('lic-mst-purchase-preview').textContent=combo?
   'Gói Combo giữ quy tắc tăng số lượng như trước; không chuyển số lượt hóa đơn thành ngày MST.':
   current>0?
    (renewing+' MST đang dùng được gia hạn thêm '+days+
      ' ngày từ hạn cũ; '+additional+' MST mới (nếu có) dùng '+days+' ngày từ khi thanh toán.'):
    'Chưa có MST còn hạn để gia hạn. Chọn Tăng số lượng dùng.';
  duration.disabled=combo||current<1;
  duration.title=combo?'Gói Combo không hỗ trợ tăng thời gian':
    current<1?'Chưa có MST còn hạn để gia hạn':'Ưu tiên gia hạn số MST đang dùng';
  return new Promise(resolve=>{
   let settled=false;
   const close=mode=>{
    if(settled)return;settled=true;dialog.close();
    qty.removeEventListener('click',onQty);
    duration.removeEventListener('click',onDuration);
    cancel.removeEventListener('click',onCancel);
    dialog.removeEventListener('cancel',onCancel);
    dialog.removeEventListener('close',onCancel);
    resolve(mode);
   };
   const onQty=()=>close('capacity'),onDuration=()=>close('duration'),onCancel=()=>close(null);
   qty.addEventListener('click',onQty);
   duration.addEventListener('click',onDuration);
   cancel.addEventListener('click',onCancel);
   dialog.addEventListener('cancel',onCancel);
   dialog.addEventListener('close',onCancel);
   dialog.showModal();
  });
 }
 let paidSuccessTimeout=null,paidSuccessInterval=null;
 function closePaidSuccess(){
  if(paidSuccessTimeout)clearTimeout(paidSuccessTimeout);
  if(paidSuccessInterval)clearInterval(paidSuccessInterval);
  paidSuccessTimeout=null;paidSuccessInterval=null;
  const dialog=$('lic-payment-success-dialog');if(dialog?.open)dialog.close();
 }
 function showPaidSuccess(code,mode){
  const dialog=$('lic-payment-success-dialog');
  if(!dialog)return;
  closePaidSuccess();
  $('lic-payment-success-text').textContent='Đã ghi nhận thanh toán gói '+code+
   (mode==='duration'?' · Tăng thời gian dùng':mode==='capacity'?' · Tăng số lượng dùng':'')+
   '. Hạn mức được cập nhật từ máy chủ.';
  dialog.showModal();
  const until=Date.now()+5000;
  const tick=()=>{$('lic-payment-success-countdown').textContent=
   'Tự đóng sau '+Math.max(0,Math.ceil((until-Date.now())/1000))+' giây';};
  tick();
  paidSuccessInterval=setInterval(tick,500);
  paidSuccessTimeout=setTimeout(closePaidSuccess,5000);
 }
 $('lic-payment-success-close')?.addEventListener('click',closePaidSuccess);
 // Keep the visible QR responsive. Hidden panels poll less often, but still
 // reconcile payment status through the same authoritative Supabase RPC.
 function paymentStatusPollMs(hidden){return hidden?15000:5000}
 let paymentEpoch=0,activeQr=null,paymentCreating=false;
 function closePayment(inline=false){
  ++paymentEpoch;clearInterval(timer);timer=null;
  const box=$(inline?'tendooData365Payment':'lic-payment');
  if(box){if(box.tagName==='DIALOG'&&box.open)box.close();box.hidden=true;}
  if(!inline)activeQr=null;
 }
 async function buy(code,btn,inline=false,options={}){
  if(!session?.access_token){message('Đăng nhập AutoTax trước khi mua gói.',true);return}
  if(inline||code==='DATA365')throw Error('DATA365 đã ngừng cung cấp. Danh mục chỉ lưu trên thiết bị.');
  if(!btn||btn.disabled||paymentCreating)return;
  const selectedPackage=(packages||[]).find(p=>p.code===code);
  if(!inline&&selectedPackage?.family==='mst'&&!options.purchaseMode){
   const chosen=await chooseMstPurchaseMode(selectedPackage);
   if(!chosen)return;
   options={...options,purchaseMode:chosen};
  }
  paymentCreating=true;btn.disabled=true;
  const status=inline?$('tendooData365Status'):null;
  const notify=text=>{if(status)status.textContent=text;else message(text)};
  // Open the payment panel immediately and guard old responses when a user
  // closes or switches packages during the server request.
  closePayment(false);closePayment(true);
  const epoch=paymentEpoch;
  const box=$(inline?'tendooData365Payment':'lic-payment');
  const img=$(inline?'tendooData365Qr':'lic-qr');
  const info=$(inline?'tendooData365Info':'lic-payment-info');
  box.hidden=false;
  if(box.tagName==='DIALOG'&&!box.open)box.showModal();
  img.hidden=true;img.removeAttribute('src');
  if(!inline)$('lic-qr-countdown').textContent='Đang tạo QR có thời hạn 10 phút…';
  info.textContent='Đang tạo đơn thanh toán '+code+' và mã QR bảo mật…';
  notify('Đang yêu cầu QR từ máy chủ…');
  try{
   const d=await authed('/functions/v1/addon-create-order',{
    method:'POST',body:JSON.stringify({package_code:code,coupon_code:options.coupon||null,replace_order_id:options.replaceId||null,mst_purchase_mode:options.purchaseMode||null})
   });
   if(epoch!==paymentEpoch)return;
   if(!d.success||!d.order?.order_id)throw Error(d.error||'Không tạo được đơn thanh toán.');
   if(d.auto_activated||Number(d.order?.amount_vnd)===0){
    closePayment(inline);
    await check();
    notify('Mã khuyến mãi đã giảm đơn về 0đ. Gói '+code+' đã được kích hoạt.');
    if(!inline)showPaidSuccess(code,options.purchaseMode);
    if(inline){
     data365Active=true;
     if($('tendooData365Buy'))$('tendooData365Buy').hidden=true;
     document.dispatchEvent(new CustomEvent('autotax-data365-active'));
    }
    return;
   }
   if(!d.payment?.qr_url)throw Error('Máy chủ chưa trả mã QR thanh toán.');
   if(!inline&&selectedPackage?.family==='mst'&&!d.order?.mst_purchase_mode){
    const mode=options.purchaseMode||'capacity';
    await rpc('autotax_set_mst_purchase_mode_v120',{p_order_id:d.order.order_id,p_mode:mode});
    if(epoch!==paymentEpoch)return;
   }
   const qrUrl=d.payment.qr_url;
   info.textContent=money(d.payment.amount_vnd)+' · '+d.payment.bank_name+
    ' · '+d.payment.account_name+' · Nội dung: '+d.payment.transfer_content;
   img.onload=()=>{if(epoch===paymentEpoch)img.hidden=false;};
   img.onerror=()=>{if(epoch===paymentEpoch)notify('Ảnh QR tải lỗi. Vui lòng thử tạo QR mới hoặc sử dụng thông tin chuyển khoản đã hiển thị.')};
   img.loading='eager';img.decoding='async';img.fetchPriority='high';
   img.src=qrUrl;
   if(!inline){
    activeQr={orderId:d.order.order_id,code,purchaseMode:options.purchaseMode||null};
    $('lic-coupon-code').value=options.coupon||'';
    $('lic-coupon-status').textContent=options.coupon?
     ('Mã '+options.coupon+' · giảm '+money(d.order.discount_amount_vnd||0)+
      ' · số tiền cần trả '+money(d.payment.amount_vnd)):
      (options.replaceId?'Đã bỏ mã và tạo QR theo giá gốc.':'Nhập mã giảm giá để nhận QR mới.');
   }
   const expires=Date.parse(d.payment.expires_at||d.order.qr_expires_at||'');
   notify('Gói '+code+(options.purchaseMode==='duration'?' · Tăng thời gian dùng':
    options.purchaseMode==='capacity'?' · Tăng số lượng dùng':'')+
    '. QR có thời hạn 10 phút, hệ thống tự xác nhận. Bấm Đóng QR để thoát.');
   // One status request per order at a time. Chrome side panels may stay hidden
   // while a slow Supabase response is still pending; never pile up requests.
   let statusPollBusy=false,lastStatusPollAt=0;
   timer=setInterval(async()=>{
    if(epoch!==paymentEpoch)return;
    if(!inline){
     const remain=Number.isFinite(expires)?Math.max(0,Math.ceil((expires-Date.now())/1000)):600;
     $('lic-qr-countdown').textContent='QR còn hiệu lực: '+String(Math.floor(remain/60)).padStart(2,'0')+':'+String(remain%60).padStart(2,'0');
    }
    if(statusPollBusy||Date.now()-lastStatusPollAt<paymentStatusPollMs(document.hidden))return;
    statusPollBusy=true;lastStatusPollAt=Date.now();
    try{
     const order=await rpc('addon_my_order_status',{p_order_id:d.order.order_id});
     if(epoch!==paymentEpoch)return;
     if(order?.status==='paid'){
      if(inline)closePayment(true);
      else{
       clearInterval(timer);timer=null;img.hidden=true;
       info.textContent='✓ Thanh toán thành công! Gói '+code+' đã kích hoạt. Bấm Đóng QR để thoát.';
       $('lic-qr-countdown').textContent='Đã xác nhận thanh toán thành công';
       $('lic-coupon-apply').disabled=true;
      }
      await check();
      notify('Thanh toán thành công, gói '+code+' đã được kích hoạt.');
      if(inline){
       data365Active=true;
       if($('tendooData365Buy'))$('tendooData365Buy').hidden=true;
       document.dispatchEvent(new CustomEvent('autotax-data365-active'));
      }
      return;
     }
     if(['cancelled','failed','refunded'].includes(order?.status)){
      if(inline)closePayment(true);else{clearInterval(timer);timer=null;img.hidden=true;info.textContent='Đơn không còn hiệu lực ('+order.status+'). Bấm Đóng QR để thoát.';}
      notify('Đơn không còn hiệu lực: '+order.status);return;
     }
     if(Number.isFinite(expires)&&Date.now()>expires){
      if(inline)closePayment(true);else{clearInterval(timer);timer=null;img.hidden=true;info.textContent='QR đã hết hạn 10 phút. Không sử dụng mã cũ. Bấm Đóng QR để thoát.';$('lic-qr-countdown').textContent='QR đã hết hạn';}
      notify('QR đã hết hạn 10 phút. Tạo đơn mới nếu chưa thanh toán.');
     }
    }catch(error){if(epoch===paymentEpoch)notify('Đang chờ thanh toán: '+error.message)}
    finally{statusPollBusy=false}
   },5000);
  }catch(error){
   if(epoch===paymentEpoch){
    info.textContent='Chưa tạo được QR thanh toán. '+(error.message||error);
    notify('Không tạo được đơn: '+error.message);
    if(!inline)message(error.message,true);
   }
  }finally{paymentCreating=false;btn.disabled=false}
 }
 async function startMstTrial(){
  const btn=$('lic-trial-start');btn.disabled=true;
  try{
   const result=await rpc('addon_start_dual_trial');
   trialActivationConfirmed=true;$('lic-trial-panel').hidden=true;
   await check();
   message('Đã kích hoạt dùng thử 7 ngày: quản lý 1 MST và 100 tờ hóa đơn. Tự do tra cứu trong chế độ số tờ; đăng ký MST sau khi chuyển chế độ MST. Hết hạn '+new Date(result.expires_at).toLocaleDateString('vi-VN')+'.');
  }catch(e){message('Không kích hoạt được dùng thử: '+e.message,true)}
  finally{btn.disabled=false}
 }
 async function mstConsentStatus(mst){
  return rpc('autotax_mst_consent_status_v128',{p_mst:String(mst||'').replace(/\D/g,'')});
 }
 async function mstConsentDecide(mst,grant){
  return rpc('autotax_mst_consent_decide_v128',
    {p_mst:String(mst||'').replace(/\D/g,''),p_grant:!!grant});
 }
 async function rememberSignedInMst(mst,{grant=true}={}){
  if(!session?.access_token)throw Error('Vui lòng đăng nhập AutoTax.');
  const number=String(mst||'').replace(/\D/g,'');
  if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(number))throw Error('MST không hợp lệ.');
  // Every verified GDT login is saved, including counted-invoice mode.
  // Only MST mode can auto-grant an unused paid/trial whitelist slot.
  // A shared MST is read-only; signing in must not spend a personal MST slot.
  if((license?.share_mst_allowed||[]).includes(number)){
   await loadMyMst();return {allowed:true,source:'mst_share'};
  }
  if(!grant){
   // Explicitly saving a profile must not silently spend a paid MST whitelist slot.
   if(profileAllowedMsts.includes(number))return {allowed:true,source:'previous_grant'};
   await rpc('addon_add_mst_profile_v33',{p_mst:number});
   await loadMyMst();
   return {allowed:false,warning:'grant_not_selected'};
  }
  const result=await rpc('addon_register_gdt_signin_v115',{p_mst:number});
  await loadMyMst();
  return result;
 }
 function requireMstAllowed(mst){
  const number=String(mst||'').replace(/\D/g,'');
  if(license?.mode==='invoice'){
   if(Number(license?.packages?.invoice?.remaining||0)>0 ||
      license?.can_reread_charged_invoices)return true;
  }else if(profileAllowedMsts.includes(number))return true;
  const dlg=$('lic-mst-limit-dialog');if(dlg&&!dlg.open)dlg.showModal();
  return false;
 }
 async function markTaxPasswordUpdated(mst){
  try{await rpc('addon_mark_mst_password_updated',{p_mst:mst})}
  catch(error){console.warn('Không ghi được ngày cập nhật mật khẩu Thuế:',error.message)}
 }
 function ensureTrialPanel(){
  if($('lic-trial-start')){if(!$('lic-trial-start').dataset.bound){$('lic-trial-start').addEventListener('click',startMstTrial);$('lic-trial-start').dataset.bound='1'}return;}if(!$('lic-entitlements'))return;
  const wrapper=document.createElement('div');wrapper.id='lic-trial-panel';wrapper.className='license-entitlement';
  const content=document.createElement('div');
  const title=document.createElement('b');title.textContent='Dùng thử 7 ngày · 1 MST + 100 tờ';
  const hint=document.createElement('small');hint.textContent='Không cần MST để kích hoạt. Sau đó thêm MST trong Quản lý tài khoản hoặc ngay màn hình đăng nhập cổng Thuế.';
  const input=document.createElement('input');input.id='lic-trial-mst';input.hidden=true;
  const button=document.createElement('button');button.id='lic-trial-start';button.type='button';button.textContent='Kích hoạt dùng thử';
  button.addEventListener('click',startMstTrial);
  content.append(title,hint,input);wrapper.append(content,button);
  $('lic-entitlements').insertAdjacentElement('afterend',wrapper);
 }
 const verifiedName=value=>{
  const s=String(value||'').trim().replace(/\s+/g,' ');
  return s.length>=3&&s.length<=120&&/[\p{L}]/u.test(s)&&
   !/^(khách lẻ|khach le)$/i.test(s)?s:'';
 };
 async function autoNameFromGdt(info){
  const mst=String(info?.mst||'').replace(/\D/g,''),
   label=verifiedName(info?.company);
  if(!session?.access_token||!label||!profileMsts.includes(mst))return false;
  try{
   const rows=await rpc('addon_list_my_mst_assignments');
   const item=(rows||[]).find(x=>String(x.mst||'').replace(/\D/g,'')===mst);
   if(!item||item.name_verified_at)return false;
   await rpc('addon_confirm_gdt_mst_name',{p_mst:mst,p_display_name:label});
   await loadMyMst();return true;
  }catch(e){console.warn('AutoTax: không lưu được tên hồ sơ đã xác thực',e.message);return false}
 }
 async function loadMyMst(sharedFromEntitlement=null){
  if(!session?.access_token){
   profileMsts=[];profileAllowedMsts=[];profileNames={};sharedProfileMsts=[];emitProfiles();return;
  }
  const requestedUserId=session.user?.id;
  try{
   const [rows,sharedProfiles]=await Promise.all([
      rpc('addon_list_my_mst_assignments'),
      Array.isArray(sharedFromEntitlement)?Promise.resolve(sharedFromEntitlement):rpc('autotax_share_profiles_v1')
   ]);
   if(!requestedUserId||session?.user?.id!==requestedUserId)return;
   const shared=Array.isArray(sharedProfiles)?sharedProfiles:[];
   sharedProfileMsts=shared.map(x=>String(x.mst||'').replace(/\D/g,'')).filter(Boolean);
   // Shared MSTs grant tax-ID access, not invoice quota.
   const sharedMstPackageMsts=shared.filter(x=>
     x.shared_readonly===true)
     .map(x=>String(x.mst||'').replace(/\D/g,'')).filter(Boolean);
   const current=globalThis.AutoTaxGdtProfile;
   const approved=verifiedName(current?.company),
    verifiedMst=String(current?.mst||'').replace(/\D/g,'');
   if(approved){
    const match=(rows||[]).find(x=>String(x.mst||'').replace(/\D/g,'')===verifiedMst);
    if(match&&!match.name_verified_at){
     try{
      await rpc('addon_confirm_gdt_mst_name',{p_mst:verifiedMst,p_display_name:approved});
      match.display_name=approved;match.name_verified_at=new Date().toISOString();
     }catch(error){console.warn('Chưa đồng bộ được tên NNT:',error.message)}
    }
   }
   const shareMsts=(license?.share_mst_allowed||[]).map(x=>String(x||'').replace(/\D/g,'')).filter(Boolean);
   const nextProfiles=[...new Set([...(rows||[]).map(x=>String(x.mst||'').replace(/\D/g,'')).filter(Boolean),
     ...shared.map(x=>String(x.mst||'').replace(/\D/g,'')).filter(Boolean),...shareMsts])];
   const removed=profileMsts.filter(m=>!nextProfiles.includes(m));
   if(removed.length&&session.user?.id){
    const historyKey='autotax_invoice_history_v1';
    const stored=await chrome.storage.local.get(historyKey);
    const history=stored[historyKey];
    if(history?.records){
     for(const [key,value] of Object.entries(history.records))
      if(removed.includes(String(value.mst||key.split('|')[0])))
       delete history.records[key];
     await chrome.storage.local.set({[historyKey]:history});
    }
    for(const mst of removed)
     await globalThis.DemoSecureStorage?.removeItem('gdt:'+session.user.id+':'+mst).catch(()=>{});
   }
   profileMsts=nextProfiles;
   void migratePreviousMstPasswords(nextProfiles);
   // ✓ means active MST-package entitlement only; do not count invoice-only
   // sharing here. Invoice permissions are checked separately above.
   profileAllowedMsts=[...new Set([...(rows||[]).filter(x=>x.mst_allowed===true)
     .map(x=>String(x.mst||'').replace(/\D/g,'')).filter(Boolean),...shareMsts,...sharedMstPackageMsts])];
   profileNames=Object.fromEntries((rows||[])
    .map(x=>[String(x.mst||'').replace(/\D/g,''),verifiedName(x.display_name)])
    .filter(([,value])=>!!value));
   for(const profile of shared){
    const mst=String(profile.mst||'').replace(/\D/g,'');
    if(mst&&!profileNames[mst])profileNames[mst]=String(profile.display_name||'MST chia sẻ · chỉ xem');
   }
   for(const mst of shareMsts)if(!profileNames[mst])profileNames[mst]='MST chia sẻ · chỉ xem';
   emitProfiles();
   render();
   void flushPendingMstPasswords().catch(error=>console.warn('Đang chờ đồng bộ MST:',error.message));
   void showPasswordAgeReminder(rows||[]).catch(()=>{});
  }catch(error){
   profileMsts=[];profileAllowedMsts=[];profileNames={};sharedProfileMsts=[];emitProfiles();
   message('Không tải được danh sách hồ sơ MST: '+error.message,true);
  }
 }
 async function showPasswordAgeReminder(rows){
  if(license?.mode!=='mst'||!session?.user?.id)return;
  const due=(rows||[]).find(row=>row.password_updated_at&&
   Date.now()-new Date(row.password_updated_at).getTime()>=80*86400000);
  if(!due)return;
  const key='autotax-gdt-pwd-reminder-v113-'+session.user.id+':'+due.mst;
  const today=new Date().toISOString().slice(0,10);
  const saved=await chrome.storage.local.get(key);
  if(saved[key]===today)return;
  await chrome.storage.local.set({[key]:today});
  const popup=$('lic-password-age-dialog');
  if(popup&&!popup.open){
   const days=Math.floor((Date.now()-new Date(due.password_updated_at).getTime())/86400000);
   $('lic-password-age-text').textContent='MST '+due.mst+' đã '+days+
    ' ngày kể từ khi lưu/sửa mật khẩu trong AutoTax. Hãy kiểm tra mật khẩu trên cổng Thuế.';
   popup.showModal();
  }
 }
 async function completeForcedPassword(){
  const dialog=$('lic-forced-password-dialog'),
   password=$('lic-forced-password-new').value,
   confirmed=$('lic-forced-password-confirm').value,
   errorBox=$('lic-forced-password-error'),
   button=$('lic-forced-password-save');
  const fail=text=>{errorBox.textContent=text;errorBox.hidden=false};
  errorBox.hidden=true;
  if(password.length<8||password.length>128)return fail('Mật khẩu phải dài từ 8 đến 128 ký tự.');
  if(password==='000000')return fail('Không được dùng lại mật khẩu tạm 000000.');
  if(password!==confirmed)return fail('Hai lần nhập mật khẩu chưa trùng khớp.');
  if(!session?.access_token)return fail('Phiên đăng nhập đã hết hạn.');
  button.disabled=true;
  try{
   const result=await authed('/functions/v1/autotax-admin-password-reset',{
    method:'POST',body:JSON.stringify({action:'complete',new_password:password})
   });
   if(!result?.ok)throw Error(result?.error||'Không thể lưu mật khẩu mới.');
   // Close the successful admin-reset popup before local vault cleanup.
   if(dialog?.open)dialog.close();
   try{await window.AutoTaxSharedMstVault?.rekey(password)}
   catch(e){console.warn('Khóa đồng bộ MST cần khôi phục sau khi đổi mật khẩu:',e.message)}
   const email=session.user?.email||'';
   session=null;license={allowed:false};await save();
   await globalThis.DemoSecureStorage?.removeItem(LOGIN_PREF_KEY).catch(()=>{});
   $('lic-email').value=email;$('lic-password').value='';
   $('lic-forced-password-new').value='';$('lic-forced-password-confirm').value='';
   if(dialog.open)dialog.close();
   $('lic-password-box').hidden=true;render();
   message('Đã đổi mật khẩu. Hãy đăng nhập lại bằng mật khẩu mới.');
  }catch(e){fail('Không lưu được mật khẩu: '+(e.message||String(e)))}
  finally{button.disabled=false}
 }
 async function changePassword(){
  const current=$('lic-current-password').value,password=$('lic-new-password').value,
   forced=!!session?.user?.app_metadata?.autotax_force_password_change;
  if(!forced&&!current)return message('Nhập mật khẩu hiện tại để xác minh.',true);
  if(password.length<(forced?10:8))return message('Mật khẩu mới phải có ít nhất '+(forced?10:8)+' ký tự.',true);
  if(current===password)return message('Mật khẩu mới phải khác mật khẩu hiện tại.',true);
  const btn=$('lic-password-save');btn.disabled=true;
  try{
   if(forced){
    const result=await authed('/functions/v1/autotax-admin-password-reset',{
     method:'POST',body:JSON.stringify({action:'complete',new_password:password})
    });
    if(!result.ok)throw Error(result.error||'Không đổi được mật khẩu tạm.');
    try{await window.AutoTaxSharedMstVault?.rekey(password)}
    catch(e){console.warn('Đổi mật khẩu tạm nhưng chưa re-key MST:',e.message)}
    const email=session.user.email;
    session=null;license={allowed:false};await save();
    await globalThis.DemoSecureStorage?.removeItem(LOGIN_PREF_KEY).catch(()=>{});
    $('lic-email').value=email||'';$('lic-password').value='';
    message('Đã đổi mật khẩu tạm. Hãy đăng nhập lại bằng mật khẩu mới.');
    $('lic-password-box').hidden=true;render();return;
   }
   const verified=await request('/auth/v1/token?grant_type=password',{
    method:'POST',body:JSON.stringify({email:session?.user?.email,password:current})
   },null);
   if(!verified?.access_token)throw Error('Không xác minh được mật khẩu hiện tại.');
   session=verified;await save();
   await authed('/auth/v1/user',{method:'PUT',body:JSON.stringify({password})});
   try{await window.AutoTaxSharedMstVault?.rekey(password)}
   catch(e){message('Đã đổi mật khẩu AutoTax, nhưng cần cập nhật khóa MST: '+e.message,true)}
   await rememberLogin(session?.user?.email,password).catch(()=>{});
   $('lic-current-password').value='';$('lic-new-password').value='';
   $('lic-password-box').hidden=true;message('Đã cập nhật mật khẩu.');
  }catch(e){message(e.message,true)}finally{btn.disabled=false}
 }
 let logoutFlight=null,localLogoutAt=0;
 async function logout(){
  if(logoutFlight)return logoutFlight;
  const btn=$('lic-login');btn.disabled=true;
  const task=performLogout();logoutFlight=task;try{return await task}finally{if(logoutFlight===task)logoutFlight=null;btn.disabled=false;}
 }
 async function performLogout(){
  ++webCredentialImportEpoch;
  ++authActionEpoch;
  // Persist the user's local Add-on sign-out before any other UI work. An
  // active Web tab must not immediately restore this session.
  const owner=session?.user?.id||'',at=Date.now();localLogoutAt=at;unlockFlight=null;
  session=null;vaultUnlockedUser='';window.AutoTaxSharedMstVault?.lock?.();
  license={allowed:false};profileMsts=[];profileAllowedMsts=[];
  profileNames={};sharedProfileMsts=[];lastAccountCatalogueAt=0;
  let persistError=null;
  // Update this view before waiting for storage or network; background fence
  // serializes logout with Web pushes and refreshes from both panels.
  try{emitProfiles();render();emit();showAuthScreen('login')}catch(e){console.warn('Không cập nhật giao diện:',e)}
  try{const result=await serializeSessionWrite(()=>chrome.runtime.sendMessage({type:'autotax-auth-commit-v12',state:'signed_out',session:null,syncedAt:at,explicitLogout:true}));if(!result?.ok||!result.applied)throw Error('Chrome chưa xác nhận đăng xuất.');}
  catch(e){persistError=e;console.error('[AutoTax] logout storage:',e)}
  try{closePayment(false);closePayment(true)}catch(e){console.warn('Không đóng được QR:',e)}
  $('lic-email').value='';$('lic-password').value='';
  try{await globalThis.DemoSecureStorage?.removeItem(LOGIN_PREF_KEY)}
  catch(e){console.warn('Không xóa được đăng nhập đã ghi nhớ:',e)}
  message(persistError?'Đã thoát giao diện, nhưng Chrome chưa lưu đăng xuất: '+persistError.message:
   'Đã đăng xuất AutoTax trên Add-on và Web.',!!persistError);
  // Web receives the explicit local sign-out; other devices stay signed in.
  // Never revoke the shared refresh token from the extension.

 }
 // Delegated capture handler is registered immediately instead of waiting
 // for the long account UI setup. It works even when the button is re-rendered.
 document.addEventListener('click',event=>{
  if(!event.target?.closest?.('#lic-logout'))return;
  event.preventDefault();event.stopImmediatePropagation();
  void logout().catch(error=>message('Không đăng xuất được: '+(error?.message||error),true));
 },{capture:true});
 let webCredentialImportEpoch=0;
 async function importWebMstCredential(){
  const owner=session?.user?.id,epoch=++webCredentialImportEpoch;
  if(!owner||!window.DemoNativeAuth?.importWebCredential)return;
  // The origin-local Web vault may load after the shared session is imported.
  // Keep the existing logged-in Add-on session; do not ask for a second login.
  for(const delay of [0,900,2300]){
   if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
   if(epoch!==webCredentialImportEpoch||session?.user?.id!==owner)return;
   try{
    const selected=(await chrome.storage.local.get('autotax_selected_mst_sync_v124g'))['autotax_selected_mst_sync_v124g'];
    const wanted=selected?.userId===owner?String(selected.mst||'').replace(/\D/g,''):'';
    const response=await chrome.runtime.sendMessage({type:'autotax-import-last-web-mst',userId:owner,mst:wanted});
    if(epoch!==webCredentialImportEpoch||session?.user?.id!==owner)return;
    if(!response?.ok||!response.mst)continue;
    const current=window.DemoNativeAuth.selectedMst?.();
    if(current&&current!==response.mst&&delay>0)return;
    if(!response.password&&delay<2300)continue;
    await window.DemoNativeAuth.importWebCredential(response.mst,response.password||'');
    if(response.password)return;
   }catch(error){console.warn('Web MST đang khởi tạo:',error?.message||error)}
  }
 }
 // A previously approved "remember AutoTax" login can unlock the existing
 // encrypted MST vault silently. Without that key we still sync MST metadata
 // and use locally available Web/Add-on credentials; never weaken encryption.
 let unlockFlight=null;const rememberedAttempt=new Map();
 async function notifyVaultReady(owner){
  if(session?.user?.id!==owner)return false;
  vaultUnlockedUser=owner;render();
  document.dispatchEvent(new CustomEvent('autotax-vault-unlocked',{detail:{userId:owner}}));
  void flushPendingMstPasswords().catch(()=>{});void migratePreviousMstPasswords(profileMsts).catch(()=>{});
  return true;
 }
 async function verifyVaultPassword(owner,password){
  const current=session?.user;
  if(!current?.email||current.id!==owner||!password)throw Error('Nhập mật khẩu AutoTax hiện tại.');
  const proof=await request('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email:current.email,password})},null);
  if(proof?.user?.id!==owner||!proof.access_token||session?.user?.id!==owner||proof.user.app_metadata?.autotax_force_password_change)throw Error('Không xác thực được tài khoản hiện tại.');
  // Do not replace the existing session or persist proof tokens.
  const result=await window.AutoTaxSharedMstVault.unlock(owner,password);
  if(!result?.unlocked||session?.user?.id!==owner)throw Error('Kho MST chưa mở được.');
  return notifyVaultReady(owner);
 }
 async function autoUnlockRememberedVault(){
  const owner=session?.user?.id,email=String(session?.user?.email||'').trim().toLowerCase();
  if(!owner||!email||session?.user?.app_metadata?.autotax_force_password_change)return false;
  if(unlockFlight?.owner===owner)return unlockFlight.task;
  const task=(async()=>{
   try{
    const vault=window.AutoTaxSharedMstVault;
    if(await vault.unlocked()||await vault.resume())return notifyVaultReady(owner);
    const raw=await globalThis.DemoSecureStorage?.getItem(LOGIN_PREF_KEY),saved=raw?JSON.parse(raw):null;
    if(!saved?.password||String(saved.email||'').trim().toLowerCase()!==email||session?.user?.id!==owner)return false;
    if(Date.now()-(rememberedAttempt.get(owner)||0)<60000)return false;rememberedAttempt.set(owner,Date.now());
    return await verifyVaultPassword(owner,saved.password);
   }catch{return false;}
  })();unlockFlight={owner,task};
  try{return await task}finally{if(unlockFlight?.task===task)unlockFlight=null;}
 }
 async function ensureMstVault(){
  const uid=session?.user?.id;
  if(unlockFlight?.owner===uid)return unlockFlight.task;
  if(await window.AutoTaxSharedMstVault?.unlocked())return true;
  return autoUnlockRememberedVault();
 }
 async function init(){
  ensureTrialPanel();
  // Local session first: render instantly. No network or vault operation is
  // allowed to block the previously authenticated account from appearing.
  const stored=await chrome.storage.local.get([STORE,MANUAL_SIGNOUT]);
  // If Chrome restores a stale token after explicit sign-out, honor the
  // persisted logout tombstone until a new user-confirmed login clears it.
  session=stored[MANUAL_SIGNOUT]?.at?null:(stored[STORE]||null);
  if(stored[MANUAL_SIGNOUT]?.at&&stored[STORE])
   void chrome.storage.local.set({[STORE]:null}).catch(()=>{});
  if(session?.access_token&&session?.refresh_token&&session?.user?.id){
   render();emit();
   $('lic-password').value='';
   void check().then(()=>importWebMstCredential()).catch(()=>{});
   // Preserve seamless Web/Add-on sessions: use an already remembered login
   // only when it belongs to this account; never prompt for a second password.
   void autoUnlockRememberedVault();
  }else{
   session=null;render();emit();
   void chrome.runtime.sendMessage({type:'autotax-sync-web-auth-tabs'}).catch(()=>{});
   setTimeout(()=>{if(!session)void restoreLogin()},650);
  }
  // Keep entitlements aligned when returning to the Add-on after Web buys
  // or renews a package. No sign-in prompts and no full panel remount.
  // A restored session already runs check() in init(). Do not duplicate it on
  // the first focus/visibility event or on frequent tab switches.
  let lastEntitlementCheck=Date.now();
  const refreshOnReturn=()=>{
   if(document.hidden||!session?.access_token||checking||
      document.querySelector('dialog[open]')||
      document.body.classList.contains('autotax-scanning'))return;
   if(Date.now()-lastEntitlementCheck<90000)return;
   lastEntitlementCheck=Date.now();
   void check().catch(error=>console.warn('Chưa cập nhật gói AutoTax:',error.message));
  };
  document.addEventListener('visibilitychange',refreshOnReturn);
  window.addEventListener('focus',refreshOnReturn);
  setInterval(refreshOnReturn,120000);
 }
 chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local'||(!changes[STORE]&&!changes[MANUAL_SIGNOUT]))return;
  const fence=changes[MANUAL_SIGNOUT]?.newValue;
  if(fence?.at){localLogoutAt=Math.max(localLogoutAt,Number(fence.at));if(session){++authActionEpoch;++webCredentialImportEpoch;unlockFlight=null;}}
  const incoming=changes[SYNC]?.newValue;
  if(changes[STORE]?.newValue&&localLogoutAt&&(!incoming?.explicitLogin||Number(incoming.syncedAt)<=localLogoutAt))return;
  if(incoming?.explicitLogin&&Number(incoming.syncedAt)>localLogoutAt)localLogoutAt=0;
  const next=fence?.at?null:changes[STORE]?changes[STORE].newValue||null:session;
  const previousUserId=session?.user?.id||'';
  const same=(session?.access_token||'')===(next?.access_token||'')&&
    (session?.refresh_token||'')===(next?.refresh_token||'')&&
    (session?.user?.id||'')===(next?.user?.id||'');
  if(same)return;
  session=next?.access_token&&next?.refresh_token&&next?.user?.id?next:null;
  if(!session){
   vaultUnlockedUser='';window.AutoTaxSharedMstVault?.lock?.();
   license={allowed:false};profileMsts=[];profileAllowedMsts=[];profileNames={};
   sharedProfileMsts=[];lastAccountCatalogueAt=0;
   emitProfiles();render();emit();message('');
   return;
  }
  // Rotation of a session token must not re-lock an already unlocked
  // credential vault for this same user.
  if(previousUserId&&previousUserId!==session.user.id){
   vaultUnlockedUser='';window.AutoTaxSharedMstVault?.lock?.();
   // Never reuse another AutoTax account's cached MST sharing catalogs.
   lastAccountCatalogueAt=0;profileMsts=[];profileAllowedMsts=[];
   profileNames={};sharedProfileMsts=[];
   emitProfiles();
  }
  license={allowed:false,reason:'Đang đồng bộ quyền sử dụng…'};
  render();emit();message('');
  void check().then(()=>Promise.allSettled([importWebMstCredential(),autoUnlockRememberedVault()]))
   .catch(error=>console.warn('Chưa đồng bộ được phiên Web vào Add-on:',error.message||error));
 });
 document.addEventListener('DOMContentLoaded',()=>{
  $('lic-payment')?.addEventListener('cancel',event=>event.preventDefault());
  $('lic-download-qr')?.addEventListener('click',async()=>{
   const img=$('lic-qr'),src=img?.src||'';
   if(!activeQr||img.hidden||!src)return;
   try{
    const u=new URL(src);
    if(u.protocol!=='https:'||u.hostname!=='img.vietqr.io')throw Error('Nguồn QR không hợp lệ');
    await chrome.downloads.download({url:src,filename:'AutoTax-QR-'+activeQr.code+'.png',saveAs:true});
   }catch(error){message('Không tải được ảnh QR: '+(error?.message||error),true)}
  });
 $('lic-limit-close')?.addEventListener('click',()=>$('lic-mst-limit-dialog').close());
 $('lic-invoice-limit-close')?.addEventListener('click',()=>$('lic-invoice-limit-dialog').close());
 document.addEventListener('autotax-invoice-quota-exhausted',showInvoiceQuotaPopup);
 $('lic-password-age-close')?.addEventListener('click',()=>$('lic-password-age-dialog').close());
 // A focus/visibility event often comes from Chrome's own side-panel window.
 // Never rebuild the whole account panel merely because the user switched tabs.
 // The single background refresh is scheduled by init(), not here.
 $('lic-login-form').addEventListener('submit',event=>{event.preventDefault();if(!authBusy())void auth('login')});
 $('lic-register').addEventListener('click',()=>{if(authBusy())return;clearOtp();registerStatus('');$('lic-register-email').value=$('lic-email').value.includes('@')?$('lic-email').value:'';showAuthScreen('signup')});
 $('lic-forgot-password').addEventListener('click',()=>{if(authBusy())return;clearOtp();$('lic-forgot-email').value=$('lic-email').value.includes('@')?$('lic-email').value:'';$('lic-forgot-status').hidden=true;showAuthScreen('forgot')});
 const backAuth=()=>{if(authBusy())return;clearOtp();showAuthScreen('login')};$('lic-auth-back').addEventListener('click',backAuth);document.querySelectorAll('#lic-auth [data-auth-back]').forEach(b=>b.addEventListener('click',backAuth));
 const gmail=()=>chrome.tabs.create({url:'https://mail.google.com/'});$('lic-otp-gmail').addEventListener('click',gmail);$('lic-login-gmail').addEventListener('click',gmail);
 $('lic-login-resend').addEventListener('click',async()=>{if(authBusy())return;const email=accountFlow.normalizeEmail($('lic-email').value);if(!/^[^@\s]+@gmail\.com$/i.test(email))return message('Nhập địa chỉ Gmail đã đăng ký để gửi lại OTP.',true);const b=$('lic-login-resend');b.disabled=true;try{await request('/auth/v1/resend',{method:'POST',body:JSON.stringify({email,type:'signup'})},null);pendingSignupPassword=$('lic-password').value;openOtp(email,'email')}catch(e){message(accountFlow.message(e),true)}finally{b.disabled=false}});
 $('lic-signup-form').addEventListener('submit',event=>{event.preventDefault();if(!authBusy())void auth('register')});
 $('lic-forgot-form').addEventListener('submit',async event=>{
  event.preventDefault();if(authBusy())return;
  const email=accountFlow.normalizeEmail($('lic-forgot-email').value),status=$('lic-forgot-status'),epoch=authActionEpoch;
  if(!accountFlow.validEmail(email)){status.textContent='Nhập email đã đăng ký.';status.hidden=false;return}
  const button=$('lic-forgot-submit');button.disabled=true;
  try{await sendRecovery(email);if(epoch===authActionEpoch&&!session?.access_token&&authScreen==='forgot')openOtp(email,'recovery')}
  catch(error){status.textContent=accountFlow.message(error);status.hidden=false}
  finally{button.disabled=false}
 });
 $('lic-otp-form').addEventListener('submit',async event=>{
  event.preventDefault();if(authBusy()||authScreen!=='otp'||!otpEmail)return;
  const token=$('lic-otp-code').value;
  if(!/^[0-9]{6}$/.test(token))return otpMessage('Nhập đủ 6 chữ số.');
  if(Date.now()-otpSentAt>=300000)return otpMessage('Mã đã hết hạn. Hãy gửi lại mã.');
  const epoch=authActionEpoch;otpBusy=true;updateOtpButtons();
  try{
   const data=await request('/auth/v1/verify',{method:'POST',body:JSON.stringify({email:otpEmail,token,type:otpType})},null);
   if(!data?.access_token||!data?.user?.id||!data.user.email_confirmed_at||accountFlow.normalizeEmail(data.user.email)!==otpEmail){await revokeOtpSession(data);throw Error('Phiên xác thực không hợp lệ.')}
   if(epoch!==authActionEpoch||authScreen!=='otp'||session?.access_token){await revokeOtpSession(data);return}
   $('lic-otp-code').value='';
   if(otpType==='recovery'){recoverySession=data;$('lic-otp-form').hidden=true;$('lic-otp-reset').hidden=false;otpMessage('Nhập mật khẩu mới.');return}
   const email=otpEmail,password=pendingSignupPassword;session=data;clearOtp();showAuthScreen('login');await finishAccountLogin(email,password);
  }catch(error){otpMessage(/expired|invalid.*token|otp/i.test(String(error.message))?'Mã OTP sai hoặc đã hết hạn.':accountFlow.message(error))}
  finally{otpBusy=false;updateOtpButtons()}
 });
 $('lic-otp-resend').addEventListener('click',async()=>{
  if(authBusy()||!otpEmail||recoverySession||Date.now()-otpSentAt<60000)return;
  otpBusy=true;updateOtpButtons();
  try{if(otpType==='recovery')await sendRecovery(otpEmail);else await request('/auth/v1/resend',{method:'POST',body:JSON.stringify({email:otpEmail,type:'signup'})},null);otpSentAt=Date.now();$('lic-otp-code').value='';otpMessage('Đã gửi lại mã xác thực.')}
  catch(error){otpMessage(accountFlow.message(error))}
  finally{otpBusy=false;updateOtpButtons()}
 });
 $('lic-otp-reset').addEventListener('submit',async event=>{
  event.preventDefault();if(authBusy()||!recoverySession)return;
  const password=$('lic-otp-password').value;
  if(password.length<8||password.length>128||password!==$('lic-otp-confirm').value)return otpMessage('Mật khẩu không hợp lệ hoặc không khớp.');
  otpBusy=true;updateOtpButtons();
  try{await request('/auth/v1/user',{method:'PUT',body:JSON.stringify({password})},recoverySession.access_token);const email=otpEmail;clearOtp();showAuthScreen('login');$('lic-email').value=email;message('Đã đổi mật khẩu. Vui lòng đăng nhập lại.')}
  catch(error){otpMessage(accountFlow.message(error))}
  finally{otpBusy=false;updateOtpButtons()}
 });
 setInterval(()=>{if(authScreen==='otp')updateOtpButtons()},1000);
 $('lic-packages-close').addEventListener('click',()=>$('lic-packages').hidden=true);$('lic-package-list').addEventListener('click',e=>{const b=e.target.closest('[data-package]');if(b)buy(b.dataset.package,b)}); const forcedDialog=$('lic-forced-password-dialog');
 forcedDialog.addEventListener('cancel',e=>e.preventDefault());
 forcedDialog.addEventListener('click',e=>{if(e.target===forcedDialog)e.preventDefault()});
 $('lic-forced-password-form').addEventListener('submit',e=>{e.preventDefault();void completeForcedPassword()});
 $('lic-password-open').addEventListener('click',()=>$('lic-password-box').hidden=!$('lic-password-box').hidden);$('lic-password-save').addEventListener('click',changePassword);$('lic-mode').addEventListener('change',async e=>{try{await rpc('autotax_set_usage_mode_v118',{p_mode:e.target.value});license.mode=e.target.value;await check();message('Đã đổi chế độ.')}catch(err){message(err.message,true);e.target.value=license?.mode||'mst'}});$('lic-coupon-apply').addEventListener('click',()=>{
 const order=activeQr;if(!order)return message('Chưa có QR thanh toán.',true);
 const coupon=$('lic-coupon-code').value.trim().toUpperCase();
 void buy(order.code,$('lic-coupon-apply'),false,{coupon,replaceId:order.orderId,
   purchaseMode:order.purchaseMode});
});$('lic-close-qr').addEventListener('click',()=>closePayment(false));init().catch(e=>message(e.message,true))});
 globalThis.License={getAccountId:()=>session?.user?.id||'',rpcForOwner:async(owner,name,params={})=>{if(session?.user?.id!==owner)throw Error('Tài khoản đã thay đổi.');if(session.expires_at*1000<Date.now()+30000)await refreshToken();if(session?.user?.id!==owner)throw Error('Tài khoản đã thay đổi.');const token=session.access_token;return request('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(params)},token)},ensureMstVault,refreshProfiles:loadMyMst,xmlRpc:(name,params)=>rpc(name,params||{}),status,check,autoNameFromGdt,mstConsentStatus,mstConsentDecide,rememberSignedInMst,requireMstAllowed,markTaxPasswordUpdated,purchaseData365:()=>Promise.reject(Error('DATA365 đã ngừng cung cấp')),closeInlinePayment:()=>closePayment(true),hasData365:()=>false,canUse:()=>!!license?.allowed,refreshQuota,getState:()=>license,getProfiles:()=>[...profileMsts],getAllowedProfiles:()=>[...profileAllowedMsts],getProfileLabels:()=>({...profileNames}),getSharedMsts:()=>[...sharedProfileMsts]};
})();