/* The portal download button reads the current release URL from Supabase.
   Upload automation must update addon_public_settings.extension_download_url when a new ZIP is published. */
(()=>{
'use strict';
const buttons=['extensionDownloadBtn','extensionHeaderDownloadBtn'].map(id=>document.getElementById(id)).filter(Boolean);
if(!buttons.length||!window.supabase)return;
const client=window.AutoTaxSharedClient||window.supabase.createClient('https://lggtdlxztweyyzdcjkbg.supabase.co','sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn');
// A release link is not a live entitlement. Focus/hover refreshes remain immediate
// when the 15-minute TTL has elapsed, reducing idle Supabase reads.
function disableLink(message='Bộ cài Chrome mới đang được ký và kiểm thử'){
 for(const button of buttons){
  button.removeAttribute('href');
  button.setAttribute('aria-disabled','true');
  button.title=message;
  button.textContent='Đang cập nhật Extension Chrome';
 }
}
disableLink();
const CHECK_INTERVAL_MS=15*60*1000;
let lastCheck=0,requestInFlight=null;
function updateLink(){
 if(requestInFlight)return requestInFlight;
 if(Date.now()-lastCheck<CHECK_INTERVAL_MS)return Promise.resolve();
 lastCheck=Date.now();
 requestInFlight=(async()=>{
 try{
  const {data,error}=await client.from('addon_public_settings').select('value').eq('setting_key','extension_download_url').maybeSingle();
  if(error)throw error;
  const url=String(data?.value||'').trim();
  const parsed=new URL(url);
  if(parsed.protocol!=='https:'||parsed.hostname!=='drive.google.com'||
     !/^\\/file\\/d\\/[A-Za-z0-9_-]+\\//.test(parsed.pathname))
   throw Error('Invalid approved Drive release link');
  for(const button of buttons){
   button.href=parsed.href;
   button.removeAttribute('aria-disabled');
   button.textContent='Tải Extension Chrome';
   button.title='Tải gói Extension AutoTax mới nhất từ '+parsed.hostname;
  }
 }catch(e){disableLink();console.warn('AutoTax: chưa có liên kết Extension đã xác minh',e.message)}
 finally{requestInFlight=null}
 })();
 return requestInFlight;
}
window.AutoTaxExtensionLatest=Object.freeze({refresh:updateLink});
void updateLink();
window.addEventListener('focus',()=>void updateLink());
for(const button of buttons)button.addEventListener('pointerenter',()=>void updateLink());
// Keep an already-open account page in sync after an automated Drive release.
setInterval(()=>{if(!document.hidden)void updateLink()},CHECK_INTERVAL_MS);
})();