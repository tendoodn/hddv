// ZIP extraction is bounded and only accepts one PDF with a matching CRC.
importScripts('tendoo-ai-journal.js');
importScripts('pdf-filename.js','autotax-contract.js','secure-storage.js','stock-catalog-sync.js','issuer-archive.js','issuer-pdf-cache.js','tendoo-identity-guard.js','tendoo-product-api-v12302.js','tendoo-feature-gate-v125.js','tendoo-ai-upload-contract.js','tendoo-ai-order-state.js','tendoo-ai-vat.js','tendoo-ai-money-r8.js','tendoo-direct-api.js','issuer-reference-provider-registry.js','issuer-reference-core.js','tendoo-ai-native-inbound.js','tendoo-ai-api-native-build.js','tendoo-ai-headless-pricing.js');
importScripts('hddt-mini-license.js','web/local-xml-v1.js','local-xml-bridge.js');
// Side panel controls all MST credential synchronization through client-side AES-GCM.
// Mở side panel khi bấm icon; ghi file qua chrome.downloads.
// Check all issuer host permissions automatically at startup, silently.
 // Chrome grants manifest-required domains at installation unless the user
 // subsequently restricts them in browser settings. Never prompt/auto-request.
 async function verifyIssuerPermissions(){
  try{
   const required=(chrome.runtime.getManifest().host_permissions||[])
    .filter(origin=>!origin.includes('supabase.co'));
   const result=await chrome.permissions.getAll();
   const granted=new Set(result.origins||[]);
   const missing=required.filter(origin=>!granted.has(origin));
   await chrome.storage.session.set({autotax_demo_issuer_access:{
    checkedAt:Date.now(),checked:required.length,allowed:required.length-missing.length,
    missing:missing.length
   }});
  }catch(error){
   // Diagnostic only; PDF fetch will handle per-domain failures normally.
   console.warn('[AutoTax DEMO] Background issuer access audit unavailable.');
  }
 }
 void verifyIssuerPermissions();
 chrome.runtime.onInstalled.addListener(()=>void verifyIssuerPermissions());
 chrome.permissions.onAdded.addListener(()=>void verifyIssuerPermissions());
 chrome.permissions.onRemoved.addListener(()=>void verifyIssuerPermissions());


// Global panel, never tab-specific: persists across tab switches.
function configureGlobalSidePanel(){
 chrome.sidePanel.setOptions({path:'index.html',enabled:true}).catch(e=>
  console.warn('[AutoTax] Cannot set global panel:',e.message));
 chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(()=>{});
}
configureGlobalSidePanel();
chrome.runtime.onInstalled.addListener(configureGlobalSidePanel);
chrome.runtime.onStartup.addListener(configureGlobalSidePanel);

// Floating stays in the current browser window. Chrome MV3 allows injecting
// into ordinary http(s) pages only when the extension has host access.
// Internal chrome://, extension stores, PDF internals and privileged pages
// cannot be overridden even with host permissions.
const AUTO_FLOATING_KEY='autotax_floating_active_v12425';
function allowedFloatingTab(tab){
 try{
  if(!Number.isInteger(tab?.id))return false;
  const u=new URL(tab.url||'');
  return u.protocol==='https:'||u.protocol==='http:';
 }catch{return false}
}
async function activateFloatingTab(tab){
 if(!allowedFloatingTab(tab))return false;
 try{
  await chrome.scripting.executeScript({target:{tabId:tab.id},files:['floating-host.js']});
  return true;
 }catch(error){console.warn('[AutoTax] Floating tab cannot be injected:',String(error.message||error).slice(0,150));return false}
}
async function hideFloatingWindow(windowId){
 const tabs=await chrome.tabs.query({windowId});
 for(const tab of tabs)if(Number.isInteger(tab.id))
  void chrome.tabs.sendMessage(tab.id,{type:'autotax-floating-hide'}).catch(()=>{});
}
chrome.tabs.onActivated.addListener(({tabId,windowId})=>{
 void (async()=>{
  const state=(await chrome.storage.session.get(AUTO_FLOATING_KEY))[AUTO_FLOATING_KEY];
  if(!state?.enabled||state.windowId!==windowId)return;
  await activateFloatingTab(await chrome.tabs.get(tabId));
 })().catch(()=>{});
});
chrome.tabs.onUpdated.addListener((_tabId,change,tab)=>{
 if(change.status!=='complete')return;
 void (async()=>{
  const state=(await chrome.storage.session.get(AUTO_FLOATING_KEY))[AUTO_FLOATING_KEY];
  if(state?.enabled&&state.windowId===tab.windowId&&tab.active)await activateFloatingTab(tab);
 })().catch(()=>{});
});
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(msg?.type==='autotax-floating-enable'){
  if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('index.html'))){reply({ok:false,error:'Không phải bảng AutoTax.'});return false}
  (async()=>{
   const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
   if(!allowedFloatingTab(tab))return {ok:false,error:'Khung nổi cần một trang HTTP/HTTPS thông thường; Chrome không cho phép trên các trang nội bộ hoặc trang đặc quyền.'};
   if(!await activateFloatingTab(tab))return {ok:false,error:'Chrome chưa cho phép hiện khung nổi trên trang này.'};
   await chrome.storage.session.set({[AUTO_FLOATING_KEY]:{enabled:true,windowId:tab.windowId}});
   if(typeof chrome.sidePanel.close==='function')
    await chrome.sidePanel.close({windowId:tab.windowId}).catch(()=>{});
   return {ok:true};
  })().then(reply,e=>reply({ok:false,error:String(e.message||e).slice(0,160)}));
  return true;
 }
 if(msg?.type==='autotax-floating-pin-confirm'){
  (async()=>{
   const tab=sender?.tab,source=new URL(sender?.url||'https://invalid.invalid');
   if(!Number.isInteger(tab?.id)||sender.id!==chrome.runtime.id||!String(sender.url).startsWith(chrome.runtime.getURL('floating-pin.html')+'?')||source.searchParams.get('autotax-view-id')!==msg.viewId||!/^[0-9a-f-]{36}$/i.test(msg.viewId||''))return {ok:false};
   const state=(await chrome.storage.session.get(AUTO_FLOATING_KEY))[AUTO_FLOATING_KEY];
   if(!state?.enabled||state.windowId!==tab.windowId)return {ok:false};
   const cancel=()=>chrome.runtime.sendMessage({type:'autotax-panel-checkpoint-cancel-v11',viewId:msg.viewId}).catch(()=>{});
   try{
    const result=await chrome.runtime.sendMessage({type:'autotax-panel-checkpoint-v11',viewId:msg.viewId});
    const view=result?.view;
    if(!result?.ok||view?.v!==2||view.sourceViewId!==msg.viewId||view.userId!==await currentAutoTaxAccountId())throw Error('checkpoint');
    await chrome.storage.session.set({autotax_floating_view_v123:{...view,returnToPanel:true,createdAt:Date.now()}});
    await chrome.storage.session.remove(AUTO_FLOATING_KEY);
    await hideFloatingWindow(tab.windowId);return {ok:true};
   }catch{
    await cancel();if(typeof chrome.sidePanel.close==='function')await chrome.sidePanel.close({windowId:tab.windowId}).catch(()=>{});return {ok:false};
   }
  })().then(reply,()=>reply({ok:false}));return true;
 }
 return false;
});


async function syncOpenAutoTaxWebTabs(){
 const tabs=await chrome.tabs.query({url:['https://tracuuhoadon.top/*']});
 let injected=0;
 for(const tab of tabs){
  if(!Number.isInteger(tab.id))continue;
  try{
   await chrome.scripting.executeScript({target:{tabId:tab.id},files:['web-auth-sync.js']});
   injected++;
  }catch{}
 }
 return {ok:true,injected};
}
async function readLastWebMstCredential(userId,requestedMst=''){
 const uid=String(userId||''),requested=String(requestedMst||'').replace(/\D/g,'');
 const valid=m=>/^(?:\d{10}|\d{12}|\d{13})$/.test(m);
 if(!/^[0-9a-f-]{36}$/i.test(uid)||requested&&!valid(requested))return {ok:false};
 if(await currentAutoTaxAccountId()!==uid)return {ok:false};
 const tabs=await chrome.tabs.query({url:['https://tracuuhoadon.top/*']});
 let recent=null;
 const priority=url=>/^https:\/\/tracuuhoadon\.top\/(?:\?|#|$)/.test(url||'')?0:
  /\/lite(?:\/|[?#]|$)/.test(url||'')?1:2;
 tabs.sort((a,b)=>priority(a.url)-priority(b.url));
 for(const tab of tabs){
  if(!Number.isInteger(tab.id))continue;
  try{
   const result=await chrome.scripting.executeScript({
    target:{tabId:tab.id},world:'MAIN',
    func:async(uid,requestedMst)=>{
     const clean=value=>String(value||'').replace(/\D/g,'');
     const valid=m=>/^(?:\d{10}|\d{12}|\d{13})$/.test(m);
     let webUser='';
     try{
      const auth=await window.AutoTaxSharedClient?.auth?.getSession?.();
      webUser=String(auth?.data?.session?.user?.id||'');
     }catch{}
     if(webUser!==uid)return {mst:'',password:''};
     const req=clean(requestedMst);
     const last=clean(localStorage.getItem('autotax_last_searched_mst_'+uid)||
      localStorage.getItem('autotax_last_mst_'+uid)||'');
     const mst=valid(req)?req:valid(last)?last:'';
     if(!mst)return {mst:'',password:''};
     let password='';
     try{password=String(await window.GdtVault?.exportCredential?.(mst)||'')}catch{}
     if(!password)try{password=String(await window.AutoTaxProfileVault?.get?.(uid,mst)||'')}catch{}
     if(!password)try{password=String(await window.AutoTaxSharedMstVault?.get?.(mst)||'')}catch{}
     return {mst,password:password.slice(0,256)};
    },args:[uid,requested]
   });
   const found=result?.[0]?.result;
   if(found?.mst){
    if(found.password)return {ok:true,mst:found.mst,password:found.password};
    if(!recent)recent={ok:true,mst:found.mst,password:''};
   }
  }catch(error){
   console.warn('[AutoTax] Web MST credential not ready in tab '+tab.id+': '+error.message);
  }
 }
 return recent||{ok:false};
}
const SESSION_STORE='autotax_license_session_v1';
const AUTH_SYNC='autotax_auth_sync_v1';
const FIRST_INSTALL='autotax_first_install_logout_v124g';
const AUTH_LOGOUT='autotax_extension_explicit_logout_v12412';
let authWriteQueue=Promise.resolve();
function commitAuthState(msg,source){
 const task=async()=>{
  const data=await chrome.storage.local.get([SESSION_STORE,AUTH_SYNC,AUTH_LOGOUT]);
  const old=data[AUTH_SYNC]||{},fence=data[AUTH_LOGOUT],stored=data[SESSION_STORE];
  const at=Number(msg.syncedAt)||0,now=Date.now();
  if(!at||at>now+300000)return {ok:false,error:'invalid_auth_time'};
  if(msg.state==='signed_out'){
   if(!msg.explicitLogout)return {ok:true,applied:false};
   if(fence?.at&&!stored&&old.state==='signed_out')return {ok:true,applied:true};
   if(source==='web'&&!fence?.at&&at<Number(old.syncedAt||0))return {ok:true,applied:false};
   const logoutAt=Math.max(at,Number(old.syncedAt)||0,Number(fence?.at)||0,now);
   await chrome.storage.local.set({[SESSION_STORE]:null,[AUTH_SYNC]:{state:'signed_out',session:null,syncedAt:logoutAt,source:fence?.source||source,explicitLogout:true},[AUTH_LOGOUT]:{at:logoutAt,userId:stored?.user?.id||fence?.userId||'',source:fence?.source||source}});
   return {ok:true,applied:true};
  }
  const next=msg.session;
  if(msg.state!=='signed_in'||!next?.access_token||!next?.refresh_token||!next?.user?.id)return {ok:false,error:'invalid_session'};
  if(fence?.at&&(!msg.explicitLogin||at<=Number(fence.at)))return {ok:true,applied:false};
  if(at<Number(old.syncedAt||0))return {ok:true,applied:false};
  if(!msg.explicitLogin&&stored?.user?.id&&stored.user.id!==next.user.id)return {ok:true,applied:false};
  if(source==='extension'&&!msg.explicitLogin&&!stored?.user?.id)return {ok:true,applied:false};
  await chrome.storage.local.set({[SESSION_STORE]:next,[AUTH_SYNC]:{state:'signed_in',session:next,syncedAt:at,source:source==='extension'&&!msg.explicitLogin?'extension-refresh':source,explicitLogin:!!msg.explicitLogin},[AUTH_LOGOUT]:null});
  return {ok:true,applied:true};
 };
 const result=authWriteQueue.then(task,task);authWriteQueue=result.catch(()=>{});return result;
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(msg?.type!=='autotax-auth-commit-v12')return;
 let source='';try{const u=new URL(sender?.url||'');if(u.origin==='https://tracuuhoadon.top')source='web';else if(sender.id===chrome.runtime.id&&u.href.startsWith(chrome.runtime.getURL('index.html')))source='extension';}catch{}
 if(!source){reply({ok:false,error:'invalid_source'});return false;}
 commitAuthState(msg,source).then(reply,()=>reply({ok:false,error:'auth_storage_failed'}));return true;
});

// First installation must not overwrite the Web's existing login.
// An extension with no session waits for the Web bridge to publish its state.
chrome.runtime.onInstalled.addListener(details=>{
 void (async()=>{
  if(details?.reason==='install'){
   const stored=await chrome.storage.local.get(FIRST_INSTALL);
   if(!stored[FIRST_INSTALL]){
    const at=Date.now();
    await chrome.storage.local.set({
     [FIRST_INSTALL]:at,
     [SESSION_STORE]:null,
     [AUTH_SYNC]:{state:'unknown',session:null,syncedAt:0,initialInstall:true}
    });
   }
  }
  await syncOpenAutoTaxWebTabs();
 })().catch(error=>console.warn('[AutoTax] First-install session reset:',error.message));
});
chrome.runtime.onStartup.addListener(()=>void syncOpenAutoTaxWebTabs());
/* Global sidePanel options are persistent. Reapplying setOptions() on every
   tab activation can remount the panel and make it look as if it reloaded.
   Configure only at service-worker startup / extension installation. */




// Chỉ báo thành công khi Chrome xác nhận tệp đã tải xong, không phải chỉ mới nhận lệnh.
function waitForDownload(id, timeoutMs=10 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      chrome.downloads.onChanged.removeListener(onChanged);
    };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      error ? reject(new Error(error)) : resolve({ id, complete: true });
    };
    const onChanged = (delta) => {
      if (delta.id !== id) return;
      if (delta.state?.current === 'complete') finish();
      else if (delta.state?.current === 'interrupted') finish(delta.error?.current || 'Tải xuống bị gián đoạn.');
    };
    const timer = setTimeout(() => finish('Quá thời gian chờ Chrome hoàn tất tải xuống.'), timeoutMs);
    chrome.downloads.onChanged.addListener(onChanged);
    // Kiểm tra trạng thái hiện tại để tránh bỏ lỡ sự kiện complete đến trước khi listener kịp xử lý.
    chrome.downloads.search({ id }, (items) => {
      if (chrome.runtime.lastError) return finish(chrome.runtime.lastError.message);
      const item = items?.[0];
      if (!item) return finish('Không tìm thấy tác vụ tải xuống trong Chrome.');
      if (item.state === 'complete') finish();
      else if (item.state === 'interrupted') finish(item.error || 'Tải xuống bị gián đoạn.');
    });
  });
}


