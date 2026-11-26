/* AutoTax: admin-controlled announcements only. No automatic release popups. */
(()=>{
'use strict';
const API='https://lggtdlxztweyyzdcjkbg.supabase.co/rest/v1/addon_system_announcements?select=title,body,revision,active&active=eq.true&id=eq.1&limit=1';
const PUBLIC_KEY='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
const PREFIX='autotax_admin_announcement_seen_';
let loading=false;
function storageKey(revision){return PREFIX+String(revision);}
async function seen(revision){
 const key=storageKey(revision);
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local){
   const data=await chrome.storage.local.get(key);
   return data?.[key]===true;
  }
  return localStorage.getItem(key)==='1';
 }catch{return false;}
}
async function markSeen(revision){
 const key=storageKey(revision);
 try{
  if(typeof chrome!=='undefined'&&chrome.storage?.local)await chrome.storage.local.set({[key]:true});
  else localStorage.setItem(key,'1');
 }catch{}
}
function render(item){
 const old=document.getElementById('autotaxAdminAnnouncement');
 if(old&&old.dataset.revision===String(item.revision))return;
 old?.remove();
 const node=document.createElement('aside');
 node.id='autotaxAdminAnnouncement';
 node.dataset.revision=String(item.revision);
 node.setAttribute('role','region');
 node.setAttribute('aria-label','Thông báo từ quản trị AutoTax');
 node.style.cssText='position:fixed;z-index:2147483000;bottom:10px;left:10px;right:10px;max-width:480px;margin:auto;background:#fff8f9;border:2px solid #d73c55;border-radius:13px;box-shadow:0 10px 32px #0003;padding:13px 15px;color:#43212a;font:13px/1.5 system-ui,sans-serif;white-space:normal';
 const heading=document.createElement('strong');
 heading.textContent=String(item.title||'Thông báo AutoTax').slice(0,140);
 heading.style.cssText='display:block;color:#a20d29;font-size:15px;overflow-wrap:anywhere';
 const body=document.createElement('p');
 body.textContent=String(item.body||'').slice(0,4000);
 body.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0 12px;max-height:50vh;overflow:auto';
 const dismiss=document.createElement('button');
 dismiss.type='button';dismiss.textContent='Đã đọc';
 dismiss.style.cssText='background:#bd0e2c;border:0;border-radius:8px;padding:8px 13px;color:white;font-weight:700;cursor:pointer';
 dismiss.addEventListener('click',()=>{void markSeen(item.revision);node.remove()});
 node.append(heading,body,dismiss);
 document.body.appendChild(node);
}
const CHECK_INTERVAL_MS=5*60*1000;
let lastCheckedAt=-Infinity;
async function refresh(){
 if(loading||document.hidden||Date.now()-lastCheckedAt<CHECK_INTERVAL_MS)return;
 loading=true;lastCheckedAt=Date.now();
 try{
  const response=await fetch(API,{headers:{apikey:PUBLIC_KEY,accept:'application/json'},cache:'no-store'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const list=await response.json();
  const item=Array.isArray(list)?list[0]:null;
  if(!item||!item.active){
   document.getElementById('autotaxAdminAnnouncement')?.remove();
   return;
  }
  if(await seen(item.revision))return;
  render(item);
 }catch(error){
  // A transient outage should not silence new Admin notices for five minutes.
  // Retry only on a later focus/visibility/timer event, no hot retry loop.
  lastCheckedAt=Date.now()-(CHECK_INTERVAL_MS-30000);
  console.warn('Chưa đọc được thông báo AutoTax:',error?.message||error);
 }
 finally{loading=false;}
}
function init(){
 void refresh();
 // A hidden side panel creates no public-announcement requests.
 setInterval(()=>{void refresh()},CHECK_INTERVAL_MS);
 window.addEventListener('focus',()=>{void refresh()});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
