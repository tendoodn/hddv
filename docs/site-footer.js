/* AutoTax V1.2.2 — classic public footer with current links/contact details. */
(()=>{'use strict';
 const $a=(label,href,external=false)=>{
  const a=document.createElement('a');a.textContent=label;a.href=href;
  if(external){a.target='_blank';a.rel='noopener noreferrer'}return a;
 };
 const dot=()=>{const s=document.createElement('span');s.className='autotax-footer-dot';s.textContent='·';return s};
 const row=(cls,items)=>{
  const nav=document.createElement('nav');nav.className=cls;
  items.forEach((item,i)=>{if(i)nav.append(dot());nav.append(item)});
  return nav;
 };
 function render(){
  if(document.querySelector('.autotax-public-footer'))return;
  const section=document.createElement('section');
  section.className='autotax-public-footer';section.setAttribute('aria-label','Thông tin liên hệ AutoTax');

  const heading=document.createElement('strong');
  heading.className='autotax-footer-title';heading.textContent='AutoTax · Phương Thảo Florist';

  const contact=document.createElement('div');contact.className='autotax-footer-contact';
  contact.append(document.createTextNode('Liên hệ/Zalo: '),$a('0393906086','https://zalo.me/0393906086',true),
   document.createTextNode(' · SĐT phụ: '),$a('0868838242','tel:0868838242'));

  const emails=document.createElement('div');emails.className='autotax-footer-emails';
  emails.append(document.createTextNode('Email: '),$a('lienhe@tracuuhoadon.top','mailto:lienhe@tracuuhoadon.top'),
   document.createTextNode(' · '),$a('ptflorist68@gmail.com','mailto:ptflorist68@gmail.com'));

  const desktop=row('autotax-footer-desktop-links',[
   $a('Giới thiệu','/gioi-thieu/'),
   $a('Chính sách bảo mật','/chinh-sach-bao-mat/'),
   $a('Cổng Thuế','https://hoadondientu.gdt.gov.vn/',true),
   $a('Tra cứu MST','/mst'),
   $a('Thiết bị & HĐĐT Viettel','/hddt'),
   $a('Gói AutoTax','/user/#planSection'),
   $a('Hỗ trợ: 0393906086','tel:0393906086'),
   $a('SĐT phụ: 0868838242','tel:0868838242')
  ]);

  const mobile=document.createElement('div');mobile.className='autotax-footer-mobile-links';
  mobile.append(
   row('autotax-footer-mobile-row',[$a('Giới thiệu','/gioi-thieu/'),$a('Bảo mật','/chinh-sach-bao-mat/'),$a('Cổng Thuế','https://hoadondientu.gdt.gov.vn/',true)]),
   row('autotax-footer-mobile-row',[$a('Tra cứu MST','/mst'),$a('Thiết bị','/hddt'),$a('Gói AutoTax','/user/#planSection')])
  );
  const support=document.createElement('div');support.className='autotax-footer-mobile-support';
  support.append(document.createTextNode('Hỗ trợ/Zalo: '),$a('0393906086','https://zalo.me/0393906086',true),
   document.createTextNode(' · SĐT phụ: '),$a('0868838242','tel:0868838242'));

  const bottom=document.createElement('div');bottom.className='autotax-footer-bottom';
  const copy=document.createElement('span');copy.className='autotax-footer-copy';
  copy.textContent='Copyright © 2026 AutoTax - Phương Thảo Florist. All rights reserved.';
  const independent=document.createElement('span');independent.className='autotax-footer-independence';
  independent.textContent='AutoTax là công cụ độc lập hỗ trợ tra cứu; không phải website hay ứng dụng chính thức của cơ quan Thuế.';
  bottom.append(copy,independent);

  section.append(heading,contact,emails,desktop,mobile,support,bottom);
  const st=document.createElement('style');st.id='autotax-public-footer-style';
  st.textContent=`
.autotax-public-footer{display:grid;gap:9px;margin:16px auto 0;padding:24px clamp(15px,4vw,40px);background:#142332;color:#f3f7fa;border-top:2px solid #536e80;font:400 13px/1.6 system-ui,-apple-system,Segoe UI,sans-serif;box-sizing:border-box;width:100%;max-width:none}
.autotax-public-footer *{box-sizing:border-box}.autotax-footer-title{font-size:15px;color:#fff}.autotax-public-footer a{color:#a9d9ff;text-decoration:none}.autotax-public-footer a:hover{text-decoration:underline;text-underline-offset:2px}
.autotax-footer-desktop-links{display:flex;align-items:center;gap:0;flex-wrap:wrap}.autotax-footer-dot{margin:0 8px;color:#8298a9}
.autotax-footer-mobile-links,.autotax-footer-mobile-support{display:none}
.autotax-footer-bottom{border-top:1px solid #536e80;padding-top:9px;margin-top:2px;display:flex;align-items:flex-start;justify-content:space-between;gap:20px}
.autotax-footer-copy{font-size:11px;color:#bbc9d6;white-space:nowrap}.autotax-footer-independence{margin-left:auto;max-width:720px;text-align:right;font-size:11px;line-height:1.55;color:#f1f5f9}
@media(max-width:700px){
 .autotax-public-footer{padding:18px 15px;font-size:11px;gap:7px}
 .autotax-footer-title,.autotax-footer-contact,.autotax-footer-emails{text-align:center}
 .autotax-footer-desktop-links{display:none}.autotax-footer-mobile-links,.autotax-footer-mobile-support{display:block}
 .autotax-footer-mobile-row{display:flex;align-items:center;justify-content:center;white-space:nowrap}
 .autotax-footer-mobile-row .autotax-footer-dot{margin:0 6px}.autotax-footer-mobile-support{text-align:center}
 .autotax-footer-bottom{display:grid;gap:5px;text-align:center}.autotax-footer-copy{white-space:normal}.autotax-footer-independence{margin:0;max-width:none;text-align:center;font-size:10px}
}`;
  document.head.append(st);document.body.append(section);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',render,{once:true});else render();
})();