// Provider PDF retrieval is strictly opt-in and domain-scoped. Never proxy
// arbitrary URLs, attach browser cookies, follow redirects, or mislabel HTML as PDF.
// Only approved consumer invoice domains from AutoTax's 21-provider catalog.
const ISSUER_DOMAINS=new Set([
 'meinvoice.vn','fpt.com.vn','kiotviet.vn','vnpt-invoice.com.vn',
 'ehoadon.vn','easyinvoice.vn','minvoice.com.vn','thaison.vn',
 'mobifone.vn','fast.com.vn','nacencomm.vn','hilo.com.vn',
 'matbao.in','vinvoice.vn','viettel.vn','smartsign.com.vn',
 'xuathoadon.vn','cloudinvoice.vn','vietinvoice.vn','oinvoice.vn',
 'ehoadon.online',
 // Official supplier domains explicitly present in the supplied hd goc.zip.
 'easyinvoice.com.vn','cyberbill.vn','xcyber.vn','einvoice.vn',
 'invoice.vnpt.vn','vietteltelecom.vn','sinvoice.viettel.vn',
 'epass-vdtc.com.vn','petrolimex.com.vn','vin-hoadon.com',
 'hdbk.pmbk.vn','wininvoice.vn','homecasta.vn','einv.rosysoft.vn',
 'tracuuhoadon.ipos.vn','vn.einvoice.grab.com'
]);
// Exact tenant/seller portals from the user's original provider registry.
// No arbitrary wildcard: dynamic provider redirects still require an
// explicitly included, approved issuer hostname.
const REGISTRY_ISSUER_HOSTS=new Set(
 ['tvan','sellers'].flatMap(kind=>
  Object.values(globalThis.InvoiceProviderRegistry?.[kind]||{}).map(record=>{
   try{
    const u=new URL(String(record.lookupUrl||''));
    return u.protocol==='https:'&&u.hostname.length<=253&&
      /^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname)?u.hostname.toLowerCase():'';
   }catch{return ''}
  })
 ).filter(Boolean)
);
const approvedIssuerHost=host=>[...ISSUER_DOMAINS].some(domain=>
 host===domain||host.endsWith('.'+domain))||
 REGISTRY_ISSUER_HOSTS.has(host);
function issuerPdfURL(value){
 let u;
 try{u=new URL(String(value||''))}catch{throw Error('Đường dẫn PDF không hợp lệ.')}
 if(u.protocol!=='https:'||u.username||u.password||
    (u.port&&u.port!=='443')||!approvedIssuerHost(u.hostname.toLowerCase()))
  throw Error('Nhà phát hành chưa nằm trong danh sách miền được phép.');
 if(!/\.(?:pdf|zip)$/i.test(u.pathname)&&
    !/\/pdf(?:\/|$)|\/(?:download|export)[^/]*/i.test(u.pathname)&&
    !/[?&](?:format|type)=(?:pdf|zip)(?:&|$)/i.test(u.search))
  throw Error('Đây là trang tra cứu, chưa phải liên kết tải PDF trực tiếp.');
 return u;
}
async function rejectIssuerHelpPdf(bytes){
 // Several portals expose the same UltraViewer help file beside invoices.
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 const hex=[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
 if(hex==='1c4950e189f282d4f3acfccec30b22809f7acb8ab2bccb736fc507741abee806')
  throw Error('Đây là tài liệu hướng dẫn UltraViewer, không phải PDF hóa đơn.');
}
async function fetchIssuerPdf(value,authenticated=false,verifiedRegistryRoute=false,expected={}){
 const u=verifiedRegistryRoute?lookupURL(value):issuerPdfURL(value);
 // All issuer domains are declared as required host permissions in V1.1.
 // Authentication is used ONLY after an explicit click in the real issuer tab.
 // Default automated requests never attach login cookies or security codes.
 const res=await fetch(u.href,{method:'GET',credentials:authenticated?'include':'omit',redirect:'error',cache:'no-store',
  signal:AbortSignal.timeout(20000),headers:{Accept:'application/pdf,application/octet-stream'}});
 if(!res.ok)throw Error('Máy chủ nhà phát hành trả HTTP '+res.status);
 // Provider ZIPs (e.g. KiotViet) may contain both the original PDF and XML.
 const cap=24*1024*1024,n=Number(res.headers.get('content-length')||0);
 if(n>cap)throw Error('Tệp PDF/ZIP lớn hơn 24 MB.');
 const pieces=[];let size=0;
 if(res.body){
  const reader=res.body.getReader();
  for(;;){
   const {value,done}=await reader.read();if(done)break;
   size+=value.byteLength;
   if(size>cap){await reader.cancel();throw Error('Tệp PDF/ZIP lớn hơn 24 MB.')}
   pieces.push(value);
  }
 }else{
  const data=new Uint8Array(await res.arrayBuffer());size=data.byteLength;
  if(size>cap)throw Error('Tệp PDF/ZIP lớn hơn 24 MB.');pieces.push(data);
 }
 const data=new Uint8Array(size);let offset=0;
 for(const part of pieces){data.set(part,offset);offset+=part.byteLength}
 const isPdf=data.length>=5&&data[0]===37&&data[1]===80&&
   data[2]===68&&data[3]===70&&data[4]===45;
 const isZip=data.length>=4&&data[0]===80&&data[1]===75&&
   data[2]===3&&data[3]===4;
 let pdf=data,sourceType='pdf';
 if(isZip){
  const result=await globalThis.AutoTaxIssuerArchive.extractPdf(data,expected);
  pdf=result.pdf;sourceType='zip';
 }else if(!isPdf){
  throw Error('Cổng nhà phát hành chưa trả PDF/ZIP thực (có thể cần CAPTCHA, phiên đăng nhập hoặc nút Tải xuống).');
 }
 if(pdf.byteLength>12*1024*1024)throw Error('PDF gốc lớn hơn 12 MB.');
 await rejectIssuerHelpPdf(pdf);
 let chars='';
 for(let i=0;i<pdf.length;i+=8192)
  chars+=String.fromCharCode(...pdf.subarray(i,i+8192));
 return {ok:true,pdfBase64:btoa(chars),origin:u.hostname,sourceType};
}



// Official MISA browser PDF endpoint. Must return verified source bytes,
// NOT a Chrome download ID, before ZIP exporter may mark it PDF_Goc_.
async function fetchMisaDocumentedPdfBytes(code,expected={}){
 if(!/^[A-Z0-9_-]{6,64}$/i.test(String(code||'')))return null;
 try{
  const tokenResp=await fetch('https://meinvoice.vn/tra-cuu/GetRequestTimeEnCode',{
   method:'GET',credentials:'omit',redirect:'error',cache:'no-store',
   signal:AbortSignal.timeout(4500)});
  if(!tokenResp.ok||Number(tokenResp.headers.get('content-length')||0)>4096)return null;
  const raw=await tokenResp.text();
  if(raw.length<63||raw.length>4096)return null;
  const ext=raw.slice(55,63);
  if(!/^[A-Z0-9_-]{8}$/i.test(ext))return null;
  const u=new URL('https://download.meinvoice.vn/downloadhandler.ashx');
  u.searchParams.set('type','pdf');u.searchParams.set('code',code);
  u.searchParams.set('viewer','1');u.searchParams.set('ext',ext);
  return await fetchIssuerPdf(u.href,false,true,expected);
 }catch{return null}
}


/**
 * ZIP-only MISA recovery. Chromium's downloads API can confirm a transfer
 * but cannot provide the saved PDF bytes to ZIP writer. Request the exact
 * lookup-code PDF via fetch() in MISA's own first-party tab, so the PDF
 * response is delivered as bytes (no loose download is started).
 *
 * This path uses only official MISA HTTPS hosts, validates %PDF-, bounds
 * response size, and leaves the existing AutoTax PDF renderer unchanged.
 */
async function fetchMisaSameOriginPdfBytes(code,sellerMst=''){
 if(!/^[A-Z0-9_-]{6,64}$/i.test(String(code||'')))return null;
 const seller=String(sellerMst||'').replace(/\D/g,'');
 let tab=null,created=false;
 try{
  const existing=await chrome.tabs.query({url:[
   'https://www.meinvoice.vn/*','https://meinvoice.vn/*'
  ]});
  tab=existing.find(t=>Number.isInteger(t.id)&&
   /^https:\/\/(?:www\.)?meinvoice\.vn\/tra-cuu(?:\/|\?|$)/i.test(t.url||''));
  if(!tab){
   tab=await chrome.tabs.create({
    url:'https://www.meinvoice.vn/tra-cuu/',active:false
   });
   created=true;
  }
  if(!Number.isInteger(tab?.id))return null;
  // A newly opened official tab may not be ready to execute the source fetch.
  if(tab.status!=='complete'){
   await new Promise((resolve,reject)=>{
    let done=false;
    const finish=e=>{
     if(done)return;done=true;clearTimeout(timer);
     chrome.tabs.onUpdated.removeListener(updated);
     chrome.tabs.onRemoved.removeListener(removed);
     e?reject(e):resolve();
    };
    const updated=(id,change)=>{if(id===tab.id&&change.status==='complete')finish()};
    const removed=id=>{if(id===tab.id)finish(Error('MISA tab closed'))};
    const timer=setTimeout(()=>finish(Error('MISA page load timed out')),12000);
    chrome.tabs.onUpdated.addListener(updated);
    chrome.tabs.onRemoved.addListener(removed);
    void chrome.tabs.get(tab.id).then(t=>{if(t?.status==='complete')finish()})
      .catch(finish);
   });
  }
  const result=await chrome.scripting.executeScript({
   target:{tabId:tab.id},world:'MAIN',args:[String(code),seller],
   func:async(code,sellerMst)=>{
    const allowed=new Set(['www.meinvoice.vn','meinvoice.vn']);
    if(location.protocol!=='https:'||!allowed.has(location.hostname))return null;
    const origin=location.origin;
    const base=new URL('/tra-cuu/DownloadHandler.ashx',origin);
    base.searchParams.set('Type','pdf');base.searchParams.set('Code',code);
    const attempts=[];
    // Reuse invoice-bound viewer parameters when MISA exposes them.
    for(const frame of document.querySelectorAll(
     '#pnResult iframe, #frmResult, iframe[src*="DownloadHandler"]')){
     const src=frame.getAttribute('src');
     if(!src)continue;
     try{
      const url=new URL(src,location.href);
      if(url.origin===origin&&
         url.pathname.toLowerCase()==='/tra-cuu/downloadhandler.ashx'&&
         String(url.searchParams.get('Code')||'').toUpperCase()===code.toUpperCase()&&
         url.href.length<=2048)attempts.push(url.href);
     }catch{}
    }
    attempts.push(base.href);
    const bust=new URL(base.href);
    bust.searchParams.set('_autotax',String(Date.now()));
    attempts.push(bust.href);
    if(/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)){
     const v1=new URL('/tra-cuu/api/v1/invoice/download-pdf',origin);
     v1.searchParams.set('code',code);v1.searchParams.set('taxCode',sellerMst);
     attempts.push(v1.href);
    }
    // fetch() receives the response in memory even when Chrome would
    // otherwise classify an <a> navigation as an attachment download.
    for(const href of new Set(attempts)){
     const controller=new AbortController();
     const timer=setTimeout(()=>controller.abort(),6500);
     try{
      const response=await fetch(href,{method:'GET',credentials:'include',
       mode:'same-origin',redirect:'error',cache:'no-store',
       signal:controller.signal,
       headers:{Accept:'application/pdf,application/octet-stream'}});
      if(!response.ok||Number(response.headers.get('content-length')||0)>12*1024*1024)
       continue;
      const max=12*1024*1024,parts=[];let total=0;
      if(response.body){
       const reader=response.body.getReader();
       for(;;){
        const {value,done}=await reader.read();if(done)break;
        total+=value.byteLength;
        if(total>max){await reader.cancel();throw Error('MISA PDF too large')}
        parts.push(value);
       }
      }else{
       const data=new Uint8Array(await response.arrayBuffer());
       total=data.byteLength;
       if(total>max)continue;
       parts.push(data);
      }
      if(total<64)continue;
      const bytes=new Uint8Array(total);let offset=0;
      for(const part of parts){bytes.set(part,offset);offset+=part.length}
      if(bytes[0]!==37||bytes[1]!==80||bytes[2]!==68||
         bytes[3]!==70||bytes[4]!==45)continue;
      let raw='';
      for(let i=0;i<bytes.length;i+=8192)
       raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
      return {pdfBase64:btoa(raw),origin:location.hostname,
       sourceType:'misa-same-origin-source-bytes'};
     }catch{/* MISA session/lookup challenge can legitimately block this URL. */}
     finally{clearTimeout(timer)}
    }
    return null;
   }
  });
  const data=result?.[0]?.result;
  const encoded=data?.pdfBase64;
  if(typeof encoded!=='string'||encoded.length>16*1024*1024)return null;
  const pdf=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  if(pdf.length<64||pdf.length>12*1024*1024||pdf[0]!==37||
     pdf[1]!==80||pdf[2]!==68||pdf[3]!==70||pdf[4]!==45)return null;
  await rejectIssuerHelpPdf(pdf);
  return {ok:true,pdfBase64:encoded,origin:data.origin,
   sourceType:'misa-same-origin-source-bytes'};
 }catch(error){
  console.warn('[AutoTax] MISA PDF bytes unavailable:',
   String(error?.message||error).slice(0,180));
  return null;
 }finally{
  // Never close an issuer tab that belonged to the user before this export.
  if(created&&Number.isInteger(tab?.id))
   await chrome.tabs.remove(tab.id).catch(()=>{});
 }
}

/* The hd goc.zip MISA fallback: the official DownloadHandler can download
 * through Chrome even when worker fetch() returns HTML/0 bytes.
 * Invoke ONLY for the account-bound issuer tab opened by a user click.
 * Chrome's download API cannot read saved bytes: do not cache or claim hash verified.
 */
function issuerOriginalFilename(item){
 return globalThis.AutoTaxPdfNames.name({nbmst:item?.sellerMst,
   khhdon:item?.series,shdon:item?.invoiceNumber},null,'goc');
}

async function issuerMisaNativeDownload(item,preferredSource=''){
 const code=String(item?.code||'').trim();
 if(!/^[A-Z0-9_-]{6,64}$/i.test(code))throw Error('Thiếu mã tra cứu MISA hợp lệ.');
 if(!item?.accountId||item.accountId!==await currentAutoTaxAccountId())
  throw Error('Phiên AutoTax đã thay đổi.');
 const canonical='https://www.meinvoice.vn/tra-cuu/DownloadHandler.ashx?Type=pdf&Code='+encodeURIComponent(code);
 let preferred=canonical;
 try{
  const u=new URL(preferredSource);
  if(u.protocol==='https:'&&u.hostname==='www.meinvoice.vn'&&
     /^\/tra-cuu\/DownloadHandler\.ashx$/i.test(u.pathname)&&
     u.searchParams.get('Type')?.toLowerCase()==='pdf'&&
     u.searchParams.get('Code')?.toUpperCase()===code.toUpperCase()&&
     !u.username&&!u.password&&!u.port)preferred=u.href;
 }catch{}
 const paths=[...new Set([preferred,canonical])];
 const file='Hoa Don/'+String(item.ownerMst||'').replace(/\D/g,'')+
  '/PDF/'+issuerOriginalFilename(item);
 let lastError;
 for(const url of paths){
  if(item.accountId!==await currentAutoTaxAccountId())throw Error('Tài khoản AutoTax đã đổi.');
  try{
   const id=await chrome.downloads.download({
    url,filename:file,conflictAction:'uniquify',saveAs:false
   });
   if(!Number.isInteger(id))throw Error('Chrome chưa tạo lượt tải MISA.');
   await waitForDownload(id,25000);
   const [done]=await chrome.downloads.search({id});
   const bytes=Math.max(Number(done?.fileSize||0),
    Number(done?.totalBytes||0),Number(done?.bytesReceived||0));
   if(done?.state!=='complete'||bytes<5||
      /^text\/html/i.test(String(done?.mime||'')))
    throw Error('Chrome không trả tệp PDF MISA hợp lệ theo MIME/kích thước.');
   return {ok:true,downloadId:id,bytes,sourceUrl:url,filename:file,verifiedBytes:false};
  }catch(e){lastError=e}
 }
 throw lastError||Error('Chrome chưa tải được PDF MISA.');
}

// V1.1 assisted retrieval: the issuer's own CAPTCHA/authentication happens in
// its real page. Only the user can start a lookup and authorize PDF capture.
// Never persist PDF bytes or tax passwords; session queue expires after 2h.
const ISSUER_QUEUE='autotax_issuer_lookup_queue_v11';
const ISSUER_TTL=2*60*60*1000;
const issuerGroup=host=>[...ISSUER_DOMAINS].find(domain=>
 host===domain||host.endsWith('.'+domain))||
 (REGISTRY_ISSUER_HOSTS.has(host)?'registry:'+host:undefined);
