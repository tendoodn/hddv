/* AutoTax V1.2.4 — public footer. Link rows are managed from Admin/Supabase. */
(()=>{'use strict';
 const API='https://ucqqjdsoyvvaxswzbhaw.supabase.co/rest/v1/addon_site_links_v118?select=label,url,sort_order&enabled=eq.true&order=sort_order.asc,id.asc';
 const KEY='sb_publishable_7zUjUap6EkHJZ0Gp12vesw_UY-yB7jJ';
 const CACHE='autotax_footer_links_v1241',CHANNEL='autotax-site-links-v1';
 const fallback=[
  {label:'Giới thiệu AutoTax',url:'https://tracuuhoadon.top/gioi-thieu/'},
  {label:'Cổng Thuế',url:'https://hoadondientu.gdt.gov.vn/'},
  {label:'Tra cứu MST',url:'https://tracuuhoadon.top/mst'},
  {label:'Thiết bị & HĐĐT Viettel',url:'https://tracuuhoadon.top/hddt'},
  {label:'Gói AutoTax – Mua và Gia hạn',url:'https://tracuuhoadon.top/user/#planSection'},
  {label:'Công cụ PDF',url:'https://tracuuhoadon.top/pdf/'},
  {label:'Trang tính K',url:'https://tracuuhoadon.top/k'},
  {label:'Tra cứu hóa đơn Web',url:'https://tracuuhoadon.top/'},
  {label:'Chính sách bảo mật',url:'https://tracuuhoadon.top/chinh-sach-bao-mat/'}
 ];
 const clean=data=>(Array.isArray(data)?data:[]).map(x=>({label:String(x.label||'').trim().slice(0,100),url:String(x.url||'').trim().slice(0,600)})).filter(x=>x.label&&x.url);
 const $a=(label,href)=>{const a=document.createElement('a');a.textContent=label;a.href=href;try{const u=new URL(href,location.origin);if(u.origin!==location.origin){a.target='_blank';a.rel='noopener noreferrer'}}catch{}return a};
 const dot=()=>{const s=document.createElement('span');s.className='autotax-footer-dot';s.textContent='·';return s};
 const row=(cls,items)=>{const nav=document.createElement('nav');nav.className=cls;items.forEach((item,i)=>{if(i)nav.append(dot());nav.append($a(item.label,item.url))});return nav};
 function setLinks(section,items,source){
  const desktop=section.querySelector('.autotax-footer-desktop-links'),mobile=section.querySelector('.autotax-footer-mobile-links');
  desktop.replaceChildren(row('autotax-footer-desktop-links-inner',items));mobile.replaceChildren();
  for(let i=0;i<items.length;i+=3)mobile.append(row('autotax-footer-mobile-row',items.slice(i,i+3)));
  section.dataset.footerSource=source;section.dataset.footerUpdated=String(Date.now());section.hidden=false;
 }
 async function loadLinks(section,{fallbackAllowed=true}={}){
  try{
   const res=await fetch(API,{method:'GET',headers:{apikey:KEY,Authorization:'Bearer '+KEY,Accept:'application/json','Cache-Control':'no-cache'},cache:'no-store'});
   if(!res.ok)throw Error('HTTP '+res.status);
   const items=clean(await res.json());if(!items.length)throw Error('Cấu hình chân trang đang trống');
   setLinks(section,items,'admin-live');try{localStorage.setItem(CACHE,JSON.stringify(items))}catch{}return true;
  }catch(error){
   console.warn('AutoTax footer chưa lấy được cấu hình Admin:',error.message);
   if(!fallbackAllowed)return false;
   let items=[];try{items=clean(JSON.parse(localStorage.getItem(CACHE)||'[]'))}catch{}
   if(!items.length)items=fallback;
   setLinks(section,items,items===fallback?'fallback':'admin-cache');return false;
  }
 }
 function render(){
  document.querySelectorAll('.autotax-public-footer').forEach(x=>x.remove());document.getElementById('autotax-public-footer-style')?.remove();
  document.body.classList.add('autotax-footer-host');
  const pagePath=location.pathname;
  if(pagePath==='/'||pagePath==='/index.html'||pagePath==='/web.html')document.body.classList.add('autotax-footer-web');
  if(pagePath==='/lite'||pagePath.startsWith('/lite/'))document.body.classList.add('autotax-footer-lite');
  const section=document.createElement('section');section.className='autotax-public-footer';section.setAttribute('aria-label','Thông tin liên hệ AutoTax');section.hidden=false;
  const heading=document.createElement('strong');heading.className='autotax-footer-title';heading.textContent='AutoTax · Tải hóa đơn điện tử hàng loạt';
  const contact=document.createElement('div');contact.className='autotax-footer-contact';contact.append(document.createTextNode('Liên hệ: '),$a('0386.888.079','tel:0386888079'),document.createTextNode(' - '),$a('03939.060.86','tel:0393906086'),document.createTextNode(' · Zalo: '),$a('0393906086','https://zalo.me/0393906086'));
  const emails=document.createElement('div');emails.className='autotax-footer-emails';emails.append(document.createTextNode('Email: '),$a('lienhe@tracuuhoadon.top','mailto:lienhe@tracuuhoadon.top'),document.createTextNode(' · '),$a('ptflorist68@gmail.com','mailto:ptflorist68@gmail.com'));
  const desktop=document.createElement('div');desktop.className='autotax-footer-desktop-links';const mobile=document.createElement('div');mobile.className='autotax-footer-mobile-links';
  const support=document.createElement('div');support.className='autotax-footer-mobile-support';support.append(document.createTextNode('Liên hệ: '),$a('0386.888.079','tel:0386888079'),document.createTextNode(' - '),$a('03939.060.86','tel:0393906086'),document.createTextNode(' · Zalo: '),$a('0393906086','https://zalo.me/0393906086'));
  const bottom=document.createElement('div');bottom.className='autotax-footer-bottom';const copy=document.createElement('span');copy.className='autotax-footer-copy';copy.textContent='Copyright © 2026 AutoTax - Phương Thảo Florist. All rights reserved.';
  const independent=document.createElement('span');independent.className='autotax-footer-independence';independent.textContent='AutoTax là công cụ độc lập hỗ trợ tra cứu; không phải website hay ứng dụng chính thức của cơ quan Thuế.';bottom.append(copy,independent);section.append(heading,contact,emails,desktop,mobile,support,bottom);
  const st=document.createElement('style');st.id='autotax-public-footer-style';st.textContent=`
body.autotax-footer-host{min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;margin:0}
body.autotax-footer-host>main,body.autotax-footer-host>.wrap{flex-grow:1;flex-shrink:0}
.autotax-public-footer{display:grid;gap:9px;margin:auto 0 0;padding:24px clamp(15px,4vw,40px);background:rgba(20,35,50,1);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:#f3f7fa;border-top:2px solid rgba(83,110,128,.72);font:400 13px/1.6 system-ui,-apple-system,Segoe UI,sans-serif;box-sizing:border-box;width:100%;max-width:none;flex:0 0 auto}
/* Web and Lite: 10% opaque background; other pages: fully opaque. */
body.autotax-footer-host.autotax-footer-web>.autotax-public-footer,
body.autotax-footer-host.autotax-footer-lite>.autotax-public-footer{background:rgba(20,35,50,.10)}
/* Compensate Lite's 80% body zoom to reach the physical bottom of viewport. */
body.autotax-footer-host.autotax-footer-lite{min-height:125vh;min-height:125dvh}
body.autotax-footer-host.autotax-footer-lite>main.wrap{flex:1 0 auto}
.autotax-public-footer[hidden]{display:none!important}.autotax-public-footer *{box-sizing:border-box}.autotax-footer-title{font-size:15px;color:#fff}.autotax-public-footer a{color:#a9d9ff;text-decoration:none}.autotax-public-footer a:hover{text-decoration:underline;text-underline-offset:2px}
.autotax-footer-desktop-links-inner{display:flex;align-items:center;gap:0;flex-wrap:wrap}.autotax-footer-dot{margin:0 8px;color:#8298a9}.autotax-footer-mobile-links,.autotax-footer-mobile-support{display:none}
.autotax-footer-bottom{border-top:1px solid #536e80;padding-top:9px;margin-top:2px;display:flex;align-items:flex-start;justify-content:space-between;gap:20px}.autotax-footer-copy{font-size:11px;color:#bbc9d6;white-space:nowrap}.autotax-footer-independence{margin-left:auto;max-width:720px;text-align:right;font-size:11px;line-height:1.55;color:#f1f5f9}
@media(max-width:700px){.autotax-public-footer{padding:18px 15px;font-size:11px;gap:7px}.autotax-footer-title,.autotax-footer-contact,.autotax-footer-emails{text-align:center}.autotax-footer-desktop-links{display:none}.autotax-footer-mobile-links,.autotax-footer-mobile-support{display:block}.autotax-footer-mobile-row{display:flex;align-items:center;justify-content:center;white-space:nowrap}.autotax-footer-mobile-row .autotax-footer-dot{margin:0 6px}.autotax-footer-mobile-support{text-align:center}.autotax-footer-bottom{display:grid;gap:5px;text-align:center}.autotax-footer-copy{white-space:normal}.autotax-footer-independence{margin:0;max-width:none;text-align:center;font-size:10px}}
`;document.head.append(st);document.body.append(section);
  setLinks(section,fallback,'fallback');
  // Avoid polling Supabase every 10 seconds in every open tab.
  // Admin updates still propagate immediately through the existing events.
  const REFRESH_MS=3*60*1000;
  let lastRefreshAt=0,requestInFlight=null;
  const refresh=(force=false)=>{
   if(requestInFlight)return requestInFlight;
   if(!force&&Date.now()-lastRefreshAt<REFRESH_MS)return Promise.resolve(false);
   lastRefreshAt=Date.now();
   requestInFlight=loadLinks(section,{fallbackAllowed:true})
    .finally(()=>{requestInFlight=null});
   return requestInFlight;
  };
  window.AutoTaxSiteFooter=Object.freeze({refresh:()=>refresh(true)});
  window.addEventListener('autotax-site-links-updated',()=>{void refresh(true)});
  try{const channel=new BroadcastChannel(CHANNEL);
   channel.addEventListener('message',()=>{void refresh(true)})}catch{}
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh()});
  void refresh(true);
  setInterval(()=>{if(!document.hidden)void refresh()},REFRESH_MS);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',render,{once:true});else render();
})();