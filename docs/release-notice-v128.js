/* AutoTax system-wide announcement: displays ONLY a message explicitly sent by Admin. */
(()=>{'use strict';
const BASE='https://ucqqjdsoyvvaxswzbhaw.supabase.co/rest/v1/addon_system_announcements';
const KEY='sb_publishable_7zUjUap6EkHJZ0Gp12vesw_UY-yB7jJ';
async function init(){
 try{
  const response=await fetch(BASE+'?select=title,body,revision,active&id=eq.1&active=eq.true',{headers:{apikey:KEY},cache:'no-store'});
  if(!response.ok)return;
  const rows=await response.json(),item=Array.isArray(rows)?rows[0]:null;
  if(!item||!item.active||!item.body)return;
  const key='autotax_admin_announcement_seen_'+item.revision;
  try{if(localStorage.getItem(key)==='1')return}catch{}
  if(document.getElementById('autotaxReleaseNotice'))return;
  const box=document.createElement('aside');box.id='autotaxReleaseNotice';
  box.setAttribute('role','region');box.setAttribute('aria-label','Thông báo từ quản trị AutoTax');
  box.style.cssText='position:fixed;z-index:4000;bottom:10px;left:10px;right:10px;max-width:460px;margin:auto;background:#fff6f7;border:2px solid #eb7180;border-radius:13px;box-shadow:0 10px 32px #2b10182c;padding:12px 15px;font:13px/1.5 system-ui,sans-serif;color:#4b1e2b';
  const title=document.createElement('strong');title.textContent=String(item.title||'Thông báo AutoTax');title.style.cssText='display:block;color:#a20d29;font-size:15px';
  const content=document.createElement('p');content.textContent=String(item.body);content.style.whiteSpace='pre-wrap';
  const close=document.createElement('button');close.type='button';close.textContent='Đóng thông báo';
  close.style.cssText='background:#bd0e2c;color:white;border:0;border-radius:8px;padding:8px 14px;font-weight:750;cursor:pointer';
  close.addEventListener('click',()=>{try{localStorage.setItem(key,'1')}catch{}box.remove()});
  box.append(title,content,close);document.body.append(box);
 }catch(error){console.warn('Không tải được thông báo Admin:',error?.message||error)}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>void init());else void init();
})();