function lookupURL(value){
 const u=new URL(String(value||''));
 if(u.protocol!=='https:'||u.username||u.password||(u.port&&u.port!=='443')||
  !issuerGroup(u.hostname.toLowerCase()))throw Error('Link không thuộc 21 cổng nhà phát hành được duyệt.');
 return u;
}
function approvedLookupLink(value){
 try{return lookupURL(value).href}catch{return ''}
}
async function issuerQueue(){
 const a=(await chrome.storage.session.get(ISSUER_QUEUE))[ISSUER_QUEUE];
 return (Array.isArray(a)?a:[]).filter(x=>x.addedAt>Date.now()-ISSUER_TTL).slice(-100);
}
let issuerQueueWrite=Promise.resolve();
function updateIssuerQueue(change){
 const next=issuerQueueWrite.then(async()=>{
  const queue=change(await issuerQueue()).slice(-100);
  await chrome.storage.session.set({[ISSUER_QUEUE]:queue});
  return queue;
 });
 issuerQueueWrite=next.catch(()=>{});
 return next;
}
async function currentAutoTaxAccountId(){
 const data=await chrome.storage.local.get('autotax_license_session_v1');
 const id=String(data?.autotax_license_session_v1?.user?.id||'');
 return /^[0-9a-f-]{36}$/i.test(id)?id:'';
}
async function cacheIssuerPdf(record,pdf){
 try{
  const accountId=record?.accountId||await currentAutoTaxAccountId();
  if(!accountId||!pdf?.pdfBase64)return false;
  await globalThis.AutoTaxIssuerPdfCache.put({
   accountId,ownerMst:record.ownerMst,sellerMst:record.sellerMst,
   series:record.series,invoiceNumber:record.invoiceNumber,
   provider:pdf.origin,sourceType:pdf.sourceType
  },pdf.pdfBase64);
  return true;
 }catch(error){
  console.warn('[AutoTax] Không lưu được PDF nhà phát hành tạm thời:',error.message);
  return false;
 }
}

/* Source engine bridge: use ALL supplier mappings supplied in hd goc.zip.
 * The reference registry has 226 TVAN records and 1279 seller records,
 * but registry classification is not proof that every vendor supports direct
 * PDF export. The official-page generic engine handles the assisted cases.
 * Everything stays bound to the signed-in AutoTax account and single invoice. */
function issuerReferenceInvoice(record){
 const link=approvedLookupLink(record?.link);
 const data={
  nbmst:String(record?.sellerMst||'').replace(/\D/g,''),
  nmmst:String(record?.buyerMst||'').replace(/\D/g,''),
  khmshdon:record?.templateCode||'',khhdon:record?.series||'',
  shdon:record?.invoiceNumber||'',tdlap:record?.date||'',
  ngcnhat:record?.ngcnhat||'',msttcgp:record?.msttcgp||'',
  lookupCode:record?.code||'',lookupUrl:link,
  lookup:{code:record?.code||'',link},
  provider:record?.providerName||'',providerInvoiceId:record?.providerInvoiceId||'',
  qrcode:String(record?.qrCode||'').slice(0,750)
 };
 const invoice=globalThis.InvoiceCore.normalizeInvoice(data);
 const supplied=String(record?.providerId||'').toLowerCase();
 const matched=globalThis.InvoiceCore.PROVIDERS.find(x=>x.id===supplied);
 // The sender is first-party, but never adopt an arbitrary provider ID.
 if(invoice.provider.id==='unknown'&&matched)
  invoice.provider=globalThis.InvoiceCore.providerWithFallback(
   matched,record.code||invoice.lookupCode,
   {sellerTaxCode:data.nbmst,providerInvoiceId:record.providerInvoiceId||''});
 const documentId=String(record?.documentId||'').trim();
 const supplierId=String(record?.providerInvoiceId||invoice.providerInvoiceId||'').trim().slice(0,180);
 const idCode=invoice.provider.id==='misa'&&/^[A-Z0-9_-]{6,64}$/i.test(documentId)?documentId:
  invoice.provider.id==='bkav'&&/^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(documentId||supplierId)?documentId||supplierId:'';
 invoice.lookupCode=String(record?.code||invoice.lookupCode||idCode);
 invoice.providerInvoiceId=supplierId;
 invoice.provider=globalThis.InvoiceCore.providerWithFallback(invoice.provider,invoice.lookupCode,{
  sellerTaxCode:data.nbmst,providerInvoiceId:supplierId
 });
 return invoice;
}
function issuerReferenceMessage(item){
 const invoice=issuerReferenceInvoice(item),provider=invoice.provider||{};
 return {
  type:'GENERIC_PROVIDER_STAGE',mode:'download',
  providerId:provider.id||'generic',providerCode:provider.tvanCode||item.ngcnhat||'',
  lookupCode:item.code||invoice.lookupCode||'',
  providerInvoiceId:item.providerInvoiceId||invoice.providerInvoiceId||'',
  sellerTaxCode:item.sellerMst,buyerTaxCode:item.buyerMst,
  templateCode:item.templateCode||invoice.templateCode||'',
  series:item.series,number:item.invoiceNumber,date:item.date||invoice.date||'',
  filename:(item.invoice||'HoaDon')+'.pdf',
  lookupUrl:item.link,providerName:provider.name||item.providerName||'Nhà phát hành',
  assistInvoice:{
   filename:(item.invoice||'HoaDon')+'.pdf',
   sellerTaxCode:item.sellerMst,buyerTaxCode:item.buyerMst,
   templateCode:item.templateCode||invoice.templateCode||'',
   series:item.series,number:item.invoiceNumber,date:item.date||invoice.date||'',
   provider:{id:provider.id||'generic',name:provider.name||'Nhà phát hành'}
  }
 };
}
const issuerArchiveIdentity=item=>({
 providerInvoiceId:item.providerInvoiceId,lookupCode:item.code,
 sellerTaxCode:item.sellerMst,series:item.series,number:item.invoiceNumber
});
const issuerReferenceActive=new Set();
async function issuerReferenceAfterLoad(tabId,url){
 const k='autotax_issuer_tab_'+tabId;
 if(issuerReferenceActive.has(tabId))return;
 const item=(await chrome.storage.session.get(k))[k];
 if(!item||item.completed||Date.now()-item.addedAt>ISSUER_TTL)return;
 if(item.accountId!==await currentAutoTaxAccountId())return;
 try{
  const current=lookupURL(url),initial=lookupURL(item.link);
  if(issuerGroup(current.hostname)!==issuerGroup(initial.hostname))return;
 }catch{return}
 const markerKey='autotax_issuer_ref_attempt_'+tabId;
 const last=(await chrome.storage.session.get(markerKey))[markerKey];
 if(last?.url===url&&Date.now()-last.at<2*60*1000)return;
 issuerReferenceActive.add(tabId);
 await chrome.storage.session.set({[markerKey]:{url,at:Date.now()}});
 const status=async(message,stage)=>chrome.storage.session.set({
  ['autotax_issuer_ref_status_'+tabId]:{message:String(message).slice(0,220),
   stage,at:Date.now(),invoice:item.invoice}
 }).catch(()=>{});
 try{
  const payload=issuerReferenceMessage(item);
  const send=async msg=>{
   try{return await chrome.tabs.sendMessage(tabId,msg)}
   catch(first){
    // document_idle can lag behind the browser's onUpdated(complete).
    await new Promise(resolve=>setTimeout(resolve,550));
    return chrome.tabs.sendMessage(tabId,msg);
   }
  };
  await status('Đang kiểm tra PDF thật trên '+payload.providerName,'scanning');
  let result=await send({...payload,stage:'scan'});
  if(result?.ok&&/^data:application\/pdf;base64,/i.test(result.downloadDataUrl||'')){
   const source=String(result.sourceUrl||'');
   const stored=await issuerAcceptPagePdf({
    pdfBase64:result.downloadDataUrl.slice(result.downloadDataUrl.indexOf(',')+1),
    ...(source.startsWith('https:')?{sourceUrl:source}:{})
   },{url,tab:{id:tabId}});
   if(stored.ok){
    await chrome.storage.session.set({[k]:{...item,completed:true}});
    await status('Đã nhận PDF gốc '+payload.providerName+' vào AutoTax và gửi tệp xuống Chrome','captured');
    return;
   }
  }
  if(payload.providerId==='misa'&&payload.lookupCode){
   const misa=await send({type:'MISA_ORIGINAL_PDF',code:payload.lookupCode,
    mode:'download',filename:payload.filename,assistInvoice:payload.assistInvoice});
   if(misa?.requiresUser){
    await status('MISA yêu cầu CAPTCHA; hoàn tất trên trang rồi bấm Tải PDF gốc','captcha');
    return;
   }
   if(misa?.ok&&misa.sourceUrl){
    try{
     const bytes=await fetchIssuerPdf(misa.sourceUrl,true,false,issuerArchiveIdentity(item));
     const stored=await issuerAcceptPagePdf({
      pdfBase64:bytes.pdfBase64,sourceUrl:misa.sourceUrl
     },{url,tab:{id:tabId}});
     if(stored.ok){
      await chrome.storage.session.set({[k]:{...item,completed:true}});
      await status('Đã nhận PDF gốc MISA qua DownloadHandler có phiên','captured');
      return;
     }
    }catch(error){await status('MISA chưa trả PDF sau tra cứu: '+error.message,'await-user')}
   }
   // hd goc.zip also tries Chrome's own verified-completion download when
   // a direct byte fetch fails. This fallback does not populate PDF cache.
   try{
    const native=await issuerMisaNativeDownload(item,misa?.sourceUrl||'');
    await chrome.storage.session.set({[k]:{...item,completed:true,
     nativeDownloadId:native.downloadId,nativeDownloadBytes:native.bytes}});
    await updateIssuerQueue(queue=>queue.filter(record=>record.key!==item.key));
    await status('Chrome đã tải xong file từ MISA ('+native.bytes+
      ' byte). Chưa đọc lại file để kiểm SHA-256.','native-download');
    return;
   }catch(error){
    await status('MISA chưa tải được qua Chrome: '+error.message,'await-user');
   }
  }
  // The user's supplied source follows the real issuer invoice viewer
  // before concluding that a provider has no PDF. Do the same, limited to
  // the SAME verified supplier group and to a genuinely different HTTPS URL.
  if(!result?.ok&&result?.viewerUrl){
   try{
    const viewer=lookupURL(result.viewerUrl),initial=lookupURL(item.link);
    if(viewer.href!==url&&issuerGroup(viewer.hostname)===issuerGroup(initial.hostname)){
     await status('Đã tìm thấy trình xem nguồn nhà phát hành; đang mở để nhận PDF thật','await-navigation');
     await chrome.tabs.update(tabId,{url:viewer.href});
     return; // onUpdated(complete) triggers a fresh scan of this URL.
    }
   }catch{} // blob: viewers and unknown suppliers must stay on the portal.
  }
  if(result?.downloadControl){
   // This invoice's issuer tab was created from a specific user click on
   // "Tiếp tục lấy PDF gốc". Trigger the official button, not a guessed URL.
   await armIssuerDownload({...item,tabId});
   const triggered=await send({...payload,stage:'trigger-download'})
    .catch(e=>({ok:false,error:e.message}));
   await status(triggered?.ok
      ?'Đã bấm nút tải PDF chính thức. Đang chờ Chrome nhận tệp từ nhà phát hành; nếu cổng chặn, hãy bấm nút tải trên trang.'
      :'Cổng cần thao tác trực tiếp: '+(triggered?.error||'hãy bấm nút PDF trên trang nhà phát hành'),
     'await-user');
   return;
  }
  if(result?.ok)return;
  result=await send({...payload,stage:'prepare'}).catch(e=>({
   navigationStarted:true,error:e.message
  }));
  if(result?.requiresUser||result?.needsCode){
   await send({...payload,stage:'install-assist'}).catch(()=>{});
   await status(result.error||'Hãy xác thực CAPTCHA/mã tra cứu trên trang nhà phát hành','captcha');
  }else if(result?.navigationStarted){
   await status('Đang chờ cổng tra cứu tải kết quả; AutoTax sẽ tự quét tiếp','await-navigation');
  }else if(result?.ok){
   // A prepared result can include an official PDF source without yet having
   // bytes: the next page load or explicit capture button completes it.
   await status('Đã gửi yêu cầu tra cứu chính thức. Hãy bấm Tải PDF gốc trong bảng nổi','await-user');
  }else{
   await send({...payload,stage:'install-assist'}).catch(()=>{});
   await status(result?.error||'Cổng nhà phát hành chưa trả PDF thực. Kiểm tra mã/CAPTCHA.','await-user');
  }
 }catch(error){
  await status('Chưa tự lấy được PDF: '+(error?.message||String(error))+
   '. Bấm Tải PDF gốc trong bảng nổi của cổng để thử lại.','await-user');
 }finally{issuerReferenceActive.delete(tabId)}
}
chrome.tabs.onUpdated.addListener((tabId,change,tab)=>{
 if(change.status!=='complete'||!tab?.url)return;
 void issuerReferenceAfterLoad(tabId,tab.url);
});

async function issuerAdd(record,sender){
 if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('index.html')))
  throw Error('Chỉ trang Thuế đã đăng nhập được thêm link tra cứu hóa đơn.');
 const resolved=issuerReferenceInvoice(record);
 const link=approvedLookupLink(resolved.provider?.lookupUrl)||approvedLookupLink(record?.link);
 if(!link)throw Error('Chưa xác định được đúng cổng phát hành từ dữ liệu hóa đơn/registry.');
 const u=lookupURL(link),code=String(resolved.lookupCode||'').trim();
 // A provider with no lookup code still gets its official portal assisted
 // session: the engine asks for code/CAPTCHA when needed, never invents one.
 if(code.length>300||u.href.length>2048)
  throw Error('Mã hoặc link tra cứu nhà phát hành quá dài.');
 const invoice=String(record?.invoice||'').replace(/[^0-9A-Za-z_.-]/g,'_').slice(0,90);
 const ownerMst=String(record?.ownerMst||'').replace(/\D/g,'');
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst))
  throw Error('Hồ sơ MST không hợp lệ.');
 const sellerMst=String(record?.sellerMst||'').replace(/\D/g,'').slice(0,13);
 const buyerMst=String(record?.buyerMst||'').replace(/\D/g,'').slice(0,13);
 const invoiceNumber=String(record?.invoiceNumber||'').replace(/[^0-9A-Za-z-]/g,'').slice(0,40);
 const series=String(record?.series||'').replace(/[^0-9A-Za-z._-]/g,'').slice(0,60);
 const accountId=await currentAutoTaxAccountId();
 if(!accountId)throw Error('Hãy đăng nhập AutoTax trước khi mở phiên lấy PDF gốc.');
 const key=[accountId,ownerMst,u.hostname,invoice,code].join('|');
 const item={
  key,accountId,link:u.href,code,invoice,ownerMst,sellerMst,buyerMst,invoiceNumber,series,
  providerId:resolved.provider?.id||'',providerName:resolved.provider?.name||'',
  ngcnhat:String(record.ngcnhat||'').slice(0,120),
  msttcgp:String(record.msttcgp||'').slice(0,20),
  providerInvoiceId:String(record.providerInvoiceId||resolved.providerInvoiceId||'').slice(0,180),
  documentId:String(record.documentId||'').slice(0,160),
  qrCode:String(record.qrCode||'').slice(0,750),
  templateCode:String(record.templateCode||'').slice(0,80),date:String(record.date||'').slice(0,40),
  addedAt:Date.now(),opened:false
 };
 const a=await updateIssuerQueue(queue=>queue.some(x=>x.key===key)?queue:[...queue,item]);
 return {ok:true,count:a.length,key};
}
async function issuerOpenNext(owner,preferredKey=''){
 const ownerMst=String(owner||'').replace(/\D/g,'');
 const accountId=await currentAutoTaxAccountId();
 const all=await issuerQueue();
 const visible=all.filter(x=>x.accountId===accountId&&x.ownerMst===ownerMst);
 const item=preferredKey?visible.find(x=>x.key===preferredKey):visible.find(x=>!x.opened)||visible[0];
 if(!item)return {ok:false,error:'Chưa có hóa đơn tương ứng trong hàng chờ hoặc phiên đã hết hạn.'};
 // Set the session BEFORE navigating; content scripts can run very early.
 const tab=await chrome.tabs.create({url:'about:blank',active:true});
 try{
  await chrome.storage.session.set({['autotax_issuer_tab_'+tab.id]:{...item,tabId:tab.id}});
  await chrome.tabs.update(tab.id,{url:item.link});
 }catch(e){
  await chrome.storage.session.remove('autotax_issuer_tab_'+tab.id);
  await chrome.tabs.remove(tab.id).catch(()=>{});
  throw e;
 }
 await updateIssuerQueue(queue=>queue.map(x=>x.key===item.key?{...x,opened:true}:x));
 return {ok:true,tabId:tab.id,invoice:item.invoice,count:all.length};
}
async function issuerSession(sender){
 const tabId=sender?.tab?.id;
 if(!Number.isInteger(tabId))throw Error('Yêu cầu cần xuất phát từ trang nhà phát hành.');
 const item=(await chrome.storage.session.get('autotax_issuer_tab_'+tabId))
  ['autotax_issuer_tab_'+tabId];
 if(!item||Date.now()-item.addedAt>ISSUER_TTL)throw Error('Phiên tra cứu đã hết hạn.');
 if(item.accountId!==await currentAutoTaxAccountId())
  throw Error('Phiên tra cứu thuộc tài khoản AutoTax khác hoặc đã đăng xuất.');
 const current=lookupURL(sender?.url),initial=lookupURL(item.link);
 if(issuerGroup(current.hostname)!==issuerGroup(initial.hostname))
  throw Error('Trang hiện tại không cùng nhà phát hành với hóa đơn.');
 return item;
}
async function armIssuerDownload(item){
 if(item.completed)throw Error('Phiên này đã nhận PDF từ nhà phát hành.');
 await chrome.storage.session.set({['autotax_issuer_tab_'+item.tabId]:{
  ...item,downloadWatchUntil:Date.now()+60000
 }});
 return {ok:true};
}
/* Reference adapter from the supplied "Kho hóa đơn gốc" extension.
 * A real issuer page can read its own authenticated PDF (including the
 * MISA DownloadHandler token and EasyInvoice original PDF/ZIP flow) and
 * transfer the exact validated bytes to the existing local-only Web cache.
 * No new backend, cross-origin cookie proxy or XML-to-PDF fallback. */
