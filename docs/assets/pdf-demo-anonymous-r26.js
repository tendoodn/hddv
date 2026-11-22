/* AutoTax R26: two offline, read-only invoice PDF VISUAL DEMOS.
 * Designs reference the supplied MISA original and AutoTax rebuilt layouts.
 * EVERY seller, buyer, signer and lookup field below is fictitious. No source
 * PDF bytes, signatures or trace codes are sent to the public site.
 * This is a visual preview, NOT a signed/verifiable tax invoice or real PDF.
 */
(()=>{'use strict';
 const modes=[...document.querySelectorAll('[data-pdf-mode]')];
 if(modes.length!==2)return;
 const rows=[['1','Sản phẩm mẫu A - thiết bị minh họa','Cái','2','1.000.000','8%','160.000'],
  ['2','Sản phẩm mẫu B - phụ kiện giả lập','Bộ','1','500.000','8%','40.000'],
  ['3','Dịch vụ mẫu C - kiểm tra thử','Lần','1','250.000','8%','20.000']];
 const makeTable=()=>'<table class="at-pdf-sample-table" aria-label="Dữ liệu hóa đơn mẫu"><thead><tr><th>STT</th><th>Tên hàng hóa, dịch vụ</th><th>ĐVT</th><th>SL</th><th>Đơn giá</th><th>Thuế</th><th>Tiền thuế</th></tr></thead><tbody>'+
   rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 const sheet=(mode,page)=>{
   const original=mode==='original',second=page===2;
   const heading=original?'HÓA ĐƠN GIÁ TRỊ GIA TĂNG':'HÓA ĐƠN GIÁ TRỊ GIA TĂNG';
   const note=original?'PDF GỐC - BẢN XEM MẪU ĐÃ ẨN THÔNG TIN':'PDF DỰNG - BẢN XEM MẪU ĐÃ ẨN THÔNG TIN';
   return '<article class="at-pdf-sample-paper '+(original?'original':'fallback')+'" aria-label="Trang '+page+'/2">'+
    '<div class="at-pdf-sample-demo">'+note+' - KHÔNG CÓ GIÁ TRỊ GIAO DỊCH</div>'+
    (second?'<h3>THÔNG TIN CHỮ KÝ MẪU</h3>'+
     '<p class="at-pdf-sample-date">Trang thể hiện chữ ký và mã kiểm tra của tài liệu (đã làm ẩn)</p>'+
     '<div class="at-pdf-sample-signatures"><div><b>Người mua hàng</b><span>CHỮ KÝ ĐÃ LÀM ẨN</span></div><div><b>Người bán hàng</b><span>CHỮ KÝ SỐ ĐÃ LÀM ẨN</span></div></div>'+
     '<div class="at-pdf-sign-mask">THÔNG TIN CHỮ KÝ / CHỨNG THƯ SỐ ĐƯỢC ẨN TRONG BẢN XEM THỬ</div>':
     '<div class="at-pdf-sample-series"><span>Hóa đơn mẫu - dữ liệu giả lập</span><span>Ký hiệu: <b>DEMO01</b> · Số: <b>000000</b></span></div>'+
     '<h3>'+heading+'</h3><div class="at-pdf-sample-date">Ngày 01 tháng 01 năm 2026 · Mã CQT: DEMO - ĐÃ CHE</div>'+
     '<div class="at-pdf-sample-data"><div class="at-pdf-sample-grid"><div>'+
     '<b>Đơn vị bán hàng:</b> CÔNG TY MẪU ABC (ĐÃ THAY TÊN)<br>'+
     '<b>MST:</b> 0000000000 · <b>Địa chỉ:</b> [ĐÃ ẨN ĐỊA CHỈ NGƯỜI BÁN]<br>'+
     '<b>Tài khoản:</b> [ĐÃ ẨN THÔNG TIN NGÂN HÀNG]</div>'+
     '<div class="at-pdf-sample-qr">MÃ QR<br>ĐÃ ẨN</div></div></div>'+
     '<div class="at-pdf-sample-data"><b>Người mua:</b> KHÁCH HÀNG MẪU XYZ<br>'+
     '<b>MST / định danh:</b> [ĐÃ ẨN] · <b>Địa chỉ:</b> [ĐÃ ẨN ĐỊA CHỈ NGƯỜI MUA]</div>'+
     makeTable()+'<div class="at-pdf-sample-total">Tổng tiền mẫu: 2.700.000 đồng</div>')+
     '<div class="at-pdf-sample-foot"><span>Mã tra cứu: [ĐÃ ẨN] · Nguồn: tài liệu minh họa không thể tra cứu</span><span>Trang '+page+'/2</span></div>'+
     '</article>';
 };
 let dialog;
 function open(mode){
   if(!dialog){
     dialog=document.createElement('dialog');dialog.id='atAnonymousPdfDialog';
     const head=document.createElement('div');head.className='at-pdf-sample-head';
     const title=document.createElement('div');title.innerHTML='<strong id="atAnonymousPdfTitle">Xem thử PDF</strong><small>Thông tin người bán, người mua, chữ ký và mã tra cứu đều đã ẩn</small>';
     const close=document.createElement('button');close.type='button';close.className='at-pdf-sample-close';close.textContent='Đóng';
     close.addEventListener('click',()=>dialog.close());head.append(title,close);
     const body=document.createElement('div');body.id='atAnonymousPdfPages';body.className='at-pdf-sample-body';
     dialog.append(head,body);document.body.append(dialog);
     dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
   }
   const safe=mode==='fallback'?'fallback':'original';
   document.getElementById('atAnonymousPdfTitle').textContent=safe==='original'?'Xem thử PDF gốc nhà phát hành':'Xem thử PDF dựng AutoTax';
   const pages=document.getElementById('atAnonymousPdfPages');
   pages.innerHTML=sheet(safe,1)+sheet(safe,2);
   pages.scrollTop=0;
   if(!dialog.open)dialog.showModal();
 }
 for(const button of modes){
   const wrapper=document.createElement('div');
   wrapper.className='autotax-pdf-mode-wrap';
   button.replaceWith(wrapper);wrapper.append(button);
   const view=document.createElement('button');view.type='button';view.className='autotax-pdf-see';
   view.textContent='Xem thử PDF mẫu';
   view.setAttribute('aria-label','Xem thử '+(button.dataset.pdfMode==='original'?'PDF gốc':'PDF dựng')+' đã ẩn thông tin');
   view.addEventListener('click',()=>open(button.dataset.pdfMode));
   wrapper.append(view);
 }
})();
