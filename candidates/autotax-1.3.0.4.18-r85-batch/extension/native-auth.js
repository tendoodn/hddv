/* Native GDT account session for AutoTax DEMO.
 * Never needs an open hoadondientu tab. Tax JWT stays in JS memory; passwords
 * use encrypted on-device storage scoped by AutoTax user ID and MST.
 */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const BASE='https://lggtdlxztweyyzdcjkbg.supabase.co';
const PUBLISHABLE='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
const GATEWAY=BASE+'/functions/v1/autotax-demo-gateway';
const SESSION='autotax_license_session_v1';
const MST=v=>String(v||'').replace(/\D/g,'');
const state={mst:'',token:'',company:'',key:'',captchaValue:'',captchaIssued:0,captchaSession:'',working:false};
// Keep ONLY a valid government token in Chrome's volatile extension-session
// storage, scoped by AutoTax account and MST. Never send it to the host page,
// persistent local storage, the Web, or Supabase.
const TAX_TRANSIT_KEY='autotax_tax_token_transit_r4';
let taxTransitQueue=Promise.resolve();
function taxTransit(write){
 const next=taxTransitQueue.catch(()=>{}).then(write);
 taxTransitQueue=next;return next;
}
function taxTokenExpiry(token){
 try{return Number(JSON.parse(atob(String(token).split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).exp||0)*1000}
 catch{return 0}
}
function holdTaxSession(){
 const uid=currentAccountId,mst=state.mst,token=state.token,company=state.company;
 if(!uid||!mst||!token||jwtSub(token)!==mst)return Promise.resolve(false);
 return taxTransit(async()=>{
  const session=(await chrome.storage.local.get(SESSION))[SESSION];
  const expires=taxTokenExpiry(token);
  if(session?.user?.id!==uid||expires<=Date.now()+30000)return false;
  await chrome.storage.session.set({[TAX_TRANSIT_KEY]:{
   uid,mst,token,company:String(company||'').slice(0,160),expires
  }});return true;
 });
}
function releaseTaxSession(uid,mst){
 if(!uid||!mst)return Promise.resolve(false);
 return taxTransit(async()=>{
  const value=(await chrome.storage.session.get(TAX_TRANSIT_KEY))[TAX_TRANSIT_KEY];
  if(value?.uid===uid&&value?.mst===mst)await chrome.storage.session.remove(TAX_TRANSIT_KEY);
  return true;
 });
}
async function restoreTaxSession(uid,mst,seq){
 try{
  await taxTransitQueue.catch(()=>{});
  const [stored,owner]=(await Promise.all([
   chrome.storage.session.get(TAX_TRANSIT_KEY),chrome.storage.local.get(SESSION)
  ]));
  const entry=stored[TAX_TRANSIT_KEY];
  if(owner[SESSION]?.user?.id!==uid||entry?.uid!==uid||entry?.mst!==mst||
     Number(entry.expires)<=Date.now()+30000||jwtSub(entry.token)!==mst||
     currentAccountId!==uid||currentMst!==mst||profileSeq!==seq)return false;
  state.mst=mst;state.token=entry.token;state.company=String(entry.company||'');
  update();sessionChanged();return true;
 }catch{return false}
}
const sessionChanged=()=>{
 document.dispatchEvent(new CustomEvent('autotax-demo-gdt-state',{
  detail:{ready:ready(),mst:state.mst,company:state.company}
 }));
 if(ready())void holdTaxSession().catch(()=>{});
};
const profileKey=(user,mst)=>'gdt:'+user+':'+MST(mst);
const pendingKey=user=>'autotax_mst_pwd_pending_v12412:'+user;
async function markPasswordPending(user,mst){
 if(!user||!validMst(mst))return;
 const key=pendingKey(user);
 try{
  const existing=(await chrome.storage.local.get(key))[key];
  const queued=Array.isArray(existing)?existing.filter(validMst):[];
  if(!queued.includes(mst))queued.push(mst);
  await chrome.storage.local.set({[key]:queued.slice(-100)});
 }catch(error){console.warn('Không đánh dấu được MST chờ đồng bộ:',error.message)}
 document.dispatchEvent(new CustomEvent('autotax-mst-password-pending',{detail:{userId:user,mst}}));
}
let currentAccountId='',currentMst='',captchaUrl='',profileSeq=0,authEpoch=0,captchaRequestSeq=0,captchaRecognitionScore=null;
const emitSelectedMst=(userAction=false)=>document.dispatchEvent(new CustomEvent('autotax-gdt-selected-mst',{
 detail:{mst:currentMst||'',userId:currentAccountId,userAction}
}));
const LAST_MST_PREFIX='autotax_gdt_recent_mst_v1:';
const CLEAR_MST_PREFIX='autotax_gdt_manual_clear_v12304:';
const MST_SYNC='autotax_selected_mst_sync_v124g';
const BLOCKED_PREFIX='autotax_gdt_autologin_blocked_v1:';
let recentLoadedFor='',recentMst='',autoLoginBusy=false,lastSharedFingerprint='',manualClearAt=0;
let selectionStorageFlight=Promise.resolve();
function persistSelection(write){
 // Storage writes for clear/change must be ordered, never race after quick typing.
 const task=selectionStorageFlight.catch(()=>{}).then(write);
 selectionStorageFlight=task;return task;
}
let lastProfilesFingerprint='',profilesGeneration=0;
const autoAttempted=new Set();
const lastMstKey=user=>LAST_MST_PREFIX+user;
const clearMstKey=user=>CLEAR_MST_PREFIX+user;
const blockedKey=(user,mst)=>BLOCKED_PREFIX+user+':'+mst;
async function rememberedMstFor(user){
 if(!user)return '';
 if(recentLoadedFor!==user){
  recentLoadedFor=user;recentMst='';
  const stored=await chrome.storage.local.get(lastMstKey(user));
  if(recentLoadedFor===user)recentMst=MST(stored[lastMstKey(user)]);
 }
 return recentMst;
}
async function maybeAutoLogin(){
 const account=currentAccountId,mst=currentMst,epoch=authEpoch,marker=account+':'+mst;
 if(!account||mst!==recentMst||!validMst(mst)||ready()||state.working||autoLoginBusy||
    $('taxCredentialDialog')?.open||!$('demoGdtPassword').value||
    !['mst','invoice'].includes(window.License?.getState?.()?.mode)||
    // Saved MSTs may be awaiting whitelist consent; the login flow asks separately.
    autoAttempted.has(marker))return;
 autoLoginBusy=true;
 try{
  const blocked=(await chrome.storage.local.get(blockedKey(account,mst)))[blockedKey(account,mst)];
  if(blocked||!sameProfile(account,mst,epoch)||ready())return;
  autoAttempted.add(marker);
  notice('Đang tự đăng nhập MST gần nhất '+mst+'…');
  await login({automatic:true});
 }catch(error){
  if(currentAccountId===account&&currentMst===mst)
   {notice('Chưa tự đăng nhập được MST '+mst+': '+error.message,true);if(!(window.License?.getSharedMsts?.()||[]).includes(mst)){ $('demoGdtMstNew').readOnly=true;openCredentials(); }}
 }finally{autoLoginBusy=false}
}
const sameProfile=(account,mst,epoch)=>currentAccountId===account&&currentMst===mst&&authEpoch===epoch;
function jwtSub(value){
 try{
  const p=JSON.parse(atob(value.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
  if(!p.sub||p.exp&&p.exp*1000<Date.now())return '';
  return MST(p.sub);
 }catch{return ''}
}
function ready(){return !!state.token&&!!state.mst&&jwtSub(state.token)===state.mst}
function notice(text,bad=false){
 const e=$('demoGdtStatus');e.textContent=text;e.classList.toggle('demo-error',bad);
 e.classList.toggle('demo-ok',!bad&&ready());
 const status=$('atAddonMstNotice');if(status){status.textContent=bad?text:'';status.hidden=!bad;}
}
function showCaptchaConfidence(text=''){
 const el=$('demoGdtCaptchaConfidence');if(!el)return;
 el.textContent=text;el.hidden=!text;
}
const validMst=m=>/^(?:\d{10}|\d{12}|\d{13})$/.test(MST(m));
const selectedMst=()=>MST($('demoGdtMstNew')?.value||$('demoGdtMst').value);
function update(){
 const ok=ready(),ms=selectedMst();
 $('demoGdtLogout').hidden=!ok;
 $('demoGdtLogin').disabled=!validMst(ms)||state.working;
 $('demoGdtCaptchaReload').disabled=!validMst(ms)||state.working;
 $('demoGdtPassword').disabled=!validMst(ms)||state.working;
 renderMstPicker();
}
function disconnect(){
 const oldUid=currentAccountId,oldMst=state.mst;
 if(oldUid&&oldMst)void releaseTaxSession(oldUid,oldMst).catch(()=>{});
 ++authEpoch;
 ++captchaRequestSeq;
 state.token='';state.mst='';state.company='';state.key='';state.captchaValue='';
 state.captchaIssued=0;state.captchaSession='';captchaRecognitionScore=null;
 showCaptchaConfidence();
 if(captchaUrl){URL.revokeObjectURL(captchaUrl);captchaUrl=''}
 $('demoGdtCaptchaBox').hidden=true;
 update();sessionChanged();
}
async function userSession(){
 let stored=(await chrome.storage.local.get(SESSION))[SESSION];
 if(stored?.expires_at&&stored.expires_at*1000<Date.now()+40000){
  await window.License?.check?.();
  stored=(await chrome.storage.local.get(SESSION))[SESSION];
 }
 if(!stored?.user?.id||!stored?.access_token)throw Error('Đăng nhập tài khoản AutoTax trước.');
 return stored;
}
async function request(op,params={},signal){
 const s=await userSession();
 const r=await fetch(GATEWAY+'?forceFunctionRegion=ap-southeast-1',{
  method:'POST',signal,cache:'no-store',
  headers:{'Content-Type':'application/json',apikey:PUBLISHABLE,Authorization:'Bearer '+s.access_token},
  body:JSON.stringify({op,...params})
 });
 return r;
}
async function messageOf(response){
 const data=await response.json().catch(()=>({}));
 const code=String(data.error||data.message||response.status);
 const errors={
  origin_not_allowed:'ID tiện ích không trùng phiên kết nối máy chủ.',
  invalid_login_details:'Kiểm tra MST, mật khẩu hoặc CAPTCHA và thử lại.',
  gdt_captcha_unavailable:'Máy chủ chưa lấy được CAPTCHA từ cổng Thuế.',
  gdt_captcha_timeout:'Đã hết thời gian nhận CAPTCHA từ cổng Thuế.',
  gdt_timeout:'Cổng Thuế phản hồi quá chậm.',
  gdt_mst_mismatch:'MST cổng Thuế không trùng hồ sơ đã chọn.',
  autotax_session_expired:'Phiên AutoTax hết hạn. Đăng nhập lại tài khoản.',
  mst_profile_not_configured:'MST chưa được cấu hình cho tài khoản AutoTax.',
  mst_package_expired:'Gói MST đã hết hạn.',
  mst_capacity_reduced:'MST vượt quá hồ sơ đang được cấp phép.'
 };
 return errors[code]||code;
}
function captchaSvg(raw){
 let svg=String(raw||'').trim();
 if(svg.startsWith('data:image/svg+xml;base64,'))svg=atob(svg.split(',').slice(1).join(','));
 else if(svg.startsWith('data:image/svg+xml,'))svg=decodeURIComponent(svg.split(',').slice(1).join(','));
 else if(svg.startsWith('<?xml'))svg=svg.slice(svg.indexOf('<svg'));
 if(!/^<svg(?:\s|>)/i.test(svg))throw Error('Ảnh CAPTCHA không đúng định dạng SVG.');
 const d=new DOMParser().parseFromString(svg,'image/svg+xml');
 if(d.querySelector('parsererror')||d.documentElement.localName!=='svg')throw Error('Không phân tích được CAPTCHA.');
 return d.documentElement.outerHTML;
}
async function captcha(options={}){
 const forceManual=!!options?.forceManual,silentAttempt=Number(options?.silentAttempt)||0;
 if(!currentMst)throw Error('Chọn MST trước khi tải CAPTCHA.');
 const account=currentAccountId,mst=currentMst,epoch=authEpoch,requestSeq=++captchaRequestSeq,box=$('demoGdtCaptchaBox');box.hidden=true;
 state.key='';state.captchaValue='';state.captchaIssued=0;state.captchaSession='';
 captchaRecognitionScore=null;showCaptchaConfidence();
 const r=await request('captcha');if(!r.ok)throw Error(await messageOf(r));
 const data=await r.json();if(requestSeq!==captchaRequestSeq||!sameProfile(account,mst,epoch))return;if(!data?.key||!data?.content)throw Error('Cổng Thuế không trả mã xác nhận.');
 const svg=captchaSvg(data.content);let solution=null;
 try{const solver=await window.HDDT?.ensureCaptchaSolver?.();solution=solver?.solve?.(svg)||window.SvgCaptcha?.solve?.(svg)||null}catch(error){console.warn('Không nạp được bộ giải CAPTCHA tự động:',error.message||error)}
 if(requestSeq!==captchaRequestSeq||!sameProfile(account,mst,epoch))return;
 const autoOk=!forceManual&&solution?.text&&Number(solution.confidence)>=80&&/^[a-zA-Z0-9]{4,8}$/.test(solution.text);
 // One CAPTCHA request per attempt: do not invalidate a usable key with a second
 // hidden network round-trip when recognition confidence is low.

 captchaRecognitionScore=solution&&Number.isFinite(Number(solution.confidence))?
  Math.max(0,Math.min(100,Math.round(Number(solution.confidence)))):null;
 showCaptchaConfidence('CAPTCHA · '+(captchaRecognitionScore===null?'chưa tính được độ tin cậy':'độ tin cậy nhận dạng '+captchaRecognitionScore+'% (ước tính)')+
  (autoOk?' · đang chờ xác thực cổng Thuế.':' · cần nhập thủ công.'));
 state.key=String(data.key);state.captchaIssued=Date.now();state.captchaSession=String(data.session||'').slice(0,3500);$('demoGdtCaptchaInput').value='';
 if(autoOk){state.captchaValue=solution.text;box.hidden=true;return}
 if(captchaUrl)URL.revokeObjectURL(captchaUrl);captchaUrl=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
 const img=$('demoGdtCaptchaImage');img.src=captchaUrl;try{await img.decode()}catch{if(sameProfile(account,mst,epoch))throw Error('Không hiển thị được ảnh CAPTCHA.');return}
 if(requestSeq!==captchaRequestSeq||!sameProfile(account,mst,epoch))return;if(!img.naturalWidth)throw Error('CAPTCHA chưa hiển thị được.');
 box.hidden=false;notice('AutoTax đã thử tự nhận dạng nhưng chưa thành công. Nhập mã trên ảnh rồi bấm Đăng nhập.');
}

async function selectMst({userAction=false,skipAutoLogin=false}={}){
 if(userAction&&validMst(selectedMst())&&currentAccountId){
  manualClearAt=0;
  const owner=currentAccountId,choice=selectedMst();
  // Save only the Add-on's own MST immediately, even before GDT login;
  // do not publish the choice to the Web's current-MST sync key.
  recentLoadedFor=owner;recentMst=choice;
  void persistSelection(async()=>{
   await chrome.storage.local.remove(clearMstKey(owner));
   await chrome.storage.local.set({[lastMstKey(owner)]:choice});
  }).catch(error=>console.warn('Không cập nhật được lựa chọn MST:',error.message));
 }
 const seq=++profileSeq,mst=selectedMst(),accountAtStart=currentAccountId;
 if(currentMst!==mst){disconnect();currentMst=mst;}
 else currentMst=mst;
 emitSelectedMst(userAction);
 $('demoGdtPassword').value='';
 if(!validMst(mst)||!currentAccountId){update();return}
 // Restore a still-valid session after a floating/pin document transition.
 // Login remains mandatory, and a different account/MST can never inherit it.
 if(await restoreTaxSession(accountAtStart,mst,seq))return;
 // Use the cached membership catalog. The server still checks every shared
 // password read against live MST sharing permissions.
 let isShared=false;
 try{
  const shared=window.License?.getSharedMsts?.()||[];
  isShared=shared.some(value=>MST(value)===mst);
  if(isShared){
   const sharedPass=await window.AutoTaxMstShare?.getPassword?.(mst);
   if(seq!==profileSeq||mst!==currentMst)return;
   if(sharedPass){
    $('demoGdtPassword').value=sharedPass;
    notice('Đã điền mật khẩu HĐĐT do trưởng nhóm cấp cho MST '+mst+'.');
   }else notice('MST chia sẻ chưa được đồng bộ mật khẩu. Vui lòng liên hệ trưởng nhóm.');
   update();if(!skipAutoLogin)void maybeAutoLogin();return;
  }
 }catch(e){notice('Không đọc được mật khẩu MST chia sẻ: '+e.message,true);update();return;}
 // Local and cross-device encrypted vault reads are independent. Read both
 // concurrently, then prefer the latest synced credential without ever
 // overwriting another MST's input after a fast selection change.
 const [localResult,cloudResult,webResult]=await Promise.allSettled([
  Promise.resolve().then(()=>window.DemoSecureStorage?.getItem(profileKey(accountAtStart,mst))),
  Promise.resolve().then(async()=>{await window.License?.ensureMstVault?.();return window.AutoTaxSharedMstVault?.get(mst)}),
  chrome.runtime.sendMessage({type:'autotax-import-web-mst-password',userId:accountAtStart,mst})
 ]);
 if(seq!==profileSeq||mst!==currentMst||accountAtStart!==currentAccountId)return;
 // A user-entered password always wins over asynchronous Web/cloud reads.
 if($('demoGdtPassword').value){update();return;}
 const saved=localResult.status==='fulfilled'?localResult.value:null;
 const cloud=cloudResult.status==='fulfilled'?cloudResult.value:null;
 const web=webResult.status==='fulfilled'&&webResult.value?.ok?String(webResult.value.password||''):null;
 // Cloud is authoritative; device/Web values are recovery-only fallbacks.
 if(cloud){
  $('demoGdtPassword').value=cloud;
  notice('Đã điền mật khẩu MST từ kho đồng bộ Web/App/Add-on.');
 }else if(saved||web){
  const recovered=saved||web;
  $('demoGdtPassword').value=recovered;
  if(!saved)await window.DemoSecureStorage?.setItem(profileKey(accountAtStart,mst),recovered).catch(()=>{});
  if(seq!==profileSeq||mst!==currentMst||accountAtStart!==currentAccountId)return;
  void markPasswordPending(accountAtStart,mst);
  notice('Đã khôi phục mật khẩu MST lưu cục bộ; kho chung được ưu tiên khi có dữ liệu.');
  // Local/Web recovery is sufficient to use the MST. Do not interrupt with a second login.
 }else if(cloudResult.status==='rejected'){
  const error=cloudResult.reason;
  if(error?.code==='MST_VAULT_LOCKED'){
   notice('Chưa có khóa đồng bộ trên thiết bị này. Có thể dùng mật khẩu Thuế đã lưu trên máy hoặc đăng nhập AutoTax bằng mật khẩu ở màn hình đăng nhập thông thường để khôi phục Cloud.',true);
  }else notice('Chưa đọc được kho MST: '+(error?.message||'Lỗi kết nối'),true);
 }else if(localResult.status==='rejected'){
  notice('Không đọc được mật khẩu trên máy: '+localResult.reason?.message,true);
 }
 update();if(!skipAutoLogin)void maybeAutoLogin();
}
async function importWebCredential(mst,password){
 const m=MST(mst),account=currentAccountId||String((await chrome.storage.local.get(SESSION))[SESSION]?.user?.id||'');
 if(!account||!validMst(m))return {imported:false};
 // The bridge's timestamped selection wins over a stale Web last-used key.
 // Reuse a Web credential for its own MST without replacing a newer choice.
 await selectionStorageFlight.catch(()=>{});
 const values=await chrome.storage.local.get([MST_SYNC,clearMstKey(account)]);
 const sync=values[MST_SYNC],clearedAt=Number(values[clearMstKey(account)]||0);
 const freshSync=sync?.userId===account&&validMst(sync.mst)&&
  Number(sync.syncedAt||0)>clearedAt;
 const own=(await chrome.storage.local.get(lastMstKey(account)))[lastMstKey(account)];
 // Never switch away from an Add-on MST that is already selected / connected.
 // Web's active MST is just a first-use suggestion, not a remote control.
 const target=clearedAt?'':(
  validMst(currentAccountId===account?currentMst:'')?currentMst:
  validMst(own)?MST(own):freshSync?MST(sync.mst):m);
 if(target){
  await chrome.storage.local.set({[lastMstKey(account)]:target});
  recentLoadedFor=account;recentMst=target;autoAttempted.delete(account+':'+target);
 }
 if(password){
  await globalThis.DemoSecureStorage?.setItem(profileKey(account,m),String(password).slice(0,256));
  await markPasswordPending(account,m);
 }
 if(!target)return {imported:!!password,mst:'',password:false,manualSelectionCleared:true};
 lastProfilesFingerprint='';
 await profiles();
 if(currentAccountId===account&&target!==currentMst)
  await selectSyncedMst(target,account);
 else if(currentAccountId===account&&target===currentMst&&!ready()&&
         !$('demoGdtPassword').value)
  await selectMst();
 return {imported:true,mst:target,password:!!password&&target===m};
}
async function clearMstSelection({keepQuery=false}={}){
 const account=currentAccountId;
 if(!account)return;
 // Do not delete saved profiles, server entitlements, or encrypted passwords.
 // Clear just this Add-on's active tax login and last-selection preference.
 const input=$('demoGdtMstNew'),query=keepQuery?input.value:'';
 if(!currentMst&&manualClearAt>0){
  input.value=query;$('demoGdtMst').value='';update();return;
 }
 ++profileSeq;
 disconnect();
 currentMst='';recentLoadedFor=account;recentMst='';
 input.value=query;
 $('demoGdtMst').value='';
 $('demoGdtPassword').value='';
 const at=Math.max(Date.now(),manualClearAt+1);
 manualClearAt=at;
 update();emitSelectedMst(true);
 await persistSelection(()=>chrome.storage.local.set({[lastMstKey(account)]:'',[clearMstKey(account)]:at}));
}
async function selectSyncedMst(value,userId=''){
 const mst=MST(value);
 if(!validMst(mst)||!currentAccountId||currentAccountId!==userId)return false;
 if(currentMst===mst)return true;
 manualClearAt=0;
 await persistSelection(()=>chrome.storage.local.remove(clearMstKey(userId)));
 const choice=$('demoGdtMst'),typed=$('demoGdtMstNew');
 typed.value=mst;typed.hidden=false;
 choice.value=[...choice.options].some(option=>option.value===mst)?mst:'';
 await chrome.storage.local.set({[lastMstKey(currentAccountId)]:mst});
 recentLoadedFor=currentAccountId;recentMst=mst;
 // Restore a previously authorized credential and try GDT login once.
 // maybeAutoLogin still guards missing passwords, quotas, and manual disconnects.
 await selectMst();
 return true;
}
function syncNewMstOptionText(){
 const first=$('demoGdtMst')?.options?.[0];
 if(first)first.textContent='Nhập MST hoặc tìm theo tên hồ sơ';
}
async function profiles(){
 const session=(await chrome.storage.local.get(SESSION))[SESSION];
 const account=session?.user?.id||'';
 const mode=window.License?.getState?.()?.mode||'mst',changed=account!==currentAccountId;
 const items=window.License?.getProfiles?.()||[];
 const sharedFingerprint=(window.License?.getSharedMsts?.()||[]).slice().sort().join('|');
 const labels=window.License?.getProfileLabels?.()||{};
 const fingerprint=JSON.stringify([account,mode,items,sharedFingerprint,labels]);
 // Quota polling and token refresh emit license-change without changing MSTs.
 // Keep the current picker, typed input and pending credential read untouched.
 if(fingerprint===lastProfilesFingerprint)return;
 lastProfilesFingerprint=fingerprint;
 const generation=++profilesGeneration;
 const sharedChanged=sharedFingerprint!==lastSharedFingerprint;
 lastSharedFingerprint=sharedFingerprint;
 // Show ALL account-linked MSTs in both modes; separate package authorization decides access.
 const select=$('demoGdtMst'),typed=$('demoGdtMstNew'),selected=MST(typed?.value||select.value);
 if(typed){
  typed.disabled=!account;
  typed.hidden=false;
  typed.placeholder='Nhập MST hoặc tìm theo tên hồ sơ';
 }
 if(changed){
  disconnect();currentAccountId=account;currentMst='';autoAttempted.clear();
  // Reset display on AutoTax account changes; fresh Side Panel openings expose login below.
  closeCredentials();if($('atAddonMstList').open)$('atAddonMstList').close();
  if(typed)typed.value='';
 }
 select.replaceChildren();
 const zero=document.createElement('option');zero.value='';zero.textContent=account?'Nhập MST trực tiếp':'Đăng nhập tài khoản AutoTax trước';
 select.append(zero);
 for(const value of items){const mst=MST(value);if(!mst)continue;
  const o=document.createElement('option');o.value=mst;
  const label=String(labels[mst]||'').trim();
  o.textContent=label?mst+' – '+label:mst;
  select.append(o)}
 select.disabled=!account;
 const remembered=await rememberedMstFor(account);
 await selectionStorageFlight.catch(()=>{});
 const storedSync=await chrome.storage.local.get([MST_SYNC,clearMstKey(account)]);
 const sync=storedSync[MST_SYNC];
 const clearedAt=Number(storedSync[clearMstKey(account)]||0);
 manualClearAt=clearedAt;
 // Explicitly clearing the editable field wins over older cached Web selections.
 const synchronizedMst=sync?.userId===account&&validMst(sync.mst)&&
  Number(sync.syncedAt||0)>clearedAt?MST(sync.mst):'';
 if(generation!==profilesGeneration||currentAccountId!==account)return;
 const available=items.map(MST);
 // User-selected Add-on MST always wins; Web sync only suggests a first MST
 // when this account has never selected its own MST in the Add-on.
 const preferred=changed?'':(available.includes(currentMst)?currentMst:available.includes(selected)?selected:'');
 const requested=clearedAt?'':(validMst(remembered)?remembered:synchronizedMst);
 // Restore the last MST even when not yet present in the paid whitelist;
 // a separate explicit consent gate still controls quota consumption.
 const restored=!preferred&&available.includes(requested)?requested:'';
 select.value=available.includes(preferred)?preferred:available.includes(restored)?restored:'';
 if(typed){
  typed.hidden=false;
  if(!state.working&&!$('taxCredentialDialog').open)typed.value=preferred||restored||'';
  typed.placeholder='Nhập MST hoặc tìm theo tên hồ sơ';
 }
 syncNewMstOptionText();
 if(!$('taxCredentialDialog').open&&(selectedMst()!==currentMst||changed||sharedChanged))await selectMst();
 else void maybeAutoLogin();
 update();
}
function askMstGrantConsent(){
 const dialog=$('lic-mst-consent-dialog');
 return new Promise(resolve=>{
  const yes=$('lic-mst-consent-yes'),no=$('lic-mst-consent-no');
  let finished=false;
  function finish(decision){
   if(finished)return;finished=true;
   yes.removeEventListener('click',allow);no.removeEventListener('click',deny);
   dialog.removeEventListener('close',closed);
   if(dialog.open)dialog.close();resolve(decision);
  }
  const allow=()=>finish(true),deny=()=>finish(false),closed=()=>finish(false);
  yes.addEventListener('click',allow,{once:true});no.addEventListener('click',deny,{once:true});
  dialog.addEventListener('close',closed,{once:true});dialog.showModal();
 });
}
async function login({automatic=false}={}){
 if(state.working)return;
 const mst=currentMst,account=currentAccountId,epoch=authEpoch,password=$('demoGdtPassword').value;
 const mode=window.License?.getState?.()?.mode||'mst';
 let grantRequested=false;
 if(!validMst(mst))throw Error('MST cổng Thuế phải có 10, 12 hoặc 13 chữ số.');
 // Login is permitted for any valid tax ID. The MST-package whitelist
 // restricts invoice searches, not signing into the government portal.
 let needsGrant=mode==='mst'&&
  !(window.License?.getAllowedProfiles?.()||[]).map(MST).includes(mst);
 let signInWarning='';
 if(!password)throw Error('Nhập mật khẩu cổng Thuế cho MST '+mst+'.');
 state.working=true;update();
 try{
  if(!state.key||Date.now()-state.captchaIssued>120000){
   await captcha();
   if(!sameProfile(account,mst,epoch))return;
   if(!state.captchaValue)throw Error('Nhập CAPTCHA trên ảnh, sau đó bấm Đăng nhập.');
  }
  if(!sameProfile(account,mst,epoch))return;
  let cvalue=$('demoGdtCaptchaInput').value.trim()||state.captchaValue;
  if(!cvalue)throw Error('Nhập CAPTCHA đang hiển thị.');
  const usingAutomatic=!$('demoGdtCaptchaInput').value.trim()&&!!state.captchaValue;
  const key=state.key;state.key='';state.captchaValue='';
  notice('Đang xác thực cổng Thuế…');
  const r=await request('authenticate',{username:mst,password,ckey:key,cvalue});
  if(!sameProfile(account,mst,epoch))return;
  if(!r.ok){
   const raw=await r.clone().json().catch(()=>({}));
   const reason=await messageOf(r);
   // The gateway's "invalid_login_details" also means missing/invalid CAPTCHA
   // fields. Block future auto-logins only for an explicit wrong-password signal.
   const detail=JSON.stringify(raw).slice(0,1200);
   const invalidCredentials=/(?:wrong|incorrect|invalid)[_\s-]*(?:password|credentials)|(?:password)[_\s-]*(?:wrong|incorrect|invalid)|(?:mật khẩu)[^\n.]{0,40}(?:không đúng|sai)|(?:sai|không đúng)[^\n.]{0,40}(?:mật khẩu)/i
    .test(detail)&&!/captcha|mã xác nhận|mã kiểm tra/i.test(detail);
   if(invalidCredentials){
    await chrome.storage.local.set({[blockedKey(account,mst)]:true}).catch(()=>{});
    if(automatic)$('demoGdtPassword').value='';
   }else await captcha({forceManual:true}).catch(()=>{});
   throw Error('Cổng Thuế chưa xác thực: '+reason);
  }
  const data=await r.json().catch(()=>({}));
  const token=[data.token,data.access_token,data.accessToken,data.jwt,
   data?.data?.token,data?.data?.accessToken,data?.data?.access_token,
   data?.result?.token].find(v=>typeof v==='string'&&v.split('.').length===3);
  if(!sameProfile(account,mst,epoch))return;
  if(!token||jwtSub(token)!==mst)throw Error('MST trên phiên Thuế không đúng MST đã chọn.');
  state.token=token;state.mst=mst;
  showCaptchaConfidence(usingAutomatic&&captchaRecognitionScore!==null?
   'CAPTCHA đã được cổng Thuế chấp nhận · độ tin cậy nhận dạng '+captchaRecognitionScore+'% (ước tính).':
   'CAPTCHA nhập thủ công đã được cổng Thuế chấp nhận.');
  recentLoadedFor=account;recentMst=mst;
  update();sessionChanged(); // GDT is connected; don't wait for device writes.
  void Promise.allSettled([
   chrome.storage.local.set({[lastMstKey(account)]:mst}),
   chrome.storage.local.remove(blockedKey(account,mst))
  ]);
  // Company lookup and consent status are independent network requests.
  const [infoResult,consentResult]=await Promise.allSettled([
   window.HDDT.getSessionInfo(),
   window.License.mstConsentStatus(mst)
  ]);
  if(!sameProfile(account,mst,epoch))return;
  state.company=infoResult.status==='fulfilled'?infoResult.value?.company||'':'';
  // Prompt only after successful GDT authentication, before spending a MST slot.
  // The decision is stored on Supabase and shared with the Web client.
  let grantResult=null;
  try{
   if(consentResult.status==='rejected')throw consentResult.reason;
   const status=consentResult.value;
   if(status?.should_ask){
    grantRequested=await askMstGrantConsent();
    if(!sameProfile(account,mst,epoch))return;
    grantResult=await window.License.mstConsentDecide(mst,grantRequested);
   }
  }catch(error){console.warn('Không lấy được quyết định cấp MST:',error.message)}
  if(!sameProfile(account,mst,epoch))return;
  try{
   const registration=await window.License?.rememberSignedInMst?.(mst,{grant:false});
   needsGrant=mode==='mst'&&!(registration?.allowed||grantResult?.allowed);
   signInWarning=grantResult?.warning||registration?.warning||'';
  }catch(error){
   console.warn('AutoTax: chưa đồng bộ hồ sơ MST:',error.message);
   needsGrant=mode==='mst';
   signInWarning='registration_failed';
  }
  const isSharedMst=(window.License?.getSharedMsts?.()||[]).map(MST).includes(mst);
  if(!isSharedMst){
   const oldPass=await window.DemoSecureStorage.getItem(profileKey(account,mst)).catch(()=>null);
   await window.DemoSecureStorage.setItem(profileKey(account,mst),password);
   // Save only the MST id in Chrome's retry queue. Its password stays
   // AES-encrypted in device IndexedDB until the vault is unlocked.
   // A successful Tax login validates the credential; only this path may replace cloud data.
   try{
    if(currentAccountId!==account||!await window.AutoTaxSharedMstVault?.unlocked())throw Error('Kho MST chưa mở khóa.');
    await window.AutoTaxSharedMstVault.save(mst,password,account);
   }catch(error){
    // Recovery retries are insert-only. An existing newer cloud password is preserved.
    await markPasswordPending(account,mst);
    notice('Mật khẩu đã lưu trên máy, chưa cập nhật được kho chung. Mở khóa AutoTax và xác thực lại MST nếu cần.');
   }
   void window.AutoTaxMstShare?.syncOwnedPassword?.(mst,password)?.catch(error=>
    console.warn('Chưa đồng bộ mật khẩu MST cho MST chia sẻ:',error.message));
   if(oldPass!==password&&(window.License?.getProfiles?.()||[]).map(MST).includes(mst))
    void window.License?.markTaxPasswordUpdated?.(mst);
  }else notice('Đã đăng nhập MST chia sẻ. Mật khẩu không được lưu vào kho cá nhân.');
  if(state.company)void window.License?.autoNameFromGdt?.({mst,company:state.company});
  if(!sameProfile(account,mst,epoch))return;
  $('demoGdtPassword').value='';$('demoGdtCaptchaBox').hidden=true;
  if(needsGrant){
   const conflict=signInWarning==='trial_mst_already_used';
   notice(conflict?'MST này đã liên kết dùng thử với hồ sơ khác. Chỉ được dùng 100 hóa đơn; liên hệ quản trị hoặc mua gói MST.':
    'Đã lưu MST '+mst+' nhưng chưa được cấp quyền. Mở Quản lý tài khoản để Cấp lại quyền hoặc mua thêm MST.');
   if(!conflict&&window.AutoTaxMstGrantDialog?.(mst)){
    // Granting access remains a separate, explicit action in the account page.
   }else{
    const dialog=$('lic-mst-limit-dialog');
    if(dialog&&!dialog.open)dialog.showModal();
   }
  }else{
   notice('Đã đăng nhập MST '+mst+' thành công'+
    (mode==='invoice'?'. Gói số tờ không cần cấp quyền MST.':
      grantRequested?' và đã được cấp quyền tra cứu.':
      '. MST đã lưu, bạn đã chọn Không nên chưa cấp phép gói MST.'));
  }
  // Auto-collapse both account MST list and the new GDT credential form.
  // Fully hide the GDT credentials after success; the toolbar button can reopen them.
  closeCredentials();
  update();sessionChanged();
 }finally{state.working=false;update()}
}
let mstUiBusy=false;
function closeCredentials(){const d=$('taxCredentialDialog');if(d?.open)d.close();}
function openCredentials(){const d=$('taxCredentialDialog');if(!d.open)d.showModal();}
function renderMstPicker(){
 const id=currentMst||'',names=window.License?.getProfileLabels?.()||{},e=$('atAddonMstText');
 const title=id?(names[id]?names[id]+' · '+id:id):'Chọn hồ sơ MST';
 if(e.textContent!==title)e.textContent=title;e.parentElement.title=title;
 const lock=state.working||mstUiBusy;
 $('atAddonMstSelect').disabled=!currentAccountId||lock;$('atAddonMstManage').disabled=!currentAccountId||lock;
 const cannotEdit=!currentAccountId||!validMst(id)||lock||!(window.License?.getProfiles?.()||[]).includes(id)||(window.License?.getSharedMsts?.()||[]).includes(id);
 $('atAddonMstEdit').disabled=cannotEdit;$('atAddonMstDelete').disabled=cannotEdit;
 globalThis.AutoTaxMstMarquee.attach($('atAddonMstClip'));
 if($('atAddonMstList').open)renderMstList();
}
async function chooseProfile(mst,edit=false){
 if(state.working||mstUiBusy||!currentAccountId)return;
 const owner=currentAccountId;mstUiBusy=true;renderMstPicker();
 try{
  if($('atAddonMstList').open)$('atAddonMstList').close();
  $('demoGdtMstNew').value=mst;$('demoGdtMst').value=mst;
  if(edit||mst!==currentMst||!ready()){
   autoAttempted.delete(owner+':'+mst);
   await selectMst({userAction:true,skipAutoLogin:true});
   if(currentAccountId!==owner||currentMst!==mst)return;
   if(edit||(!ready()&&!$('demoGdtPassword').value)){ if((window.License?.getSharedMsts?.()||[]).includes(mst)){notice('MST chia sẻ chưa kết nối được. Vui lòng liên hệ người chia sẻ.',true);return;} $('demoGdtMstNew').readOnly=edit;openCredentials();}
   else if(!ready())await maybeAutoLogin();
  }
 }finally{mstUiBusy=false;update();}
}
let mstListSignature="";
function renderMstList(){
 const rows=$('atAddonMstRows'),q=$('atAddonMstFilter').value.trim().toLocaleLowerCase('vi-VN'),names=window.License?.getProfileLabels?.()||{},shared=window.License?.getSharedMsts?.()||[],allowed=window.License?.getAllowedProfiles?.()||[];
 const list=window.License?.getProfiles?.()||[];const signature=JSON.stringify([q,list,names,shared,allowed,state.working,mstUiBusy]);
 if(signature===mstListSignature&&rows.childNodes.length){globalThis.AutoTaxMstMarquee.wake();return;}
 mstListSignature=signature;for(const clip of rows.querySelectorAll('.at-mst-clip'))globalThis.AutoTaxMstMarquee.detach(clip);rows.replaceChildren();
 for(const mst of list){const name=names[mst]||'';if(q&&!(mst+' '+name).toLocaleLowerCase('vi-VN').includes(q))continue;
  const row=document.createElement('div');row.className='at-addon-mst-row';const title=document.createElement('div');title.className='at-mst-clip';const track=document.createElement('span');track.className='at-mst-track';track.textContent=(name?name+' · ':'')+mst;title.title=track.textContent;title.append(track);
  const grant=document.createElement('small');grant.textContent=shared.includes(mst)?'MST chia sẻ':allowed.includes(mst)?'Đã cấp quyền gói MST':'Chưa cấp quyền gói MST';
  const actions=document.createElement('div');actions.className='at-addon-mst-actions';const use=document.createElement('button');use.type='button';use.textContent='Dùng MST này';use.disabled=state.working||mstUiBusy;use.addEventListener('click',()=>void chooseProfile(mst).catch(e=>notice(e.message,true)));actions.append(use);
  if(!shared.includes(mst)){const edit=document.createElement('button');edit.type='button';edit.textContent='Sửa mật khẩu';edit.disabled=use.disabled;edit.addEventListener('click',()=>void chooseProfile(mst,true).catch(e=>notice(e.message,true)));actions.append(edit);}row.append(title,grant,actions);rows.append(row);globalThis.AutoTaxMstMarquee.attach(title);
 }
 if(!rows.children.length)rows.textContent='Không có hồ sơ MST.';
}
function openMstList(){if(!currentAccountId||state.working||mstUiBusy)return;$('atAddonMstFilter').value='';renderMstList();$('atAddonMstList').showModal();globalThis.AutoTaxMstMarquee.wake();}
async function deleteProfile(){
 const mst=currentMst,owner=currentAccountId;
 if(!owner||!mst||state.working||mstUiBusy||!(window.License?.getProfiles?.()||[]).includes(mst)||(window.License?.getSharedMsts?.()||[]).includes(mst))return;
 if(!confirm('Xóa hồ sơ MST '+mst+' khỏi tài khoản AutoTax?'))return;
 mstUiBusy=true;renderMstPicker();
 try{await window.License.xmlRpc('addon_remove_mst_profile_v113',{p_mst:mst,p_confirm:true});if(currentAccountId!==owner)return;await clearMstSelection();await window.License.refreshProfiles();lastProfilesFingerprint='';await profiles();}
 finally{mstUiBusy=false;update();}
}
function init(){
 $('atAddonMstSelect').addEventListener('click',openMstList);$('atAddonMstManage').addEventListener('click',openMstList);
 $('atAddonMstEdit').addEventListener('click',()=>{const mst=currentMst;if(!mst||$('atAddonMstEdit').disabled||(window.License?.getSharedMsts?.()||[]).includes(mst))return;void chooseProfile(mst,true).catch(e=>notice(e.message,true));});
 $('atAddonMstDelete').addEventListener('click',()=>void deleteProfile().catch(e=>notice(e.message,true)));
 $('atAddonMstListClose').addEventListener('click',()=>$('atAddonMstList').close());$('atAddonMstFilter').addEventListener('input',renderMstList);
 $('atAddonMstAdd').addEventListener('click',async()=>{if(mstUiBusy||state.working)return;$('atAddonMstList').close();await clearMstSelection();$('demoGdtMstNew').readOnly=false;openCredentials();$('demoGdtMstNew').focus();});
 $('taxCredentialClose').addEventListener('click',closeCredentials);
 $('taxCredentialDialog').addEventListener('close',()=>{$('demoGdtPassword').value='';$('demoGdtPassword').classList.remove('tax-secret-revealed');});
 window.addEventListener('resize',renderMstPicker,{passive:true});document.fonts?.ready?.then(renderMstPicker);
 $('demoGdtMst').addEventListener('change',()=>{
  const typed=$('demoGdtMstNew');
  typed.value=$('demoGdtMst').value;
  typed.hidden=false;
  syncNewMstOptionText();
  void selectMst({userAction:true}).catch(e=>notice(e.message,true));
 });
 $('demoGdtMstNew').addEventListener('input',()=>{
  const typed=$('demoGdtMstNew');
  const candidate=MST(typed.value);
  $('demoGdtMst').value=candidate&&Array.from($('demoGdtMst').options)
   .some(option=>option.value===candidate)?candidate:'';
  if(validMst(candidate)){
   if(candidate!==currentMst)void selectMst({userAction:true}).catch(e=>notice(e.message,true));
   else update();
  }else{
   // This is an editable search query, not an instruction to revert to the
   // previous MST. Mark a manual clear so profile refresh cannot restore it.
   void clearMstSelection({keepQuery:true}).catch(e=>notice(e.message,true));
  }
 });
 $('demoGdtMstNew').addEventListener('keydown',e=>{
  if(e.key==='Enter'){
   // While choosing a matching name, Enter belongs to the MST selector,
   // not to the tax-login button.
   e.preventDefault();$('demoGdtLogin').click();
  }
 });
 $('demoGdtReveal').addEventListener('click',()=>{
  $('demoGdtPassword').classList.toggle('tax-secret-revealed');
 });
 $('demoGdtLogin').addEventListener('click',()=>{
  void login().catch(e=>notice(e.message,true))
 });
 $('demoGdtCaptchaReload').addEventListener('click',()=>void captcha().catch(e=>notice(e.message,true)));
 $('demoGdtLogout').addEventListener('click',()=>{
  // Explicit disconnect must not trigger an automatic reconnection on refresh.
  autoAttempted.add(currentAccountId+':'+currentMst);
  disconnect();openCredentials();
  notice('Đã ngắt phiên Thuế của MST.');
 });
 $('demoGdtCaptchaInput').addEventListener('keydown',e=>{
  if(e.key==='Enter'){e.preventDefault();$('demoGdtLogin').click()}
 });
 const refreshProfiles=()=>void profiles().catch(e=>{
  lastProfilesFingerprint='';notice(e.message,true);
 });
 document.addEventListener('autotax-mst-profiles',refreshProfiles);
 document.addEventListener('autotax-license-change',refreshProfiles);
 chrome.runtime.onMessage.addListener((message)=>{
  if(message?.type!=='autotax-owned-mst-password-ready')return;
  if(message.userId!==currentAccountId||MST(message.mst)!==currentMst||
     $('demoGdtPassword').value||ready()||state.working)return;
  void selectMst({skipAutoLogin:false}).catch(error=>
   console.warn('MST mới từ Web chưa nạp được:',error.message));
 });
 document.addEventListener('autotax-vault-unlocked',event=>{
  // Login resumes immediately. If the MST vault finished unlocking later,
  // refill a currently selected tax profile without erasing manual input.
  if(event.detail?.userId===currentAccountId&&validMst(currentMst)&&
     !$('demoGdtPassword').value&&!ready())
   void selectMst().catch(e=>notice(e.message,true));
 });
 chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local'||!changes[MST_SYNC])return;
  const item=changes[MST_SYNC].newValue;
  if(item?.userId!==currentAccountId||!validMst(item?.mst))return;
  // Web is allowed to refresh credentials for this SAME selected MST, never
  // switch our active GDT token, input field, or pending AutoTax import.
  if(item.mst===currentMst&&!$('demoGdtPassword').value&&!ready())
   void selectMst({skipAutoLogin:true}).catch(error=>
    console.warn('AutoTax: không nạp được mật khẩu MST đang chọn:',error.message));
 });
 refreshProfiles();
 // After reopening the Add-on, License and the encrypted MST vault can
 // hydrate in different ticks. Retry profile/password restore *only* while
 // disconnected and without a user-initiated manual clear/logout.
 const restoreAfterOpen=()=>{
  if(!currentAccountId||!validMst(currentMst)||ready()||state.working||autoLoginBusy||
     manualClearAt>0||autoAttempted.has(currentAccountId+':'+currentMst))return;
  if(!$('demoGdtPassword').value)
   void selectMst({skipAutoLogin:false}).catch(error=>
    console.warn('AutoTax MST startup retry:',error.message));
  else void maybeAutoLogin();
 };
 setTimeout(restoreAfterOpen,1100);
 setTimeout(restoreAfterOpen,3400);
}
window.WebTaxState=Object.freeze({get token(){return ready()?state.token:null}});
window.WebTaxTransport=async function(url,init={}){
 const u=new URL(url);
 if(u.origin!=='https://hoadondientu.gdt.gov.vn'||!u.pathname.startsWith('/api/'))
  throw Error('Chỉ cho phép kết nối API cổng Thuế chính thức.');
 const isCaptcha=u.pathname==='/api/captcha';
 return request(isCaptcha?'captcha':'get',isCaptcha?{}:{
  url:u.href,gdtToken:state.token,mst:state.mst,headers:init.headers||{}
 },init.signal);
};
window.DemoNativeAuth=Object.freeze({importWebCredential,
 info:async()=>{
  if(!ready())return {ready:false,busy:false};
  return {ready:true,mst:state.mst,company:state.company,busy:false}
 },
 stop:disconnect,ready,touchSession:holdTaxSession,refreshProfiles:profiles,selectedMst:()=>currentMst||recentMst||'',selectSyncedMst
});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
else init();
})();