async function issuerAcceptPagePdf(message,sender){
 const item=await issuerSession(sender);
 const isArchive=typeof message?.zipBase64==='string';
 const encoded=String(isArchive?message.zipBase64:message?.pdfBase64||'');
 const maxEncoded=Math.ceil((isArchive?24:12)*1024*1024/3)*4+16;
 if(encoded.length<8||encoded.length>maxEncoded||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))
   throw Error('Tệp nhà phát hành quá lớn hoặc mã hóa không hợp lệ.');
 let binary;
 try{binary=atob(encoded)}catch{throw Error('Không giải mã được tệp nguồn PDF/ZIP.')}
 if(binary.length>(isArchive?24:12)*1024*1024)
  throw Error('Tệp PDF/ZIP nhà phát hành vượt giới hạn.');
 let pdfBase64=encoded;
 if(isArchive){
  if(binary.slice(0,4)!=='PK\x03\x04')throw Error('Cổng phát hành không trả ZIP hợp lệ.');
  const data=Uint8Array.from(binary,c=>c.charCodeAt(0));
  const extracted=await globalThis.AutoTaxIssuerArchive.extractPdf(data,issuerArchiveIdentity(item));
  let pdf='';
  for(let n=0;n<extracted.pdf.length;n+=8192)
   pdf+=String.fromCharCode(...extracted.pdf.subarray(n,n+8192));
  binary=pdf;pdfBase64=btoa(pdf);
 }
 if(binary.length>12*1024*1024||binary.slice(0,5)!=='%PDF-')
  throw Error('Cổng phát hành không trả tệp PDF thật.');
 // Reference source explicitly rejects this known support-document PDF,
 // which can appear beside real invoice downloads on supplier portals.
 await rejectIssuerHelpPdf(Uint8Array.from(binary,c=>c.charCodeAt(0)));
 const page=new URL(sender.url),origin=issuerGroup(page.hostname.toLowerCase());
 const evidence=String(message?.sourceUrl||'');
 if(evidence){
  let source;
  try{source=new URL(evidence)}catch{throw Error('Đường dẫn nguồn PDF không hợp lệ.')}
  if(source.protocol!=='https:'||source.username||source.password||
    (source.port&&source.port!=='443')||issuerGroup(source.hostname.toLowerCase())!==origin)
   throw Error('PDF nguồn không cùng nhà phát hành của phiên tra cứu.');
 }
 const cached=await cacheIssuerPdf(item,{
  pdfBase64,origin:page.hostname.toLowerCase(),
  sourceType:isArchive?'issuer-page-zip-pdf':'issuer-page-pdf'
 });
 if(!cached)throw Error('Không thể lưu PDF vào bộ nhớ cục bộ của AutoTax.');
 await updateIssuerQueue(queue=>queue.filter(x=>x.key!==item.key));
 await chrome.storage.session.set({['autotax_issuer_tab_'+item.tabId]:{...item,completed:true}});
 // A user clicked "Tải PDF gốc" on the authenticated issuer portal;
 // send the captured, validated source bytes to Chrome, without rebuilding.
 let downloadAccepted=false,downloadError='',filename='';
 try{
  filename='Hoa Don/'+String(item.ownerMst||'').replace(/\D/g,'')+
   '/PDF/'+issuerOriginalFilename(item);
  const downloadId=await chrome.downloads.download({
   url:'data:application/pdf;base64,'+pdfBase64,filename,
   saveAs:false,conflictAction:'uniquify'
  });
  downloadAccepted=Number.isInteger(downloadId);
 }catch(error){downloadError=String(error.message||error).slice(0,150)}
 return {ok:true,found:true,cached:true,invoice:item.invoice,filename,downloadAccepted,
  ...(downloadError?{downloadError}:{}),
  note:downloadAccepted?'Đã chuyển PDF gốc cho Chrome tải xuống; Web cũng có thể xem trước.':
    'Đã lưu PDF gốc để xem trên Web; Chrome chưa nhận lệnh tải xuống.'};
}
async function issuerOpenFromWeb(message,sender){
 let origin;try{origin=new URL(sender?.url||'')}catch{}
 if(origin?.origin!=='https://tracuuhoadon.top')
  throw Error('Yêu cầu mở cổng phải đến từ AutoTax Web.');
 const accountId=await currentAutoTaxAccountId();
 if(!accountId||accountId!==String(message?.accountId||''))
  throw Error('Tài khoản Web và Add-on không trùng nhau.');
 const ownerMst=String(message?.ownerMst||'').replace(/\D/g,'');
 const sellerMst=String(message?.sellerMst||'').replace(/\D/g,'');
 const invoiceNumber=String(message?.invoiceNumber||'').trim();
 const code=String(message?.code||'').trim();
 const link=String(message?.link||'').trim();
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||
    !invoiceNumber||code.length>300)
  throw Error('Thiếu MST, số hóa đơn hoặc mã tra cứu gốc để mở đúng phiên.');
 const record={
  link,code,ownerMst,sellerMst,buyerMst:message.buyerMst,
  invoiceNumber,series:message.series,
  templateCode:message.templateCode,date:message.date,
  providerInvoiceId:message.providerInvoiceId,documentId:message.documentId,
  ngcnhat:message.ngcnhat,msttcgp:message.msttcgp,
  providerName:message.providerName,providerId:message.providerId,
  invoice:[message.series,invoiceNumber].filter(Boolean).join('_')
 };
 // issuerAdd verifies a real AutoTax account and creates a narrow, expiring
 // session. Do not let a Web page select an unrelated queued invoice.
 const added=await issuerAdd(record,{url:chrome.runtime.getURL('index.html')});
 return issuerOpenNext(ownerMst,added.key);
}

async function issuerDownloadFromPage(message,sender){
 const item=await issuerSession(sender);
 const candidate=issuerPdfURL(message?.url);
 if(issuerGroup(candidate.hostname)!==issuerGroup(new URL(item.link).hostname))
  throw Error('PDF phải cùng nhà phát hành của hóa đơn.');
 const pdf=await fetchIssuerPdf(candidate.href,true,false,issuerArchiveIdentity(item));
 const cached=await cacheIssuerPdf(item,pdf);
 const safeInvoice=(item.invoice||'HoaDon').replace(/[^0-9A-Za-z_.-]/g,'_');
 const filename='Hoa Don/'+item.ownerMst+'/pdf_goc/'+safeInvoice+'.pdf';
 const downloadId=await chrome.downloads.download({
  url:'data:application/pdf;base64,'+pdf.pdfBase64,filename,
  conflictAction:'uniquify',saveAs:false
 });
 await waitForDownload(downloadId);
 const list=cached?await updateIssuerQueue(queue=>queue.filter(x=>x.key!==item.key)):await issuerQueue();
 if(cached)await chrome.storage.session.remove('autotax_issuer_tab_'+item.tabId);
 return {ok:true,filename,cached,remaining:list.length,
  note:'Đã tải PDF thực. Chữ ký và nội dung hóa đơn cần được đối chiếu riêng.'};
}


