/* AutoTax V1.2.6 — unified public footer and support links. */
(()=>{'use strict';
 const $a=(label,href,external=false)=>{
  const a=document.createElement('a');a.textContent=label;a.href=href;
  if(external){a.target='_blank';a.rel='noopener noreferrer'}return a;
 };
 function dot(){const s=document.createElement('span');s.className='autotax-footer-dot';s.textContent='·';return s}
 function row(cls,items){
  const nav=document.createElement('nav');nav.className=cls;
  items.forEach((item,i)=>{if(i)nav.append(dot());nav.append(item)});
  return nav;
 }
 function render(){
  if(document.querySelector('.autotax-public-footer'))return;
  const section=document.createElement('section');
  section.className='autotax-public-footer';section.setAttribute('aria-label','Thông tin và hỗ trợ AutoTax');
  const desktop=row('autotax-footer-desktop-links',[
   $a('Giới thiệu','/gioi-thieu/'),
   $a('Chính sách bảo mật','/chinh-sach-bao-mat/'),
   $a('Cổng Thuế','https://hoadondientu.gdt.gov.vn/',true),
   $a('Tra cứu MST','/mst'),
   $a('Thiết bị & HĐĐT Viettel','/hddt'),
   $a('Gói AutoTax','/user/#planSection'),
   $a('Hỗ trợ: 0393906086','tel:0393906086'),
   $a('Zalo: 0393906086','https://zalo.me/0393906086',true),
   $a('SĐT phụ: 0868838242','tel:0868838242')
  ]);
  const mobile=document.createElement('div');mobile.className='autotax-footer-mobile-links';
  mobile.append(
   row('autotax-footer-mobile-row',[
    $a('Giới thiệu','/gioi-thieu/'),$a('Bảo mật','/chinh-sach-bao-mat/'),
    $a('Cổng Thuế','https://hoadondientu.gdt.gov.vn/',true)
   ]),
   row('autotax-footer-mobile-row',[
    $a('Tra cứu MST','/mst'),$a('Thiết bị','/hddt'),$a('Gói AutoTax','/user/#planSection')
   ])
  );
  const support=document.createElement('div');support.className='autotax-footer-mobile-support';
  support.append(document.createTextNode('Hỗ trợ: '),$a('0393906086','tel:0393906086'),
   document.createTextNode(' · Zalo: '),$a('0393906086','https://zalo.me/0393906086',true),
   document.createTextNode(' · SĐT phụ: '),$a('0868838242','tel:0868838242'));
  const bottom=document.createElement('div');bottom.className='autotax-footer-bottom';
  const copy=document.createElement('span');copy.className='autotax-footer-copy';
  copy.textContent='Copyright © 2026 AutoTax - Phương Thảo Florist. All rights reserved.';
  const independent=document.createElement('span');independent.className='autotax-footer-independence';
  independent.textContent='AutoTax là công cụ độc lập hỗ trợ tra cứu; không phải website hay ứng dụng chính thức của cơ quan Thuế.';
  bottom.append(copy,independent);
  section.append(desktop,mobile,support,bottom);
  const style=document.createElement('style');style.id='autotax-public-footer-style';
  style.textContent=`
.autotax-public-footer{margin:16px 0 0;padding:15px clamp(12px,3vw,28px);background:#101d2a;color:#eef6fb;border-top:1px solid #486274;font:500 12px/1.55 system-ui,-apple-system,Segoe UI,sans-serif}
.autotax-public-footer *{box-sizing:border-box}.autotax-public-footer a{color:#d9ecfb;text-decoration:underline;text-underline-offset:2px}.autotax-public-footer a:hover{color:#fff}
.autotax-footer-desktop-links{display:flex;align-items:center;justify-content:center;gap:0;flex-wrap:wrap}.autotax-footer-dot{margin:0 8px;color:#7f98aa}
.autotax-footer-mobile-links,.autotax-footer-mobile-support{display:none}
.autotax-footer-bottom{border-top:1px solid #486274;margin-top:11px;padding-top:10px;display:flex;align-items:center;justify-content:space-between;gap:18px}
.autotax-footer-copy{color:#c0cfda;white-space:nowrap}.autotax-footer-independence{margin-left:auto;text-align:right;color:#f3f7fa}
@media(max-width:700px){
 .autotax-public-footer{padding:13px 10px;font-size:11px}
 .autotax-footer-desktop-links{display:none}.autotax-footer-mobile-links,.autotax-footer-mobile-support{display:block}
 .autotax-footer-mobile-row{display:flex;align-items:center;justify-content:center;white-space:nowrap}
 .autotax-footer-mobile-row .autotax-footer-dot{margin:0 6px}
 .autotax-footer-mobile-support{text-align:center;margin-top:7px}
 .autotax-footer-bottom{display:grid;gap:5px;text-align:center}
 .autotax-footer-copy{white-space:normal}.autotax-footer-independence{margin:0;text-align:center;font-size:10px;line-height:1.45}
}`;
  document.head.append(style);document.body.append(section);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',render,{once:true});else render();
})();