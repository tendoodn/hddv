/* AutoTax landing R11: public catalogue snapshot from production active
 * package rows, checked 2026-11-22. Checkout remains authoritative. */
(() => {
  'use strict';
  const groups = {
    invoice: {
      title: 'Bảng giá gói theo số tờ',
      rows: [
        ['T100','100 hóa đơn',49000,'100 lượt tải hóa đơn'],
        ['T200','200 hóa đơn',99000,'200 lượt tải hóa đơn'],
        ['T500','500 hóa đơn',199000,'500 lượt tải hóa đơn'],
        ['T1000','1.000 hóa đơn',339000,'1.000 lượt tải hóa đơn'],
        ['T5000','5.000 hóa đơn',779000,'5.000 lượt tải hóa đơn']
      ]
    },
    mst: {
      title: 'Bảng giá gói theo MST',
      rows: [
        ['TRACUU','TRACUU (Lite miễn phí)',0,'Chỉ xem/tra cứu trên Lite; không tải file, Chụp Nhanh hoặc Add-on'],
        ['MST1','1 MST',99000,'365 ngày'],
        ['MST5','5 MST',199000,'365 ngày'],
        ['MST10','10 MST',299000,'365 ngày'],
        ['MST20','20 MST',499000,'365 ngày'],
        ['MST50','50 MST',999000,'365 ngày']
      ]
    },
    tendoo: {
      title: 'Bảng giá TENDOO365',
      rows: [['TENDOO365','Nhập hàng cùng AI Tendoo',99000,'365 ngày']]
    }
  };
  const triggers = [...document.querySelectorAll('#goi [data-price-family]')];
  if (!triggers.length) return;
  const dlg = document.createElement('dialog');
  dlg.id = 'at-price-dialog';
  dlg.className = 'at-pricing-modal';
  dlg.setAttribute('aria-labelledby','at-price-title');
  dlg.innerHTML = '<div class="at-price-inner"><div class="at-price-header"><h2 id="at-price-title"></h2><button type="button" class="at-price-close" aria-label="Đóng bảng giá">×</button></div><div class="at-price-list" id="at-price-list"></div><p class="at-price-note">Giá tham khảo theo danh mục gói đang kích hoạt ngày 22/11/2026. Giá và điều kiện cuối cùng được xác nhận ở bước thanh toán trên AutoTax.</p><div class="at-price-actions"><a class="btn btn-primary" href="https://tracuuhoadon.top/?panel=plans">Mở trang chọn gói</a><button type="button" class="btn btn-secondary at-price-close-bottom">Đóng</button></div></div>';
  document.body.appendChild(dlg);
  let returnFocus = null;
  const close = () => { if(dlg.open)dlg.close(); };
  dlg.querySelector('.at-price-close').addEventListener('click',close);
  dlg.querySelector('.at-price-close-bottom').addEventListener('click',close);
  dlg.addEventListener('click',e=>{ if(e.target===dlg)close(); });
  dlg.addEventListener('close',()=>{ if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true}); });
  const displayMoney = value => new Intl.NumberFormat('vi-VN').format(value)+'đ';
  const list = dlg.querySelector('#at-price-list');
  triggers.forEach(trigger => trigger.addEventListener('click',()=>{
    const group=groups[trigger.dataset.priceFamily];
    if(!group)return;
    returnFocus=trigger;
    dlg.querySelector('#at-price-title').textContent=group.title;
    list.replaceChildren(...group.rows.map(([code,name,price,detail])=>{
      const row=document.createElement('div');
      row.className='at-price-row';
      const label=document.createElement('div');
      const heading=document.createElement('strong');
      heading.textContent=name;
      const extra=document.createElement('small');
      extra.textContent=code+' · '+detail;
      label.append(heading,extra);
      const amount=document.createElement('b');
      amount.textContent=displayMoney(price);
      row.append(label,amount);
      return row;
    }));
    if(!dlg.open)dlg.showModal();
  }));
})();