// DownloadItem has no tabId in Chrome. Observe an official button's GET
// response in its armed issuer tab; extension refetches have no such tabId.
const issuerDownloadInFlight=new Set();
const issuerWatchPatterns=(chrome.runtime.getManifest().host_permissions||[]).filter(pattern=>{
 const host=pattern.replace(/^https:\/\/(?:\*\.)?/,'').replace(/\/\*$/,'');
 return approvedIssuerHost(host);
});
chrome.webRequest?.onHeadersReceived?.addListener(details=>{
 const {tabId,url,method,statusCode,responseHeaders=[]}=details;
 if(!Number.isInteger(tabId)||tabId<0||method!=='GET'||statusCode!==200||issuerDownloadInFlight.has(tabId))return;
 const header=name=>responseHeaders.find(field=>field.name.toLowerCase()===name)?.value||'';
 const mime=header('content-type'),disposition=header('content-disposition');
 if(!/^application\/(?:pdf|(?:x-)?zip(?:-compressed)?)(?:$|;)/i.test(mime)&&
    !/^attachment\b.*filename\*?=.*\.(?:pdf|zip)(?:["';\s]|$)/i.test(disposition))return;
 if(/huongdan|ultraview|teamview|readme/i.test(disposition))return;
 issuerDownloadInFlight.add(tabId);
 void (async()=>{
  const tabKey='autotax_issuer_tab_'+tabId;
  const item=(await chrome.storage.session.get(tabKey))[tabKey];
  if(!item||item.completed||Date.now()>Number(item.downloadWatchUntil||0)||
     Date.now()-item.addedAt>ISSUER_TTL||item.accountId!==await currentAutoTaxAccountId())return;
  const source=lookupURL(url),initial=lookupURL(item.link);
  if(issuerGroup(source.hostname)!==issuerGroup(initial.hostname))return;
  const pdf=await fetchIssuerPdf(source.href,true,true,issuerArchiveIdentity(item));
  const current=(await chrome.storage.session.get(tabKey))[tabKey];
  if(current?.key!==item.key||current.completed||item.accountId!==await currentAutoTaxAccountId()||
     !await cacheIssuerPdf(item,pdf))return;
  await chrome.storage.session.set({[tabKey]:{...current,completed:true}});
  await updateIssuerQueue(queue=>queue.filter(record=>record.key!==item.key));
  await chrome.tabs.sendMessage(tabId,{type:'issuer-download-cached'}).catch(()=>{});
 })().catch(()=>{}).finally(()=>issuerDownloadInFlight.delete(tabId));
},{urls:issuerWatchPatterns},['responseHeaders']);


// First-party Tendoo NH save/complete can navigate away before the content
// script's timers run. Capture the successful native inbound PUT by exact UUID
// and RE-READ its server detail in the service worker, even if the Add-on panel
// is closed. HTTP 2xx is not success evidence; only verified GET promotes state.
const nhCompletionReviewing=new Set();
chrome.webRequest?.onCompleted?.addListener(details=>{
 if(details.method!=='PUT'||details.statusCode<200||details.statusCode>=300||
    details.tabId<0||details.initiator!=='https://seller-v3.tendoo.vn')return;
 let path='';try{path=new URL(details.url).pathname}catch{return}
 const match=/^\/warehouse\/v2\/purchase-orders\/inbound\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.exec(path);
 if(!match)return;
 const poId=match[1].toLowerCase();
 if(nhCompletionReviewing.has(poId))return;
 nhCompletionReviewing.add(poId);
 void (async()=>{
  const key='autotax_ai_ticket_jobs_v1';
  const jobs=(await chrome.storage.local.get(key))[key]||{};
  // After Tendoo's second payment popup SPA can change tab ownership. The
  // purchase-order UUID is unique: do not lose a successful first-party PUT
  // merely because the tab association was stale. Only one job may match.
  const entries=Object.entries(jobs).filter(([,job])=>
   String(job.poId||'').toLowerCase()===poId&&
   !['CANCELLED','CANCEL_UNVERIFIED'].includes(job.state));
  if(entries.length!==1)return;
  const [jobKey,job]=entries[0];
  // The direct worker checks the license owner, current Tendoo store, UUID,
  // PO code, supplier and payment state independently before any state write.
  for(const delayMs of [400,1800,5200]){
   if(delayMs>400)await new Promise(done=>setTimeout(done,delayMs-400));
   const confirmed=await globalThis.AutoTaxTendooDirect?.onAction({
    type:'autotax-ai-order-verify',jobKey,userId:job.userId,mst:job.mst
   },{url:chrome.runtime.getURL('index.html')}).catch(()=>null);
   if(confirmed?.ok&&['DRAFT_SAVED','IMPORTED'].includes(confirmed.state))break;
  }
 })().catch(()=>{}).finally(()=>nhCompletionReviewing.delete(poId));
},{urls:['https://apiv3.tendoo.vn/warehouse/v2/purchase-orders/inbound/*']});


chrome.tabs.onRemoved.addListener(tabId=>{
  (async()=>{
    const key='autotax_demo_tendoo_tab_'+tabId;
    const entry=(await chrome.storage.session.get(key))[key];
    if(!entry)return;
    await chrome.storage.session.remove([key,'autotax_demo_tendoo_pending_'+entry.token]);
  })().catch(()=>{});
});
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if(msg?.type==='autotax-tendoo-entitlement-check'){
    // Server-authoritative gate, scoped to the authenticated Side Panel.
    if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('index.html'))){
      reply({allowed:false,reason:'Nguồn yêu cầu không hợp lệ.',reason_code:'invalid_source'});
      return false;
    }
    (async()=>{
      const session=(await chrome.storage.local.get('autotax_license_session_v1'))
        .autotax_license_session_v1;
      if(!session?.user?.id||session.user.id!==String(msg.userId||'')){
        return {allowed:false,reason:'Tài khoản AutoTax không khớp.',
          reason_code:'session_mismatch'};
      }
      return globalThis.AutoTaxTendooFeatureGate.check(session.user.id,
        String(msg.mst||'').replace(/\\D/g,''));
    })().then(reply,error=>reply({allowed:false,
      reason:'Không xác minh được gói Tendoo: '+String(error?.message||error).slice(0,120),
      reason_code:'server_unavailable'}));
    return true;
  }
  // Product XLSX follows the first-party Tendoo UI. Do not guess mass-upload type.
  if(msg?.type==='autotax-tendoo-product-import-start'){
    (async()=>{
      if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('index.html')))
        throw Error('Chỉ Add-on AutoTax được yêu cầu nhập sản phẩm.');
      const base64=String(msg.base64||''),filename=String(msg.filename||'');
      if(filename!=='Tao_Them_SP_Tendoo.xlsx'||base64.length<128||
         base64.length>7*1024*1024||base64.length%4!==0||/[^A-Za-z0-9+/=]/.test(base64))
        throw Error('File tạo sản phẩm không hợp lệ hoặc quá 5 MB.');
      const stored=(await chrome.storage.local.get('autotax_license_session_v1'))
        .autotax_license_session_v1;
      if(!stored?.user?.id||!stored.access_token)
        throw Error('Cần đăng nhập tài khoản AutoTax trước khi nhập sản phẩm.');
      const tab=await chrome.tabs.create({
        url:'https://seller-v3.tendoo.vn/products-v2',active:true
      });
      if(!Number.isInteger(tab?.id))throw Error('Không mở được Tendoo.');
      const token=crypto.randomUUID(),key='autotax_tendoo_product_task_'+tab.id;
      await chrome.storage.session.set({[key]:{token,userId:stored.user.id,createdAt:Date.now()}});
      await chrome.storage.local.set({autotax_tendoo_product_result_v1230:{
        state:'starting',message:'Đang tự mở form và nạp file Excel trên Tendoo…',
        tabId:tab.id,at:Date.now()}});
      try{
        // Browser navigation is external. Wait only for this specific new tab.
        await new Promise((resolve,reject)=>{
          let done=false;
          const stop=(error)=>{
            if(done)return;done=true;clearTimeout(timeout);
            chrome.tabs.onUpdated.removeListener(updated);
            chrome.tabs.onRemoved.removeListener(removed);
            error?reject(error):resolve();
          };
          const updated=(id,change)=>{if(id===tab.id&&change.status==='complete')stop()};
          const removed=id=>{if(id===tab.id)stop(Error('Tab Tendoo đã đóng.'))};
          const timeout=setTimeout(()=>stop(Error('Trang Tendoo tải quá lâu.')),25000);
          chrome.tabs.onUpdated.addListener(updated);
          chrome.tabs.onRemoved.addListener(removed);
          void chrome.tabs.get(tab.id).then(t=>{if(t.status==='complete')stop()}).catch(stop);
        });
        const activeTab=await chrome.tabs.get(tab.id);
        if(!String(activeTab.url||'').startsWith('https://seller-v3.tendoo.vn/products-v2'))
          throw Error('Tendoo đã chuyển sang trang khác.');
        await chrome.scripting.executeScript({target:{tabId:tab.id},
          files:['tendoo-product-import-monitor.js'],world:'MAIN'});
        await chrome.scripting.executeScript({target:{tabId:tab.id},
          files:['tendoo-product-import.js']});
        const outcome=await chrome.tabs.sendMessage(tab.id,{
          type:'autotax-tendoo-products-start',filename,base64,token});
        if(!outcome?.ok)throw Error(outcome?.error||'Tendoo không chấp nhận file sản phẩm.');
        return {ok:true,tabId:tab.id,started:true};
      }catch(error){
        await chrome.storage.session.remove(key).catch(()=>{});
        throw error;
      }
    })().then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,240)}));
    return true;
  }
  if(msg?.type==='autotax-tendoo-product-import-update'){
    (async()=>{
      const id=sender?.tab?.id;
      if(!Number.isInteger(id)||!String(sender.url||'').startsWith('https://seller-v3.tendoo.vn/products-v2'))
        throw Error('Nguồn trạng thái Tendoo không hợp lệ.');
      const key='autotax_tendoo_product_task_'+id;
      const task=(await chrome.storage.session.get(key))[key];
      if(!task||task.token!==msg.token||Date.now()-task.createdAt>4*60*1000)
        throw Error('Phiên nhập đã hết hạn hoặc không trùng.');
      const states=new Set(['starting','processing','success','failed','unknown']);
      if(!states.has(msg.state))throw Error('Trạng thái không hợp lệ.');
      const state=String(msg.state),message=String(msg.message||'').slice(0,260);
      await chrome.storage.local.set({autotax_tendoo_product_result_v1230:{
        state,message,tabId:id,userId:task.userId,at:Date.now()}});
      return {ok:true};
    })().then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,100)}));
    return true;
  }
  if(msg?.type==='autotax-tendoo-product-import-status'){
    (async()=>{
      const id=sender?.tab?.id;
      if(!Number.isInteger(id)||!String(sender.url||'').startsWith('https://seller-v3.tendoo.vn/products-v2'))
        throw Error('Trạng thái import chỉ đọc từ tab sản phẩm Tendoo.');
      const data=(await chrome.storage.session.get('autotax_tendoo_product_task_'+id))
        ['autotax_tendoo_product_task_'+id];
      const current=(await chrome.storage.local.get('autotax_license_session_v1'))
        .autotax_license_session_v1?.user?.id;
      if(!data||data.token!==msg.token||data.userId!==current||
         Date.now()-Number(data.createdAt)>3*60*1000)
        throw Error('Phiên tải sản phẩm không còn hợp lệ.');
      return globalThis.AutoTaxTendooDirect.productImportStatus(String(msg.uploadId||''));
    })().then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,240)}));
    return true;
  }
  if(msg?.type==='autotax-tendoo-product-api-start'||
     msg?.type==='autotax-tendoo-product-api-status'||
     msg?.type==='autotax-tendoo-product-api-resume'||
     msg?.type==='autotax-tendoo-api-import'||msg?.type==='autotax-tendoo-api-status'||
     msg?.type==='autotax-tendoo-api-timings'||
     msg?.type==='autotax-tendoo-identity-verify'||msg?.type==='autotax-tendoo-identity-bind'||
     msg?.type==='autotax-ai-headless-start'||
     msg?.type==='autotax-ai-create-nh'||
     msg?.type==='autotax-ai-resume-existing-nh'||
     msg?.type==='autotax-ai-ticket-recheck'||
     msg?.type==='autotax-ai-order-verify'||
     msg?.type==='autotax-ai-ticket-cancel'||
     msg?.type==='autotax-ai-order-cancel'||
     msg?.type==='autotax-ai-order-cancel-paid-original'||
     msg?.type==='autotax-tendoo-order-status'||
     msg?.type==='autotax-tendoo-cancel-preview'||
     msg?.type==='autotax-tendoo-cancel-unpaid'||
     msg?.type==='autotax-tendoo-cancel-paid-original'||
     msg?.type==='autotax-demo-tendoo-watch-bootstrap'){
    Promise.resolve().then(()=>globalThis.AutoTaxTendooDirect.onAction(msg,sender))
      .then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,320)}));
    return true;
  }


  if(msg?.type==='autotax-ai-supplier-resolve'){
   (async()=>{
    const tab=sender?.tab;
    const sourceUrl=String(sender.url||''),tabUrl=Number.isInteger(tab?.id)?String((await chrome.tabs.get(tab.id).catch(()=>null))?.url||''):'';
    const currentUrl=sourceUrl.startsWith('https://seller-v3.tendoo.vn/')?sourceUrl:tabUrl;
    if(!Number.isInteger(tab?.id)||
       !currentUrl.startsWith('https://seller-v3.tendoo.vn/goods/inventory/import-book'))
      return {ok:false,error:'Chỉ được cập nhật nhà cung cấp trên phiếu nhập Tendoo.'};
    const jobs=(await chrome.storage.local.get('autotax_ai_ticket_jobs_v1'))
     .autotax_ai_ticket_jobs_v1||{};
    const route=new URL(currentUrl);
    const poId=route.searchParams.get('id')||'';
    const poCode=route.searchParams.get('po_code')||'';
    const entry=Object.entries(jobs).find(([,x])=>
     x.tabId===tab.id&&x.poId===poId&&x.poCode===poCode&&
     !['CANCELLED','CANCEL_UNVERIFIED'].includes(x.state))||
     Object.entries(jobs).find(([,x])=>x.poId===poId&&x.poCode===poCode&&
     !['CANCELLED','CANCEL_UNVERIFIED'].includes(x.state));
    if(!entry)return {ok:false,error:'Không có phiếu AI do AutoTax tạo trên tab này.'};
    const job=entry[1];
    return globalThis.AutoTaxTendooDirect.onAction({type:'autotax-ai-supplier-resolve',
     jobKey:entry[0],userId:job.userId,mst:job.mst,lookupOnly:msg.lookupOnly===true},
     {url:chrome.runtime.getURL('index.html')});
   })().then(reply,error=>reply({ok:false,error:String(error.message||error).slice(0,200)}));
   return true;
  }
  if(msg?.type==='autotax-ai-create-nh-from-ticket'){
   (async()=>{
    const tab=sender?.tab;
    const m=/^https:\/\/seller-v3\.tendoo\.vn\/ai-import-stock\/ticket\/(\d{1,14})(?:[?#]|$)/.exec(String(sender?.url||''));
    if(!Number.isInteger(tab?.id)||!m)return {ok:false,error:'Không phải ticket Tendoo đã mở.'};
    const jobs=(await chrome.storage.local.get('autotax_ai_ticket_jobs_v1')).autotax_ai_ticket_jobs_v1||{};
    const entries=Object.entries(jobs).filter(([,j])=>j?.tabId===tab.id&&
      String(j.ticketId)===m[1]&&j.state!=='CANCELLED');
    if(entries.length!==1)return {ok:false,error:'Không xác định duy nhất ticket của hóa đơn.'};
    const [jobKey,job]=entries[0];
    // If Tendoo already accepted create-stock-in, re-use the original PO.
    // The old R19 guard stranded such jobs after its pricing parser failed.
    if(job.poId){
     if(msg.manualTicketClick!==true||job.apiAttempt||
       !['ORDER_READY','AWAITING_CONFIRMATION'].includes(job.state))
      return {ok:false,error:'NH đã có hoặc đang được xác minh; không tạo thêm.'};
     const result=await globalThis.AutoTaxTendooDirect.onAction({
      type:'autotax-ai-resume-existing-nh',jobKey,userId:job.userId,mst:job.mst},
      {url:chrome.runtime.getURL('index.html')});
     if(result?.ok&&['DRAFT_SAVED','IMPORTED'].includes(result.finalState)&&
      (result.finalState!=='IMPORTED'||(await chrome.storage.local.get('autotax_tendoo_open_completed_v1')).autotax_tendoo_open_completed_v1!==false)){
      const u=new URL('https://seller-v3.tendoo.vn/goods/inventory/import-book');
      u.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',
       id:result.poId,po_code:result.poCode}).toString();
      await chrome.tabs.update(tab.id,{url:u.href,active:true}).catch(()=>{});
     }
     return result;
    }
    const check=await globalThis.AutoTaxTendooDirect.onAction({type:'autotax-ai-ticket-recheck',
     jobKey,userId:job.userId,mst:job.mst},{url:chrome.runtime.getURL('index.html')});
    if(!check?.ok)return {ok:false,error:'Không xác minh được ticket Tendoo.'};
    // The displayed linked count can lag behind a successful last link. The
    // USER click authorizes a single create-stock-in POST; Tendoo itself
    // decides whether every SKU is linked, without the addon guessing IDs.
    const automatic=msg.autoAllLinked===true&&msg.manualTicketClick!==true;
    if(automatic){
     const fresh=(await chrome.storage.local.get('autotax_ai_ticket_jobs_v1')).autotax_ai_ticket_jobs_v1?.[jobKey];
     if(!check.allLinked||!fresh||fresh.manualLinkRequired===true||
        fresh.poId||fresh.createNhAttempt||!['TICKET_READY','TICKET_ALL_LINKED'].includes(fresh.state))
      return {ok:false,error:'Chưa đủ điều kiện tự tạo NH; ticket thiếu liên kết phải chờ người dùng.'};
    }else if(msg.manualTicketClick!==true)
     return {ok:false,error:'Chưa có thao tác Tạo phiếu nhập của người dùng.'};
    const result=await globalThis.AutoTaxTendooDirect.onAction({type:'autotax-ai-create-nh',
     jobKey,userId:job.userId,mst:job.mst,manualTicketClick:msg.manualTicketClick===true},{url:chrome.runtime.getURL('index.html')});
    if(result?.ok&&['DRAFT_SAVED','IMPORTED'].includes(result.finalState)&&
     (result.finalState!=='IMPORTED'||(await chrome.storage.local.get('autotax_tendoo_open_completed_v1')).autotax_tendoo_open_completed_v1!==false)){
     const u=new URL('https://seller-v3.tendoo.vn/goods/inventory/import-book');
     u.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',
      id:result.poId,po_code:result.poCode}).toString();
     await chrome.tabs.update(tab.id,{url:u.href,active:true}).catch(()=>{});
    }
    return result;
   })().then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,240)}));
   return true;
  }
  if(msg?.type==='autotax-ai-ticket-check'){
   (async()=>{
    const tab=sender?.tab,location=String(sender?.url||'');
    const m=/^https:\/\/seller-v3\.tendoo\.vn\/ai-import-stock\/ticket\/(\d{1,14})(?:[?#]|$)/.exec(location);
    if(!Number.isInteger(tab?.id)||!m)return {ok:false};
    const jobs=(await chrome.storage.local.get('autotax_ai_ticket_jobs_v1')).autotax_ai_ticket_jobs_v1||{};
    const entry=Object.entries(jobs).find(([,job])=>job.tabId===tab.id&&String(job.ticketId)===m[1]);
    if(!entry)return {ok:false,error:'Tab ticket không thuộc tác vụ AutoTax đang theo dõi.'};
    const [jobKey,job]=entry;
    return globalThis.AutoTaxTendooDirect.onAction({type:'autotax-ai-ticket-check',
     jobKey,userId:job.userId,mst:job.mst},{url:chrome.runtime.getURL('index.html')});
   })().then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,180)}));
   return true;
  }

  if(msg?.type==='autotax-ai-check-current'){
   (async()=>{
    const tab=sender?.tab;
    const sourceUrl=String(sender.url||''),tabUrl=Number.isInteger(tab?.id)?String((await chrome.tabs.get(tab.id).catch(()=>null))?.url||''):'';
    const currentUrl=tabUrl.startsWith('https://seller-v3.tendoo.vn/goods/inventory/import-book')?tabUrl:sourceUrl;
    if(!Number.isInteger(tab?.id)||!sourceUrl.startsWith('https://seller-v3.tendoo.vn/')||
       !currentUrl.startsWith('https://seller-v3.tendoo.vn/'))return {ok:false};
    const route=new URL(currentUrl);
    const poId=String(msg.poId||route.searchParams.get('id')||''),
      poCode=String(msg.poCode||route.searchParams.get('po_code')||'');
    if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(poId)||!poCode||poCode.length>64)return {ok:false};
    const jobs=(await chrome.storage.local.get('autotax_ai_ticket_jobs_v1')).autotax_ai_ticket_jobs_v1||{};
    const found=Object.entries(jobs).find(([,x])=>x.tabId===tab.id&&x.poId===poId&&x.poCode===poCode)||
      Object.entries(jobs).find(([,x])=>x.poId===poId&&x.poCode===poCode&&
       !['CANCELLED','CANCEL_UNVERIFIED'].includes(x.state));
    if(!found)return {ok:false};
    return globalThis.AutoTaxTendooDirect.onAction({type:'autotax-ai-order-verify',
      userId:found[1].userId,mst:found[1].mst,jobKey:found[0]},sender);
   })().then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,200)}));
   return true;
  }
  if(msg?.type==='autotax-ai-notice'){
   (async()=>{
    const tab=sender?.tab,uri=String(sender?.url||'');
    if(!Number.isInteger(tab?.id)||
       !/^https:\/\/seller-v3\.tendoo\.vn\/goods\/inventory\/import-book(?:[?#]|$)/.test(uri))
      return {ok:false};
    const key='autotax_ai_notice_tab_'+tab.id;
    const record=(await chrome.storage.session.get(key))[key];
    if(!record||Date.now()-Number(record.at)>120000)return {ok:false};
    const page=new URL(uri);
    const eligible=record.code==='TICKET_DELETED'&&
      !page.searchParams.get('id')||
      record.code==='ORDER_DELETED'&&(
       (page.searchParams.get('id')===String(record.poId)&&
        page.searchParams.get('po_code')===String(record.poCode))||
       (!page.searchParams.get('id')&&page.pathname==='/goods/inventory/import-book'))||
      record.code==='DRAFT_MISMATCH'&&
      page.searchParams.get('id')===String(record.poId)&&
      page.searchParams.get('po_code')===String(record.poCode);
    if(!eligible)return {ok:false};
    await chrome.storage.session.remove(key);
    return record.code==='ORDER_DELETED'?{ok:true,code:'ORDER_DELETED',poId:String(record.poId)}:
      record.code==='TICKET_DELETED'?{ok:true,code:'TICKET_DELETED'}:
      {ok:true,code:'DRAFT_MISMATCH',poId:String(record.poId),
       invoiceTotal:record.invoiceTotal,tendooTotal:record.tendooTotal};
   })().then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,120)}));
   return true;
  }
  if(msg?.type==='autotax-ai-context'){
   (async()=>{
    const tab=sender?.tab;
    const tabUrl=Number.isInteger(tab?.id)?String((await chrome.tabs.get(tab.id).catch(()=>null))?.url||''):'';
    const sourceUrl=String(sender.url||'');
    const currentUrl=sourceUrl.startsWith('https://seller-v3.tendoo.vn/')?sourceUrl:tabUrl;
    if(!Number.isInteger(tab?.id)||!currentUrl.startsWith('https://seller-v3.tendoo.vn/'))return {ok:false};
    const jobs=(await chrome.storage.local.get('autotax_ai_ticket_jobs_v1')).autotax_ai_ticket_jobs_v1||{};
    const ticketUrl=/^https:\/\/seller-v3\.tendoo\.vn\/ai-import-stock\/ticket\/(\d{1,14})(?:[?#]|$)/.exec(currentUrl);
    const isOrder=currentUrl.startsWith('https://seller-v3.tendoo.vn/goods/inventory/import-book');
    const orderRoute=isOrder?new URL(currentUrl):null;
    const found=Object.entries(jobs).find(([,x])=>x.tabId===tab.id&&(
      ticketUrl&&String(x.ticketId)===ticketUrl[1]||
      isOrder&&x.poId&&String(x.poId)===orderRoute.searchParams.get('id')&&
      String(x.poCode||'')===orderRoute.searchParams.get('po_code')))||
      (isOrder?Object.entries(jobs).find(([,x])=>x.poId&&
       String(x.poId)===orderRoute.searchParams.get('id')&&
       String(x.poCode||'')===orderRoute.searchParams.get('po_code')):null);
    const job=found?.[1];
    if(!job)return {ok:false};
    // Read-only UI context is bound to the exact tab/poId/poCode and AutoTax
    // login. Mutating supplier APIs still call assertVerifiedIdentity.
    const signed=(await chrome.storage.local.get('autotax_license_session_v1'))
      .autotax_license_session_v1?.user?.id;
    if(!signed||signed!==job.userId)return {ok:false,error:'Phiên AutoTax đã đổi.'};
    if(isOrder&&job.tabId!==tab.id){
     await globalThis.AutoTaxAiJournal.update(found[0],current=>
      current?.userId===signed&&current.poId===job.poId&&current.poCode===job.poCode?
       {...current,tabId:tab.id}:null);
    }
    return {ok:true,supplierName:String(job.sellerName||'').slice(0,160),poId:job.poId||'',
     poCode:String(job.poCode||'').slice(0,64),
     // Same account/store/order was verified above. NH needs the original
     // invoice VAT per line, not just the ticket view.
     invoiceLines:Array.isArray(job.invoiceLines)?job.invoiceLines.slice(0,250):[],
     invoiceTotal:Number.isSafeInteger(job.invoiceTotal)?job.invoiceTotal:null,
     invoiceCurrency:String(job.invoiceCurrency||''),
     sellerMst:String(job.sellerMst||''),
     jobState:String(job.state||''),
     invoiceDiscount:Number.isSafeInteger(job.invoiceDiscount)?job.invoiceDiscount:null};
   })().then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,160)}));
   return true;
  }
  if(msg?.type==='autotax-ai-stage'){
   (async()=>{
    // The page may only update an EXISTING job registered by the panel.
    // It cannot register itself or choose the invoice/business identity.
    const tab=sender?.tab;
    const tabUrl=Number.isInteger(tab?.id)?String((await chrome.tabs.get(tab.id).catch(()=>null))?.url||''):'';
    const sourceUrl=String(sender.url||'');
    // Prefer the current SPA address from the actual tab. sender.url can be
    // stale after React's history.pushState (particularly on NH completion).
    const currentUrl=tabUrl.startsWith('https://seller-v3.tendoo.vn/')?tabUrl:sourceUrl;
    if(!Number.isInteger(tab?.id)||!currentUrl.startsWith('https://seller-v3.tendoo.vn/'))
     return {ok:false};
    const key='autotax_ai_ticket_jobs_v1';
    const jobs=(await chrome.storage.local.get(key))[key]||{};
    const route=new URL(currentUrl),stage=String(msg.stage||'');
    const isNh=route.pathname==='/goods/inventory/import-book';
    const poId=isNh?route.searchParams.get('id')||'':'';
    const poCode=isNh?route.searchParams.get('po_code')||'':'';
    const nativeManual=['USER_DRAFT','USER_IMPORT','USER_CANCEL'].includes(stage);
    const capturedPo=String(msg.poId||''),capturedCode=String(msg.poCode||'');
    const routeChanged=nativeManual&&!poId&&
     /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(capturedPo)&&
     capturedCode.length>0&&capturedCode.length<=64;
    const ticket=/^\/ai-import-stock\/ticket\/(\d{1,14})\/?$/.exec(route.pathname)?.[1]||'';
    const activeUid=await currentAutoTaxAccountId();if(!activeUid)return {ok:false};
    const items=Object.entries(jobs).filter(([,x])=>x.userId===activeUid);
    // Critical regression in R14: picking the FIRST job bound to a tab can
    // attribute a manual 'Lưu nháp' to another invoice. Match exact PO first.
    let entry=nativeManual?
      (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(capturedPo)&&
       capturedCode.length>0&&capturedCode.length<=64?
       items.find(([,x])=>String(x.poId||'')===capturedPo&&
        String(x.poCode||'')===capturedCode&&x.state!=='CANCELLED'):null):
      isNh&&poId&&poCode?
       items.find(([,x])=>String(x.poId||'')===poId&&String(x.poCode||'')===poCode&&x.state!=='CANCELLED'):
       ticket?items.find(([,x])=>String(x.ticketId||'')===ticket&&x.state!=='CANCELLED'):null;
    // The extraction list has no ticket/PO route; only a single active upload
    // belonging to this exact tab may enter PENDING_TICKET.
    if(!entry&&stage==='PENDING_TICKET'&&route.pathname==='/ai-import-stock'){
     const pending=items.filter(([,x])=>x.tabId===tab.id&&x.state==='UPLOADING');
     if(pending.length===1)entry=pending[0];
    }
    // When a user created NH manually from a verified ticket, PO registration
    // may arrive from the page before the stored PO ID. Only accept a UNIQUE
    // ticket job from this tab (or its exact opener), never an arbitrary job.
    if(!entry&&isNh&&poId&&poCode&&stage==='ORDER_READY'){
      const candidates=items.filter(([,x])=>!x.poId&&x.ticketId&&
       ['TICKET_READY','LINKING_REQUIRED','TICKET_ALL_LINKED','CREATING_ORDER'].includes(x.state)&&
       (x.tabId===tab.id||Number.isInteger(tab.openerTabId)&&x.tabId===tab.openerTabId));
      if(candidates.length===1)entry=candidates[0];
    }
    if(!entry)return {ok:false,error:'Không ghép được đúng ticket/NH với hóa đơn AutoTax.'};
    const [id,job]=entry;
    if(job.userId!==await currentAutoTaxAccountId())return {ok:false,error:'Tài khoản AutoTax đã đổi.'};
    if(job.apiAttempt&&stage!=='USER_CANCEL')
      return {ok:false,error:'API nền đã giữ khóa phiếu NH, không ghi đè trạng thái.'};
    if(['CANCELLED','CANCEL_PENDING','CANCEL_UNVERIFIED','DELETE_PENDING','DELETE_UNVERIFIED','IMPORTED'].includes(job.state))
      return {ok:false,error:'Phiếu đã hủy/hoàn thành hoặc đang chờ xác minh hủy.'};
    // Any native NH click must belong to the EXACT visible purchase order;
    // the ticket/list route must never mark an unrelated job as saved/paid.
    if(['USER_DRAFT','USER_IMPORT','USER_CANCEL','AUTO_DRAFT','AUTO_IMPORT','AWAITING_CONFIRMATION'].includes(stage)&&
       !((isNh&&String(job.poId||'')===poId&&String(job.poCode||'')===poCode)||
         (routeChanged&&String(job.poId||'')===capturedPo&&String(job.poCode||'')===capturedCode)))return {ok:false};
    const change={tabId:tab.id,updatedAt:Date.now()};
    if(stage==='TICKET_READY'&&/^[0-9]{1,14}$/.test(String(msg.ticketId||''))&&
        String(job.ticketId||'')===String(msg.ticketId)&&job.state==='TICKET_READY'){
     // A ticket tab being revisited must never downgrade all-linked status.
     change.ticketId=String(msg.ticketId);change.state='TICKET_READY';
    }else if(stage==='LINKING_REQUIRED'&&job.ticketId&&
       ['TICKET_READY','LINKING_REQUIRED','TICKET_ALL_LINKED'].includes(job.state)){
     change.state='LINKING_REQUIRED';change.manualLinkRequired=true;
    }else if(stage==='TICKET_ALL_LINKED'&&job.ticketId&&
       ['TICKET_READY','LINKING_REQUIRED','TICKET_ALL_LINKED'].includes(job.state)){
     change.state='TICKET_ALL_LINKED';
    }else if(stage==='CREATING_ORDER'&&job.ticketId&&!job.poId&&
       ['TICKET_READY','LINKING_REQUIRED','TICKET_ALL_LINKED'].includes(job.state)){
     change.state='CREATING_ORDER';
    }else if(stage==='ORDER_READY'&&/^[a-f0-9-]{36}$/i.test(String(msg.poId||''))&&
      job.ticketId&&['TICKET_READY','LINKING_REQUIRED','TICKET_ALL_LINKED',
        'CREATING_ORDER','ORDER_READY','AWAITING_CONFIRMATION'].includes(job.state)&&
      (!job.poId||String(job.poId)===String(msg.poId))&&
      (!job.poCode||String(job.poCode)===String(msg.poCode))&&
      String(msg.poCode||'').length>0&&String(msg.poCode||'').length<=64){
     change.poId=String(msg.poId);change.poCode=String(msg.poCode||'');change.state='ORDER_READY';
    }else if(stage==='AWAITING_CONFIRMATION'&&job.poId&&
     ['ORDER_READY','AWAITING_CONFIRMATION'].includes(job.state)){
     change.state='AWAITING_CONFIRMATION';
    }else if(stage==='AUTO_DRAFT'&&job.poId&&
       Number.isSafeInteger(job.invoiceTotal)&&Number.isSafeInteger(Number(msg.tendooTotal))&&
       Number(msg.tendooTotal)!==job.invoiceTotal&&
       String(msg.poId||'')===String(job.poId)&&
       String(msg.poCode||'')===String(job.poCode)&&
       currentUrl.includes('/goods/inventory/import-book')){
     change.intent='DRAFT';change.state='AWAITING_CONFIRMATION';
     change.comparedTotal=Number(msg.tendooTotal);change.amountDifference=Number(msg.tendooTotal)-job.invoiceTotal;
    }else if(stage==='AUTO_IMPORT'&&job.poId&&
       Number.isSafeInteger(job.invoiceTotal)&&Number(msg.tendooTotal)===job.invoiceTotal&&
       String(msg.poId||'')===String(job.poId)&&
       String(msg.poCode||'')===String(job.poCode)&&
       currentUrl.includes('/goods/inventory/import-book')){
     change.intent='IMPORT';change.state='AWAITING_CONFIRMATION';change.amountDifference=0;
    }else if(stage==='USER_DRAFT'&&job.poId){
     change.intent='DRAFT';change.state=job.state==='DRAFT_SAVED'?'DRAFT_SAVED':'AWAITING_CONFIRMATION';
    }else if(stage==='USER_IMPORT'&&job.poId){
     // Preserve a confirmed draft until GET proves the new completed state.
     change.intent='IMPORT';change.state=job.state==='DRAFT_SAVED'?'DRAFT_SAVED':'AWAITING_CONFIRMATION';
    }else if(stage==='USER_CANCEL'&&job.poId){
     change.intent='CANCEL';change.state='CANCEL_UNVERIFIED';
    }else if(stage==='PENDING_TICKET'&&job.state==='UPLOADING')change.state='PENDING_TICKET';
    else return {ok:false};
    const {applied,job:update}=await globalThis.AutoTaxAiJournal.update(id,current=>
     current?.userId===job.userId&&current.state===job.state&&current.updatedAt===job.updatedAt&&
     current.poId===job.poId&&current.poCode===job.poCode&&current.ticketId===job.ticketId&&
     current.checkedAt===job.checkedAt&&current.apiAttempt?.stamp===job.apiAttempt?.stamp?
      {...current,...change}:null);
    if(!applied)return {ok:false,error:'Trạng thái phiếu đã đổi, hãy kiểm tra lại.'};
    if(nativeManual&&['USER_DRAFT','USER_IMPORT'].includes(stage)){
     // Native NH may close before the content script's delayed route-based
     // check. Re-read the bound PO independently from the authenticated API.
     const verify=()=>globalThis.AutoTaxTendooDirect.onAction({
      type:'autotax-ai-order-verify',jobKey:id,userId:job.userId,mst:job.mst
     },{url:chrome.runtime.getURL('index.html')}).catch(()=>null);
     for(const delay of [1700,4800,10500])setTimeout(verify,delay);
    }
    if(stage==='LINKING_REQUIRED')void chrome.tabs.update(tab.id,{active:true}).catch(()=>{});
    if(stage==='ORDER_READY'&&
       /^https:\/\/seller-v3\.tendoo\.vn\/goods\/inventory\/import-book/.test(String(currentUrl||''))&&
       new URL(currentUrl).searchParams.get('id')===update.poId&&
       new URL(currentUrl).searchParams.get('po_code')===update.poCode)
      void chrome.tabs.update(tab.id,{active:true}).catch(()=>{});
    return {ok:true};
   })().then(reply,error=>reply({ok:false,error:String(error?.message||error)}));
   return true;
  }
  if(msg?.type==='autotax-sync-web-auth-tabs'){
    syncOpenAutoTaxWebTabs().then(reply,()=>reply({ok:false}));
    return true;
  }
  if(msg?.type==='autotax-import-last-web-mst'){
    readLastWebMstCredential(msg.userId,msg.mst).then(reply,()=>reply({ok:false}));
    return true;
  }
  if(msg?.type==='autotax-import-web-mst-password'){
    readLastWebMstCredential(msg.userId,msg.mst).then(reply,()=>reply({ok:false}));
    return true;
  }
  if(msg?.type==='autotax-web-cache-owned-mst-password'){
    (async()=>{
      if(!String(sender?.url||'').startsWith('https://tracuuhoadon.top/'))return {ok:false};
      const uid=String(msg.userId||''),mst=String(msg.mst||'').replace(/\D/g,'');
      if(!/^[0-9a-f-]{36}$/i.test(uid)||!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst))
        return {ok:false};
      if(await currentAutoTaxAccountId()!==uid)return {ok:false};
      const result=await readLastWebMstCredential(uid,mst);
      if(!result?.ok||result.mst!==mst||!result.password)return {ok:false};
      if(await currentAutoTaxAccountId()!==uid)return {ok:false};
      // Store only as AES-GCM encrypted extension credential. Notify a running
      // Side Panel AFTER IndexedDB has committed so it can refill the same MST.
      await globalThis.DemoSecureStorage?.setItem('gdt:'+uid+':'+mst,result.password);
      void chrome.runtime.sendMessage({type:'autotax-owned-mst-password-ready',
       userId:uid,mst}).catch(()=>{});
      return {ok:true,mst};
    })().then(reply,()=>reply({ok:false}));
    return true;
  }
  if(msg?.type==='autotax-web-read-addon-mst-password'){
    (async()=>{
      if(!String(sender?.url||'').startsWith('https://tracuuhoadon.top/'))return {ok:false};
      const accountId=await currentAutoTaxAccountId();
      const mst=String(msg.mst||'').replace(/\D/g,'');
      if(!accountId||accountId!==String(msg.userId||'')||!/^(?:\d{10}|\d{12}|\d{13})$/.test(mst))return {ok:false};
      const password=await globalThis.DemoSecureStorage?.getItem('gdt:'+accountId+':'+mst);
      return {ok:true,mst,password:String(password||'').slice(0,256)};
    })().then(reply,()=>reply({ok:false}));
    return true;
  }
