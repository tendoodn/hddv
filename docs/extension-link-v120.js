/* AutoTax V1.2.0 — all public Extension download buttons resolve the same
 * verified latest ZIP setting, regardless of the last deployed HTML cache. */
(()=>{'use strict';
 const ENDPOINT='https://lggtdlxztweyyzdcjkbg.supabase.co/rest/v1/addon_public_settings?select=value&setting_key=eq.extension_download_url';
 const APIKEY='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
 const localSelector='#extensionHeaderDownloadBtn,#extensionDownloadBtn,[data-autotax-extension-latest]';
 function disableLink(){
  for(const el of document.querySelectorAll(localSelector)){
   el.removeAttribute('href');
   el.setAttribute('aria-disabled','true');
   el.title='Bộ cài Chrome mới đang được ký và kiểm thử';
   el.textContent='Đang cập nhật Extension Chrome';
  }
 }
 disableLink();
 async function refresh(){
  try{
   const response=await fetch(ENDPOINT,{headers:{apikey:APIKEY},cache:'no-store'});
   if(!response.ok)throw Error('HTTP '+response.status);
   const rows=await response.json();
   const link=new URL(String(rows?.[0]?.value||''));
   const isDrive=link.protocol==='https:'&&link.hostname==='drive.google.com'&&
     /^\/file\/d\/[A-Za-z0-9_-]+\//.test(link.pathname);
   if(!isDrive)throw Error('Link tải Extension không thuộc Google Drive đã xác minh');
   for(const el of document.querySelectorAll(localSelector)){
    el.href=link.href;el.removeAttribute('aria-disabled');
    el.title='Tải phiên bản AutoTax Extension hiện hành';
    el.textContent='Tải Extension Chrome';
   }
  }catch(error){disableLink();console.warn('Chưa có bản Extension ký mới:',error.message)}
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh,{once:true});
 else void refresh();
})();
