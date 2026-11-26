/* Runs in a full Chrome extension tab so the picker has a reliable user activation. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const channel=new BroadcastChannel('autotax-folder-v113');
let done=false;
async function closeTab(){
 try{const tab=await chrome.tabs.getCurrent();if(tab?.id)await chrome.tabs.remove(tab.id)}
 catch{/* Keep the confirmation visible if Chrome cannot close this tab. */}
}
$('pickFolder').addEventListener('click',async()=>{
 if(done)return;
 const button=$('pickFolder');button.disabled=true;
 try{
  const label=await window.AutoTaxDownloadFolder.change();
  done=true;
  $('status').textContent='Đã chọn: '+label+' · quay về AutoTax để tiếp tục.';
  channel.postMessage({status:'chosen',name:label});
  setTimeout(()=>void closeTab(),950);
 }catch(error){
  if(error?.name==='AbortError')$('status').textContent='Bạn chưa chọn thư mục. Bấm chọn lại hoặc Hủy.';
  else $('status').textContent='Không chọn được thư mục: '+error.message;
 }finally{button.disabled=false}
});
$('cancelFolder').addEventListener('click',()=>{
 if(done)return;
 done=true;channel.postMessage({status:'cancelled'});
 setTimeout(()=>void closeTab(),150);
});
window.addEventListener('pagehide',()=>channel.close());
})();