/* Public source adapter: Bách Khoa exposes a documented official invoice
 * lookup API, not a guessed PDF URL. Request carries only invoice identifiers;
 * verify returned PDF path and origin before reading bytes.
 */
async function issuerBachKhoaOriginal(record,accountId,ownerMst,sellerMst,series,invoiceNumber){
 const template=Number(String(record.templateCode||'').replace(/\D/g,''));
 const number=Number(String(invoiceNumber||'').replace(/\D/g,''));
 if(!Number.isSafeInteger(template)||!Number.isSafeInteger(number)||
    template<=0||number<=0||!series||!sellerMst)
  throw Error('Bách Khoa cần mẫu số/ký hiệu/số hóa đơn/MST bán thực từ dữ liệu nguồn.');
 const endpoint='https://hdbk.pmbk.vn/api/HoaDonDienTu/TraCuuBySoHoaDon';
 const response=await fetch(endpoint,{
  method:'POST',credentials:'include',redirect:'error',cache:'no-store',
  headers:{'Accept':'application/json','Content-Type':'application/json'},
  body:JSON.stringify({kyHieuMauSoHoaDon:template,kyHieuHoaDon:series,
   soHoaDon:number,maSoThue:sellerMst}),
  signal:AbortSignal.timeout(15000)
 });
 if(!response.ok)throw Error('Bách Khoa tra cứu: HTTP '+response.status);
 const payload=await response.json().catch(()=>null);
 const paths=new Set();
 const collectPaths=(root,seen=new WeakSet())=>{
  if(!root||typeof root!=='object'||seen.has(root))return;
  seen.add(root);
  for(const [key,value] of Object.entries(root)){
   if(/^path$/i.test(key)&&typeof value==='string'&&value.trim())paths.add(value.trim());
   if(typeof value==='object')collectPaths(value,seen);
  }
 };
 collectPaths(payload);
 const matches=new Set();
 for(const path of paths){
  try{
   const url=new URL(path,'https://hdbk.pmbk.vn/');
   if(url.origin==='https://hdbk.pmbk.vn'&&!url.username&&!url.password&&
      decodeURIComponent(url.pathname).toLowerCase().includes(series.toLowerCase()))matches.add(url.href);
  }catch{/* Ignore invalid paths supplied alongside the invoice. */}
 }
 if(matches.size!==1)throw Error('Bách Khoa chưa trả một đường dẫn PDF khớp ký hiệu hóa đơn.');
 const [pdfUrl]=matches;
 const pdf=await fetchIssuerPdf(pdfUrl,false,true,{
  number:invoiceNumber,series,sellerTaxCode:sellerMst,
  providerInvoiceId:record.providerInvoiceId,lookupCode:record.code
 });
 if(accountId!==await currentAutoTaxAccountId())throw Error('Tài khoản AutoTax đã thay đổi.');
 await cacheIssuerPdf({accountId,ownerMst,sellerMst,invoiceNumber,series},pdf);
 return {...pdf,providerId:'bachkhoa',sourceUrl:pdfUrl};
}
  if(msg?.type==='issuer-reference-direct'){
    (async()=>{
      // The same registry/direct engine is available to the signed-in Web.
      // Never trust a browser-supplied account ID or arbitrary origin.
      const source=String(sender?.url||'');
      const isSidePanel=source.startsWith(chrome.runtime.getURL('index.html'));
      let isFirstPartyWeb=false;
      try{const u=new URL(source);isFirstPartyWeb=u.protocol==='https:'&&
        u.origin==='https://tracuuhoadon.top'}catch{}
      if(!isSidePanel&&!isFirstPartyWeb)
        throw Error('Nguồn yêu cầu PDF không thuộc AutoTax.');
      const accountId=await currentAutoTaxAccountId();
      if(!accountId||(isFirstPartyWeb&&String(msg.accountId||'')!==accountId))
        throw Error('Tài khoản Web và Add-on không trùng nhau.');
      const ownerMst=String(msg.ownerMst||'').replace(/\D/g,'');
      const sellerMst=String(msg.sellerMst||'').replace(/\D/g,'');
      const invoiceNumber=String(msg.invoiceNumber||'').trim().slice(0,40);
      const series=String(msg.series||'').slice(0,60);
      if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
         !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||
         !invoiceNumber)throw Error('Thiếu MST/số hóa đơn để nhận PDF đúng chứng từ.');
      const record={
        sellerMst,buyerMst:msg.buyerMst,invoiceNumber,series,
        code:String(msg.code||'').slice(0,300),
        link:String(msg.link||'').slice(0,2048),
        ngcnhat:String(msg.ngcnhat||'').slice(0,120),
        msttcgp:String(msg.msttcgp||'').slice(0,20),
        templateCode:String(msg.templateCode||'').slice(0,80),
        providerId:String(msg.providerId||'').slice(0,60),
        providerName:String(msg.providerName||'').slice(0,120),
        providerInvoiceId:String(msg.providerInvoiceId||'').slice(0,180),
        documentId:String(msg.documentId||'').slice(0,160),
        qrCode:String(msg.qrCode||'').slice(0,750)
      };
      const scope={accountId,ownerMst,sellerMst,series,invoiceNumber};
      const hit=await globalThis.AutoTaxIssuerPdfCache.get(scope).catch(()=>null);
      if(hit){
        if(accountId!==await currentAutoTaxAccountId())throw Error('Tài khoản AutoTax đã thay đổi.');
        return {ok:true,...hit,origin:hit.provider,cached:true};
      }
      const normalized=issuerReferenceInvoice(record);
      const provider=normalized.provider;
      // Only request an official direct URL generated or verified by the
      // supplied provider registry. Never brute-force an arbitrary endpoint.
      let direct=String(provider?.directPdfUrl||'');
      if(!direct&&record.link){
        try{direct=issuerPdfURL(record.link).href}catch{/* An approved portal isn't a file URL. */}
      }
      if(!direct&&provider?.id==='bachkhoa')
        return issuerBachKhoaOriginal(record,accountId,ownerMst,sellerMst,
          series,invoiceNumber);
      if(!direct&&provider?.id==='misa'&&normalized.lookupCode&&
         /^[A-Z0-9_-]{6,64}$/i.test(normalized.lookupCode))
        direct='https://www.meinvoice.vn/tra-cuu/DownloadHandler.ashx?Type=pdf&Code='+
          encodeURIComponent(normalized.lookupCode);
      if(!direct)return {ok:false,needsPortal:true,providerId:provider?.id||'unknown',
        providerName:provider?.name||'',lookupUrl:provider?.lookupUrl||record.link||'',
        error:'Nhà phát hành cần xác thực trên cổng chính thức hoặc chưa có endpoint PDF đã chứng thực.'};
      const url=lookupURL(direct);
      if(url.href.length>2048)throw Error('Đường dẫn tải PDF quá dài.');
      // Missing supplier CAPTCHA is a normal failure, not license denial.
      let pdf;
      try{
       pdf=await fetchIssuerPdf(url.href,false,true,issuerArchiveIdentity({
        ...record,code:normalized.lookupCode,providerInvoiceId:normalized.providerInvoiceId
       }));
      }catch(sourceError){
        // Only verified PDF bytes may enter PDF.zip. The Chrome Downloads
        // API returns an ID, not the saved PDF content. Never launch a
        // secondary loose PDF from the batch export.
        const isMisa=provider?.id==='misa'&&
         /^[A-Z0-9_-]{6,64}$/i.test(normalized.lookupCode||'');
        if(!isMisa)throw sourceError;
        const expected=issuerArchiveIdentity({...record,
         code:normalized.lookupCode,
         providerInvoiceId:normalized.providerInvoiceId});
        pdf=await fetchMisaSameOriginPdfBytes(normalized.lookupCode,sellerMst);
        if(!pdf)pdf=await fetchMisaDocumentedPdfBytes(normalized.lookupCode,expected);
        if(!pdf)throw Error(
         'MISA chưa trả byte PDF nguồn cho ZIP; không tải thêm PDF gốc rời. '+
         'Chỉ dùng PDF dựng AutoTax trong ZIP.');
      }
      if(accountId!==await currentAutoTaxAccountId())throw Error('Tài khoản AutoTax đã thay đổi.');
      const cached=await cacheIssuerPdf(scope,pdf);
      return {...pdf,providerId:provider?.id||'unknown',cached,
        lookupUrl:provider?.lookupUrl||record.link||''};
    })().then(reply,error=>reply({ok:false,needsPortal:true,
      error:String(error?.message||error).slice(0,260)}));
    return true;
  }
  if(msg?.type==='issuer-addon-retrieve'){
    (async()=>{
      if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('index.html')))
        throw Error('Chỉ Side Panel AutoTax được đọc PDF nguồn này.');
      const accountId=await currentAutoTaxAccountId();
      if(!accountId)throw Error('Cần đăng nhập AutoTax để nhận PDF.');
      const hit=await globalThis.AutoTaxIssuerPdfCache.get({
        accountId,ownerMst:msg.ownerMst,sellerMst:msg.sellerMst,
        series:msg.series,invoiceNumber:msg.invoiceNumber
      });
      return hit?{ok:true,found:true,...hit}:{ok:true,found:false};
    })().then(reply,e=>reply({ok:false,error:e.message||String(e)}));
    return true;
  }
  // Authorized, fixed-origin MISA DownloadHandler lookup from AutoTax Web.
  // The code is present in source invoice metadata; no CAPTCHA bypass,
  // arbitrary URL fetch or provider-cookie forwarding is performed.
  if(msg?.type==='issuer-web-misa-pdf'){
    (async()=>{
      if(!String(sender?.url||'').startsWith('https://tracuuhoadon.top/'))
        throw Error('Chỉ Web AutoTax được yêu cầu tải PDF.');
      const accountId=await currentAutoTaxAccountId();
      if(!accountId||accountId!==String(msg.accountId||''))
        throw Error('Tài khoản Web/Add-on không khớp.');
      const code=String(msg.code||'').trim();
      const ownerMst=String(msg.ownerMst||'').replace(/\D/g,'');
      const sellerMst=String(msg.sellerMst||'').replace(/\D/g,'');
      const series=String(msg.series||'').slice(0,60);
      const invoiceNumber=String(msg.invoiceNumber||'').slice(0,40);
      if(!/^[A-Z0-9_-]{6,64}$/i.test(code)||
         !/^(?:\d{10}|\d{12}|\d{13})$/.test(ownerMst)||
         !/^(?:\d{10}|\d{12}|\d{13})$/.test(sellerMst)||
         !invoiceNumber)throw Error('Thiếu định danh hóa đơn MISA.');
      const target='https://www.meinvoice.vn/tra-cuu/DownloadHandler.ashx?Type=pdf&Code='+
        encodeURIComponent(code);
      const pdf=await fetchIssuerPdf(target,false,false,{sellerTaxCode:sellerMst,series,number:invoiceNumber,lookupCode:code});
      // Store bytes only in account-scoped extension IndexedDB for preview.
      await cacheIssuerPdf({accountId,ownerMst,sellerMst,series,invoiceNumber},pdf);
      return pdf;
    })().then(reply,error=>reply({ok:false,error:error.message||String(error)}));
    return true;
  }
  if(msg?.type==='issuer-web-ping'){
    const ok=String(sender?.url||'').startsWith('https://tracuuhoadon.top/');
    if(!ok)return reply({ok:false}),false;
    currentAutoTaxAccountId().then(accountId=>reply({ok:!!accountId,accountId}),()=>reply({ok:false}));
    return true;
  }
  if(msg?.type==='issuer-web-retrieve'){
    (async()=>{
      if(!String(sender?.url||'').startsWith('https://tracuuhoadon.top/'))
        throw Error('Yêu cầu PDF không đến từ AutoTax Web.');
      const accountId=await currentAutoTaxAccountId();
      if(!accountId||accountId!==String(msg.accountId||''))
        throw Error('Tài khoản Web và Add-on không trùng nhau.');
      const hit=await globalThis.AutoTaxIssuerPdfCache.get({
        accountId,ownerMst:msg.ownerMst,sellerMst:msg.sellerMst,
        series:msg.series,invoiceNumber:msg.invoiceNumber
      });
      return hit?{ok:true,found:true,...hit}:{ok:true,found:false};
    })().then(reply,e=>reply({ok:false,error:e.message||String(e)}));
    return true;
  }
  if(msg?.type==='autotax-demo-web-list'||msg?.type==='autotax-demo-web-open'){
    (async()=>{
      if(!String(sender?.url||'').startsWith('https://tracuuhoadon.top/demo/'))
        throw Error('Chỉ trang /demo/ của AutoTax được dùng chức năng này.');
      const queue=(await chrome.storage.session.get('autotax_demo_tendoo_queue'))
        .autotax_demo_tendoo_queue;
      const login=(await chrome.storage.local.get('autotax_license_session_v1'))
        .autotax_license_session_v1;
      if(!queue||queue.platform!=='tendoo'||!queue.invoices?.length||
         queue.userId!==login?.user?.id||
         Date.now()-Number(queue.createdAt)>2*60*60*1000)
        throw Error('Chưa có phiên nhập hàng đã khớp SKU. Hãy quét từ Add-on demo.');
      if(msg.type==='autotax-demo-web-list')
        return {ok:true,mst:queue.mst,createdAt:queue.createdAt,
          invoices:queue.invoices.map(x=>({
           key:x.row.key,invoiceNo:x.row.shdon,series:x.row.khhdon,
           seller:x.row.nbten,sellerMst:x.row.nbmst,date:x.row.tdlap,
           count:x.lines?.length||0
          }))};
      const key=String(msg.invoiceKey||'');
      if(!queue.invoices.some(x=>x.row.key===key))
        throw Error('Hóa đơn không có trong phiên đã duyệt.');
      const url=chrome.runtime.getURL('tendoo-demo.html')+'?auto='+encodeURIComponent(key);
      const tab=await chrome.tabs.create({url,active:true});
      return {ok:true,tabId:tab.id};
    })().then(reply,error=>reply({ok:false,error:error.message}));
    return true;
  }
  if(msg?.type==='autotax-demo-tendoo-bootstrap'){
    (async()=>{
      const from=String(sender?.url||'');
      if(!from.startsWith('https://seller-v3.tendoo.vn/goods/inventory/import-book'))
        throw Error('Chỉ trang nhập kho Tendoo mới nhận phiên AutoTax.');
      const tabId=sender?.tab?.id;
      if(!Number.isInteger(tabId))throw Error('Không xác định được tab Tendoo.');
      const binding=(await chrome.storage.session.get('autotax_demo_tendoo_tab_'+tabId))
        ['autotax_demo_tendoo_tab_'+tabId];
      if(!binding||Date.now()-Number(binding.createdAt)>15*60*1000)
        throw Error('Chưa có phiên nhập hàng được mở từ Add-on.');
      const login=(await chrome.storage.local.get('autotax_license_session_v1'))
        .autotax_license_session_v1;
      if(!login?.user?.id||login.user.id!==binding.userId)
        throw Error('Tài khoản AutoTax đã thay đổi.');
      return {ok:true,token:binding.token,invoiceKey:binding.invoiceKey};
    })().then(reply,error=>reply({ok:false,error:error.message}));
    return true;
  }
  if(msg?.type==='autotax-demo-tendoo-progress'){
    (async()=>{
      const from=String(sender?.url||'');
      if(!from.startsWith('https://seller-v3.tendoo.vn/goods/inventory/import-book'))return {ok:false};
      const tabId=sender?.tab?.id;
      if(!Number.isInteger(tabId))return {ok:false};
      const binding=(await chrome.storage.session.get('autotax_demo_tendoo_tab_'+tabId))
        ['autotax_demo_tendoo_tab_'+tabId];
      if(!binding||binding.token!==msg.token)return {ok:false};
      const message=String(msg.text||'').slice(0,450);
      await chrome.runtime.sendMessage({type:'autotax-demo-tendoo-progress-panel',
        tabId,invoiceKey:binding.invoiceKey,text:message,error:!!msg.error}).catch(()=>{});
      return {ok:true};
    })().then(reply,error=>reply({ok:false,error:error.message}));
    return true;
  }
  if(msg?.type==='autotax-demo-tendoo-consume'){
    (async()=>{
      const from=String(sender?.url||'');
      if(!from.startsWith('https://seller-v3.tendoo.vn/goods/inventory/import-book'))
        throw Error('Chỉ trang nhập kho Tendoo được nhận file Excel.');
      const tabId=sender?.tab?.id;
      if(!Number.isInteger(tabId))throw Error('Không xác định được tab đang nhập hàng.');
      const binding=(await chrome.storage.session.get('autotax_demo_tendoo_tab_'+tabId))
        ['autotax_demo_tendoo_tab_'+tabId];
      const token=String(msg.token||'');
      if(!/^[0-9a-f-]{36}$/i.test(token)||binding?.token!==token)
        throw Error('Phiên nhập không thuộc tab Tendoo đang mở từ AutoTax.');
      const key='autotax_demo_tendoo_pending_'+token;
      const payload=(await chrome.storage.session.get(key))[key];
      if(!payload||payload.token!==token||Date.now()-Number(payload.createdAt)>15*60*1000)
        throw Error('Phiên nhập kho đã hết hạn; chọn lại hóa đơn tại AutoTax.');
      if(!Array.isArray(payload.bytes)||payload.bytes.length>5*1024*1024||
        !/\.xlsx$/i.test(payload.filename||''))
        throw Error('Dữ liệu Excel không hợp lệ.');
      const login=(await chrome.storage.local.get('autotax_license_session_v1'))
        .autotax_license_session_v1;
      if(!login?.user?.id||login.user.id!==payload.userId)
        throw Error('Tài khoản AutoTax đã thay đổi.');
      // Keep the temporary XLSX in session until the tab closes. Tendoo can
      // reload when opening its create/import dialogs; a one-time consume
      // would otherwise lose the file before the upload control appears.
      return {ok:true,filename:payload.filename,bytes:payload.bytes};
    })().then(reply,error=>reply({ok:false,error:error.message}));
    return true;
  }
  if(msg?.type==='issuer-queue-add'){
    issuerAdd(msg,sender).then(reply,e=>reply({ok:false,error:e.message}));
    return true;
  }
  if(msg?.type==='issuer-queue-count'){
    Promise.all([issuerQueue(),currentAutoTaxAccountId()]).then(([a,accountId])=>reply({ok:true,
      count:a.filter(x=>x.accountId===accountId&&x.ownerMst===String(msg.ownerMst||'').replace(/\D/g,'')).length}),
      e=>reply({ok:false,error:e.message}));
    return true;
  }
  if(msg?.type==='issuer-open-next'){
    if(!sender?.url?.startsWith(chrome.runtime.getURL('index.html')))
      return reply({ok:false,error:'Chỉ Add-on mới mở phiên tra cứu.'}),false;
    issuerOpenNext(msg.ownerMst).then(reply,e=>reply({ok:false,error:e.message}));
    return true;
  }
  if(msg?.type==='issuer-assist-state'){
    issuerSession(sender).then(item=>reply({ok:true,invoice:item.invoice,
      code:item.code,sellerMst:item.sellerMst,buyerMst:item.buyerMst,
      invoiceNumber:item.invoiceNumber,series:item.series,
   providerId:item.providerId,providerName:item.providerName,
   providerInvoiceId:item.providerInvoiceId,ngcnhat:item.ngcnhat,
   templateCode:item.templateCode,date:item.date,
   buyerMst:item.buyerMst,ngcnhat:item.ngcnhat,msttcgp:item.msttcgp,
   // A direct route is trusted only after registry matching + exact origin.
   directPdfUrl:(()=>{
    try{
     const p=issuerReferenceInvoice(item).provider;
     const url=p?.directPdfUrl;
     if(!url)return '';
     const u=lookupURL(url),initial=lookupURL(item.link);
     return issuerGroup(u.hostname)===issuerGroup(initial.hostname)?u.href:'';
    }catch{return ''}
   })()}),
      e=>reply({ok:false,error:e.message}));
    return true;
  }
  if(msg?.type==='issuer-assist-download'){
    issuerDownloadFromPage(msg,sender).then(reply,e=>reply({ok:false,error:e.message}));
    return true;
  }
  if(msg?.type==='issuer-assist-watch-download'){
    issuerSession(sender).then(armIssuerDownload).then(reply,e=>reply({ok:false,error:e.message}));
    return true;
  }
  if(msg?.type==='issuer-assist-bytes'){
    issuerAcceptPagePdf(msg,sender).then(reply,e=>reply({ok:false,error:e.message}));
    return true;
  }
  if(msg?.type==='issuer-web-open-portal'){
    issuerOpenFromWeb(msg,sender).then(reply,e=>reply({ok:false,error:e.message}));
    return true;
  }


  if(msg?.type==='stock-tab-allocate-products'){
    (async()=>{
      const tabId=msg.portalTabId,requestId=String(msg.requestId||'');
      if(!Number.isInteger(tabId)||!/^tendoo-map-[a-zA-Z0-9.-]+$/.test(requestId))
        throw Error('Phiên liên kết không hợp lệ.');
      if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('tendoo-match.html')))
        throw Error('Chỉ trang liên kết AutoTax được tạo sản phẩm.');
      const key='autotax-tendoo-request-'+requestId;
      const payload=(await chrome.storage.session.get(key))[key];
      if(!payload||payload.portalTabId!==tabId||payload.platform!=='tendoo')
        throw Error('Không có phiên Tendoo hợp lệ.');
      let response=null;
      try{response=await chrome.runtime.sendMessage({type:'demo-native-allocate-spn',requestId})}catch{}
      const source=new Set(payload.names.map(x=>x.key));
      const valid=response?.ok&&Array.isArray(response.entries)&&
        response.entries.length===payload.names.length&&
        !response.entries.some(x=>!source.has(x.key)||!String(x.code||'').trim());
      if(valid)return response;
      // Side Panel can be suspended while the separate product-link tab stays open.
      // Allocate a local continuous SPN fallback so the creation file remains downloadable.
      const entries=payload.names.map(x=>({...x}));
      const need=entries.filter(x=>!String(x.code||'').trim()).length;
      if(need){
        const user=String(payload.userId||'anonymous').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80)||'anonymous';
        const mst=String(payload.mst||'global').replace(/\D/g,'')||'global';
        const counterKey='autotax_spn_counter_v123a_'+user+'_'+mst;
        const saved=await chrome.storage.local.get(counterKey);
        let next=Math.max(1,Number(saved[counterKey]||1)||1);
        for(const item of entries)if(!String(item.code||'').trim())
          item.code='SPN'+String(next++).padStart(4,'0');
        await chrome.storage.local.set({[counterKey]:next});
      }
      if(entries.some(x=>!source.has(x.key)||!String(x.code||'').trim()))
        throw Error('Dữ liệu cấp mã sản phẩm không hợp lệ.');
      return {ok:true,entries,fallback:true};
    })().then(reply,error=>reply({ok:false,error:error.message}));
    return true;
  }
  if(msg.type==='stock-tab-update-catalog'){
   (async()=>{
    const tabId=msg.portalTabId,requestId=String(msg.requestId||'');
    if(!Number.isInteger(tabId)||!/^tendoo-map-[a-zA-Z0-9.-]+$/.test(requestId))
     throw Error('Phiên ánh xạ không hợp lệ.');
    if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('tendoo-match.html')))
     throw Error('Chỉ trang ánh xạ AutoTax được cập nhật SKU.');
    const key='autotax-tendoo-request-'+requestId;
    const payload=(await chrome.storage.session.get(key))[key];
    if(!payload||payload.portalTabId!==tabId)throw Error('Phiên ánh xạ hết hạn.');
    if(!Array.isArray(msg.products)||!msg.products.length||msg.products.length>25000||
       msg.products.some(x=>!x||typeof x.sku!=='string'||typeof x.name!=='string')||
       JSON.stringify(msg.products).length>7500000)
     throw Error('Danh mục SKU không hợp lệ hoặc quá lớn.');
    const name=String(msg.filename||'').slice(0,180);
    const result=await chrome.runtime.sendMessage({
     type:'demo-native-stock-catalog',requestId,filename:name,products:msg.products
    });
    if(!result?.ok)throw Error(result?.error||'Side Panel chưa nhận danh mục.');
    payload.products=msg.products;
    await chrome.storage.session.set({[key]:payload});
    return {ok:true,count:msg.products.length};
   })().then(reply,error=>reply({ok:false,error:error.message}));
   return true;
  }
  if (msg.type === 'stock-tab-mapping') {
    (async()=>{
      const tabId=msg.portalTabId,requestId=String(msg.requestId||'');
      if(!Number.isInteger(tabId)||!/^tendoo-map-[a-zA-Z0-9.-]+$/.test(requestId))
        throw Error('Phiên liên kết không hợp lệ.');
      const key='autotax-tendoo-request-'+requestId;
      const payload=(await chrome.storage.session.get(key))[key];
      if(!payload||payload.portalTabId!==tabId)
        throw Error('Phiên liên kết đã hết hạn hoặc trang Thuế đã thay đổi.');
      const validKeys=new Set(payload.names.map(n=>n.key));
      const validCodes=new Set(payload.products.map(p=>p.sku));
      for(const [name,sku] of Object.entries(msg.mapping||{})){
        if(!validKeys.has(name)||!validCodes.has(sku))
          throw Error('Tên sản phẩm hoặc mã SKU không hợp lệ.');
      }
      if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('tendoo-match.html')))
        throw Error('Chỉ trang liên kết của tiện ích được phép gửi dữ liệu.');
      // Forward from the separate SKU mapping tab to the native Side Panel.
      const result=await chrome.runtime.sendMessage({
        type:'demo-native-mapping',requestId,mapping:msg.mapping||{}
      });
      if(!result?.ok)throw Error('Chưa có tác vụ nhập kho đang chờ trong Add-on.');
      await chrome.storage.session.remove(key);
      return {ok:true};
    })().then(reply,e=>reply({ok:false,error:e.message}));
    return true;
  }
  if (msg.type === 'fetch-issuer-pdf') {
    if(!String(sender?.url||'').startsWith(chrome.runtime.getURL('index.html')))
      return reply({ok:false,error:'Chỉ Add-on AutoTax được tải PDF nguồn này.'}),false;
    fetchIssuerPdf(msg.url).then(reply,e=>reply({ok:false,error:e.message||String(e)}));
    return true;
  }
  if (msg.type === 'download') {
    // Always hand Chrome an explicit safe filename. This prevents data/blob
    // downloads from falling back to the browser's generic "download" name.
    const rawName=String(msg.filename||'').replace(/\\/g,'/').replace(/^\/+|\/+$/g,'');
    if(!rawName){reply({error:'Bộ xuất chưa cung cấp tên tệp. Tác vụ bị dừng để tránh tạo file taixuong.'});return true;}
    const safeName=rawName
      .split('/').filter(Boolean).map(part=>part.replace(/[<>:"|?*\x00-\x1f]/g,'_').slice(0,120)).join('/');
    // Tải lại cùng hóa đơn thì ghi đè, không sinh file trùng.
    chrome.downloads.download({ url: msg.url, filename: safeName, conflictAction: 'overwrite', saveAs: false })
      // Chrome owns this download after it is queued. Never block the invoice
      // export for up to ten minutes waiting for the final onChanged event.
      .then(id=>reply({id,accepted:true,complete:false}))
      .catch(e=>reply({error:e.message}));
    return true;
  }
});



// TEST25 BRIDGE1: repair missing Web -> Add-on direct and content-script
// channels. Origin restricted at manifest AND at the background boundary.
const AUTOTAX_WEB_BRIDGE_ORIGIN='https://tracuuhoadon.top';
function autotaxWebBridgeSender(sender){
 try{return new URL(String(sender?.url||sender?.origin||'')).origin===AUTOTAX_WEB_BRIDGE_ORIGIN}
 catch{return false}
}
function autotaxWebBridgeScope(msg){
 const read=s=>String(s||'').replace(/\D/g,'');
 return {accountId:String(msg?.accountId||''),ownerMst:read(msg?.ownerMst),
   sellerMst:read(msg?.sellerMst),buyerMst:read(msg?.buyerMst),
   series:String(msg?.series||'').trim().slice(0,60),
   invoiceNumber:String(msg?.invoiceNumber||'').trim().slice(0,40),
   code:String(msg?.code||'').slice(0,300),
   secretCode:String(msg?.secretCode||'').slice(0,150),
   link:String(msg?.link||'').slice(0,2048),
   providerId:String(msg?.providerId||'').slice(0,60),
   providerName:String(msg?.providerName||'').slice(0,120),
   providerInvoiceId:String(msg?.providerInvoiceId||'').slice(0,180),
   documentId:String(msg?.documentId||'').slice(0,160),
   qrCode:String(msg?.qrCode||'').slice(0,750),
   templateCode:String(msg?.templateCode||'').slice(0,80),
   date:String(msg?.date||'').slice(0,40),
   ngcnhat:String(msg?.ngcnhat||'').slice(0,120),
   msttcgp:read(msg?.msttcgp).slice(0,20)};
}
async function autotaxWebBridgeCheck(msg){
 const scope=autotaxWebBridgeScope(msg);
 if(!/^[0-9a-f-]{36}$/i.test(scope.accountId)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(scope.ownerMst)||
    !/^(?:\d{10}|\d{12}|\d{13})$/.test(scope.sellerMst)||
    !scope.series||!scope.invoiceNumber)
  throw Error('Chưa đủ tài khoản/MST/ký hiệu/số hóa đơn.');
 const current=await currentAutoTaxAccountId();
 if(scope.accountId!==current)throw Error('Web và Add-on chưa đăng nhập cùng tài khoản AutoTax.');
 return scope;
}
async function autotaxWebBridgeQueue(msg){
 const scope=await autotaxWebBridgeCheck(msg);
 const item={...scope,invoice:scope.series+'_'+scope.invoiceNumber};
 // issuerAdd contains official provider allowlisting and account-scoped cache.
 const result=await issuerAdd(item,{url:chrome.runtime.getURL('index.html')});
 await chrome.storage.session.set({autotax_issuer_web_launch_v1:{
   accountId:scope.accountId,ownerMst:scope.ownerMst,
   key:result.key,createdAt:Date.now()}});
 void chrome.runtime.sendMessage({type:'autotax-issuer-web-queued',
   ownerMst:scope.ownerMst,key:result.key}).catch(()=>{});
 return result;
}
function autotaxWebBridgeOpen(msg,sender,reply){
 let opened;
 try{
  opened=Number.isInteger(sender?.tab?.id)&&chrome.sidePanel?.open?
   chrome.sidePanel.open({tabId:sender.tab.id}):Promise.reject(Error('Không hỗ trợ Side Panel'));
 }catch(error){opened=Promise.reject(error)}
 // A user click should open a real Add-on UI even if Chrome sidePanel
 // rejects activation. NEVER open the invoice document viewer here.
 void Promise.resolve(opened)
  .then(()=>({ui:'sidepanel'}))
  .catch(async()=>{const tab=await chrome.tabs.create({
   url:chrome.runtime.getURL('index.html'),active:true});
   return {ui:'addon-tab',tabId:tab.id};})
  .then(async openedUi=>{
   try{const result=await autotaxWebBridgeQueue(msg);
    return {...openedUi,ok:true,opened:true,queued:!!result?.ok};}
   catch(error){return {...openedUi,ok:true,opened:true,queued:false,
    warning:String(error?.message||error).slice(0,220)};}
  }).then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,220)}));
 return true;
}
chrome.runtime.onMessageExternal.addListener((msg,sender,reply)=>{
 if(!autotaxWebBridgeSender(sender))return false;
 const type=String(msg?.type||'');
 if(!type.startsWith('autotax-issuer-external-'))return false;
 if(type==='autotax-issuer-external-ping'){
  currentAutoTaxAccountId().then(accountId=>
   reply({ok:true,installed:true,authenticated:!!accountId,accountId:accountId||''}),
   ()=>reply({ok:true,installed:true,authenticated:false}));
  return true;
 }
 if(type==='autotax-issuer-external-panel')
  return autotaxWebBridgeOpen(msg,sender,reply);
 if(type==='autotax-issuer-external-queue'){
  autotaxWebBridgeQueue(msg).then(reply,error=>
   reply({ok:false,error:String(error?.message||error).slice(0,220)}));
  return true;
 }
 if(type==='autotax-issuer-external-get'){
  (async()=>{
   const scope=await autotaxWebBridgeCheck(msg);
   const record=await globalThis.AutoTaxIssuerPdfCache.get({
    accountId:scope.accountId,ownerMst:scope.ownerMst,
    sellerMst:scope.sellerMst,series:scope.series,
    invoiceNumber:scope.invoiceNumber,
    lookupCode:String(msg.lookupCode||msg.code||'').slice(0,150),
    providerId:String(msg.providerId||'').slice(0,60)});
   return record?{ok:true,found:true,...record}:{ok:true,found:false};
  })().then(reply,error=>reply({ok:false,error:String(error?.message||error).slice(0,220)}));
  return true;
 }
 return false;
});
// Older Chrome sites rely on first-party content-script postMessage bridge.
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(!autotaxWebBridgeSender(sender))return false;
 if(msg?.type==='autotax-issuer-web-open-sidepanel')
  return autotaxWebBridgeOpen(msg,sender,reply);
 if(msg?.type==='issuer-web-queue-invoice'){
  autotaxWebBridgeQueue(msg).then(reply,error=>
   reply({ok:false,error:String(error?.message||error).slice(0,220)}));
  return true;
 }
 return false;
});
