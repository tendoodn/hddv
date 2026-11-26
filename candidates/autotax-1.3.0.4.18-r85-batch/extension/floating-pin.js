(()=>{'use strict';
 const button=document.getElementById('pin'),viewId=new URLSearchParams(location.search).get('autotax-view-id')||'';
 if(!/^[0-9a-f-]{36}$/i.test(viewId))return;
 let windowId=null,busy=false;
 const key='autotax_floating_active_v12425';
 const load=()=>chrome.storage.session.get(key).then(x=>{const state=x[key];windowId=state?.enabled&&Number.isInteger(state.windowId)?state.windowId:null;button.disabled=busy||windowId===null;}).catch(()=>{});
 void load();chrome.storage.onChanged.addListener((c,a)=>{if(a==='session'&&c[key])void load();});
 function failed(){busy=false;button.disabled=false;button.title='Chưa ghim được. Đóng biểu mẫu hoặc chờ tác vụ hoàn tất rồi thử lại.';button.textContent='Thử lại';}
 button.addEventListener('click',()=>{
  if(busy||windowId===null)return;busy=true;button.disabled=true;button.textContent='Ghim';
  // Chrome requires a direct, trusted extension-page gesture, without await before open().
  let opening;try{opening=chrome.sidePanel.open({windowId});}catch{failed();return;}
  Promise.resolve(opening).then(()=>chrome.runtime.sendMessage({type:'autotax-floating-pin-confirm',viewId})).then(r=>{if(!r?.ok)failed();}).catch(failed);
 });
})();
