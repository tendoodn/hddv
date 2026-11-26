(() => {
  'use strict';
  if (!/^https:\/\/[a-z0-9-]+\.autotax-xml-staging\.pages\.dev$/.test(location.origin) ||
      !document.querySelector('meta[name="autotax-tendoo-journal"][content="staging"]')) return;

  const extensionId = 'mkiaplokedmdchiblhfgjgopbfnibhij';
  const el = id => document.getElementById(id);
  const scope = () => window.WebInvoiceApp?.getCloudScope();
  const pendingDialog = el('tendooPendingDialog');
  const pendingStatus = el('tendooPendingStatus');
  const notice = el('tendooPendingNotice');
  const list = el('tendooPendingList');
  const linkDialog = el('tendooLinkDialog');
  const linkForm = el('tendooLinkForm');
  const linkStatus = el('tendooLinkStatus');
  const linkSave = el('tendooLinkSave');
  const phone = el('tendooStorePhone');
  const name = el('tendooStoreName');
  const openPending = el('tendooPendingOpen');
  const openLink = el('tendooLinkOpen');
  let request = 0;
  let linking = null;
  let activeScope = null;

  const requestIsCurrent = (id, start) => {
    const current = scope();
    return request === id && current?.userId === start.userId && current?.mst === start.mst;
  };

  function send(action, start, extra) {
    return new Promise(resolve => {
      const runtime = window.chrome?.runtime;
      const missing = {ok:false,error:'Hãy bật Add-on AutoTax bản staging trên trình duyệt này rồi thử lại.'};
      if (!runtime?.sendMessage) return resolve(missing);
      try {
        runtime.sendMessage(extensionId,{type:'autotax-tendoo-web',action,...start,...extra},response => {
          resolve(runtime.lastError || !response ? missing : response);
        });
      } catch {
        resolve(missing);
      }
    });
  }

  const pendingLabel = {
    TICKET_CREATED:'Đã tạo Ticket',
    LINKING_REQUIRED:'Chờ liên kết SKU',
    TICKET_ALL_LINKED:'Chờ tạo phiếu nhập',
    ORDER_READY:'Chờ Tendoo xác nhận lưu phiếu',
    DRAFT_SAVED:'Đã lưu nháp',
    IMPORTED:'Đã nhập hàng',
    TICKET_CANCELLED:'Đã hủy ticket',
    CANCELLED:'Đã hủy phiếu',
  };

  function render(row, item) {
    const label = item?.pending ? 'Chờ Tendoo đối soát' : pendingLabel[item?.state];
    if (!label) return false;
    const entry = document.createElement('li');
    const description = [row.khhdon, row.shdon].filter(Boolean).join(' · ');
    entry.textContent = description + ' · ' + label;
    if (item.poCode) entry.append(' · ' + item.poCode);
    const cancelled = ['CANCELLED','TICKET_CANCELLED'].includes(item.state);
    let destination;
    if (!cancelled && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(item.poId || '')) {
      destination = new URL('https://seller-v3.tendoo.vn/goods/inventory/import-book');
      destination.search = new URLSearchParams({
        dialog:'ImportBookDetails',size:'full',placement:'top',id:item.poId,po_code:item.poCode,
      });
    }
    if (destination || (!cancelled && /^\d{1,14}$/.test(item.ticketId || ''))) {
      const link = document.createElement('a');
      link.href = destination || 'https://seller-v3.tendoo.vn/ai-import-stock/ticket/' + item.ticketId;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = destination ? 'Mở phiếu trên Tendoo' : 'Mở ticket';
      entry.append(' · ',link);
    }
    list.append(entry);
    return true;
  }

  async function loadPending(id, start) {
    if (!requestIsCurrent(id,start)) return;
    const source = window.WebResults?.allRows() ?? [];
    const rows = source.filter(row => row.kind === 'purchase' && row.key &&
      String(row.nmmst || '').replace(/\D/g,'') === start.mst && row.nbmst && row.khhdon && row.shdon);
    list.replaceChildren();
    if (!pendingDialog.open) pendingDialog.showModal();
    let shown = 0;
    for (let i=0; i<rows.length; i+=12) {
      pendingStatus.textContent = 'Đang kiểm tra ' + Math.min(i+12,rows.length) + '/' + rows.length + ' hóa đơn mua vào…';
      const batch = rows.slice(i,i+12);
      const invoices = batch.map(row => [row.key,row.nbmst,row.khhdon,row.shdon].map(String));
      const result = await send('read',start,{invoices});
      if (!requestIsCurrent(id,start) || !pendingDialog.open) return;
      if (!result.ok || !Array.isArray(result.items) || result.items.length !== batch.length) {
        list.replaceChildren();
        pendingStatus.textContent = result.error || 'Chưa đọc được trạng thái Tendoo.';
        return;
      }
      result.items.forEach((item,index) => { if (render(batch[index],item)) shown++; });
    }
    pendingStatus.textContent = shown ? 'Tìm thấy trạng thái Tendoo cho ' + shown + ' hóa đơn.' :
      rows.length ? 'Chưa có phiếu nhập Tendoo cho các hóa đơn đang hiển thị.' :
      'Tra cứu hóa đơn mua vào của MST đang chọn để xem trạng thái Tendoo.';
  }

  async function open(intent) {
    const start = scope();
    if (!start?.userId || !/^(?:\d{10}|\d{12}|\d{13})$/.test(start.mst)) {
      notice.textContent = 'Đăng nhập AutoTax và chọn MST trước.';
      return;
    }
    const id = ++request;
    activeScope = start;
    openPending.disabled = openLink.disabled = true;
    notice.textContent = 'Đang xác minh liên kết Tendoo…';
    const result = await send('status',start);
    openPending.disabled = openLink.disabled = false;
    if (!requestIsCurrent(id,start)) {
      notice.textContent = '';
      return;
    }
    notice.textContent = '';
    if (result.ok) {
      if (intent === 'pending') await loadPending(id,start);
      else notice.textContent = 'MST đang chọn đã liên kết với cửa hàng Tendoo.';
    } else if (result.code === 'link_required') {
      linking = {id,start,intent};
      linkForm.reset();
      linkStatus.textContent = result.error;
      linkDialog.showModal();
    } else {
      notice.textContent = result.error;
    }
  }

  linkForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!linking || !requestIsCurrent(linking.id,linking.start)) {
      linkDialog.close();
      return;
    }
    const {id,start,intent} = linking;
    linkSave.disabled = true;
    linkStatus.textContent = 'Đang xác minh thông tin cửa hàng…';
    const result = await send('bind',start,{phone:phone.value,name:name.value});
    linkSave.disabled = false;
    if (!requestIsCurrent(id,start) || !linkDialog.open) return;
    if (!result.ok) {
      linkStatus.textContent = result.error;
      return;
    }
    linking = null;
    linkDialog.close();
    if (intent === 'pending') await loadPending(id,start);
    else notice.textContent = 'Đã liên kết cửa hàng Tendoo cho MST đang chọn.';
  });
  openPending.addEventListener('click',() => void open('pending'));
  openLink.addEventListener('click',() => void open('link'));
  el('tendooPendingClose').addEventListener('click',() => pendingDialog.close());
  el('tendooLinkClose').addEventListener('click',() => linkDialog.close());
  pendingDialog.addEventListener('close',() => {
    request++;
    list.replaceChildren();
  });
  linkDialog.addEventListener('close',() => {
    if (linking) request++;
    linking = null;
    linkForm.reset();
  });
  const clearChangedScope = () => {
    if (!activeScope || requestIsCurrent(request,activeScope)) return;
    activeScope = null;
    request++;
    if (pendingDialog.open) pendingDialog.close();
    if (linkDialog.open) linkDialog.close();
    notice.textContent = '';
    list.replaceChildren();
  };
  document.addEventListener('autotax-web-user-ready',clearChangedScope);
  document.addEventListener('autotax-lite-results',clearChangedScope);
  for (const id of ['mst','mstFree']) el(id)?.addEventListener('change',clearChangedScope);
  el('tendooPendingActions').hidden = false;
})();
