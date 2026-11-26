/* AutoTax Demo — the first-party Tendoo UI owns upload, validation and inventory commits.
 * Never calls private Tendoo APIs with copied tokens, never submits a purchase order.
 */
(() => {
  'use strict';
  if (location.origin !== 'https://seller-v3.tendoo.vn' ||
      !location.pathname.startsWith('/goods/inventory/import-book')) return;
  // R10 uses the background API. Do not mount legacy UI automation unless a
  // specific legacy import token is present; prevents double imports.
  if (!new URLSearchParams(location.search).has('autotax_import')) return;
  if (window.__AutoTaxTendooDemoActive) return;
  window.__AutoTaxTendooDemoActive = true;
  // Tendoo can replace ?autotax_import=... with ?dialog=ImportBookCreate.
  // Always recover the verified token using the tab binding in the extension.
  let token = '';


  const host = document.createElement('aside');
  host.id = 'autotax-tendoo-demo-helper';
  host.setAttribute('aria-label', 'AutoTax hỗ trợ nhập hàng');
  host.style.cssText = 'position:fixed;right:16px;top:75px;z-index:2147483647;background:#fff;color:#213247;border:2px solid #e70027;border-radius:12px;box-shadow:0 6px 24px #0004;padding:13px;width:min(355px,92vw);font:14px/1.5 system-ui';
  const heading = document.createElement('strong');
  heading.textContent = 'AutoTax Demo · Nhập kho Tendoo';
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  message.style.cssText = 'margin:9px 0 12px;white-space:pre-line';
  const action = document.createElement('button');
  action.type = 'button';
  action.textContent = 'Chạy lại bước nhập Excel';
  action.disabled = true;
  const finish = document.createElement('button');
  finish.type = 'button';
  finish.textContent = 'Đóng hướng dẫn';
  for (const button of [action, finish]) {
    button.style.cssText = 'border:0;border-radius:8px;padding:9px;cursor:pointer;font:inherit;margin:0 6px 0 0';
  }
  action.style.background = '#e70027';
  action.style.color = '#fff';
  finish.style.background = '#e9eef3';
  finish.style.color = '#152330';
  finish.addEventListener('click', () => host.remove());
  host.append(heading, message, action, finish);
  if (document.body) document.body.append(host);
  else document.addEventListener('DOMContentLoaded', () => document.body.append(host), {once:true});

  let invoiceFile = null, running = false, step = '';
  const normalize = text => String(text || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi');
  let lastNotified = '';
  const note = (text, error=false) => {
    message.textContent = text;
    if(token && text!==lastNotified) {
      lastNotified = text;
      chrome.runtime.sendMessage({
        type:'autotax-demo-tendoo-progress',token,text,error
      }).catch(()=>{});
    }
  };
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => !!el && !!el.isConnected && !!el.getClientRects().length &&
    getComputedStyle(el).visibility !== 'hidden';
  const enabled = el => visible(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true';
  const allButtons = () => [...document.querySelectorAll('button,[role="button"]')]
    .filter(el => !host.contains(el));
  const findButton = (label, requireEnabled=true) => allButtons().find(el => {
    const text = normalize(el.innerText || el.textContent);
    return (text === normalize(label) || text.startsWith(normalize(label) + ' ')) &&
      (requireEnabled ? enabled(el) : visible(el));
  });
  const activeText = () => {
    const dialogs = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')]
      .filter(el => visible(el)).map(el => el.innerText || '');
    return dialogs.find(txt => /kết quả import|xác nhận thanh toán/i.test(txt)) ||
      document.body?.innerText || '';
  };
  async function waitUntil(predicate, timeout=25000, interval=250) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const found = predicate();
      if (found) return found;
      await sleep(interval);
    }
    return null;
  }
  function findExcelInput() {
    const inputs=[...document.querySelectorAll('input[type="file"]')]
      .filter(el=>!host.contains(el) &&
        !/(?:image|png|jpeg|jpg|webp|pdf)/i.test(el.accept||''));
    // Tendoo's upload component may have an empty accept attribute.
    const candidates=inputs.filter(el=>/(?:xls|xlsx|excel|spreadsheet)/i.test(el.accept||''));
    const all=candidates.length?candidates:inputs;
    return all.find(el=>el.closest('[role="dialog"],[aria-modal="true"],.ant-modal,.modal'))||
      all.find(el=>visible(el.parentElement)||visible(el))||all[0]||null;
  }
  async function openImportForm() {
    step = 'create';
    // If a full page navigation occurred on "Tạo nhập hàng", the new page
    // already has the create dialog open; never click the create button twice.
    const createAlreadyOpen = new URLSearchParams(location.search).get('dialog') ===
      'ImportBookCreate';
    if (!createAlreadyOpen && !findButton('Nhập từ file')) {
      note('Đang bấm Tạo nhập hàng trên Tendoo…');
      const create = await waitUntil(() => findButton('Tạo nhập hàng'), 30000);
      if (!create) throw Error('Không tìm thấy nút Tạo nhập hàng trên Tendoo.');
      create.click();
    }
    step = 'open-import';
    note('Đã mở phiếu. Đang tìm và bấm Nhập từ file…');
    const importButton = await waitUntil(() => findButton('Nhập từ file'), 30000);
    if (!importButton) throw Error('Tendoo chưa hiển thị nút Nhập từ file trong phiếu.');
    importButton.click();
  }
  function attachFile(input) {
    const transfer = new DataTransfer();
    transfer.items.add(invoiceFile);
    const setFiles=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'files')?.set;
    if(setFiles)setFiles.call(input,transfer.files);
    else input.files=transfer.files;
    input.dispatchEvent(new Event('input', {bubbles:true}));
    input.dispatchEvent(new Event('change', {bubbles:true}));
    if (!input.files?.length) throw Error('Tendoo chưa nhận tệp Excel.');
  }
  async function uploadAndPreview() {
    step = 'upload';
    note('Đang tìm khu vực Upload file trong cửa sổ “Xử lý tải file”…');
    const input = await waitUntil(findExcelInput, 22000);
    if (!input) throw Error('Chưa tìm thấy bộ nhận file XLSX của Tendoo. Hãy mở Nhập từ file và bấm Chạy lại.');
    attachFile(input);
    note('Đã chuyển '+invoiceFile.name+' vào biểu mẫu. Đang đợi Tendoo nhận file…');
    const execute = await waitUntil(() => findButton('Thực hiện'), 45000);
    if (!execute) throw Error('Tendoo chưa bật nút Thực hiện. Hãy kiểm tra tệp đã tải lên trong hộp thoại.');
    step = 'execute';
    note('Tệp đã sẵn sàng. Đang yêu cầu Tendoo xử lý và xem trước Excel…');
    execute.click();
  }
  async function checkImportResult() {
    step = 'verify';
    const result = await waitUntil(() => {
      const txt = activeText();
      return /kết quả import/i.test(txt) ? txt : null;
    }, 60000);
    if (!result) throw Error('Không nhận được kết quả nhập Excel. Kiểm tra thông báo của Tendoo.');
    const success = /xử lý thành công\s*(\d+)/i.exec(result);
    const failed = /xử lý thất bại\s*(\d+)/i.exec(result);
    const successCount = success ? Number(success[1]) : NaN;
    const failureCount = failed ? Number(failed[1]) : NaN;
    if (!(successCount > 0 && failureCount === 0))
      throw Error('Tendoo chưa xác nhận 100% dòng hàng hợp lệ ('+
        (Number.isFinite(successCount) ? successCount : '?')+' thành công, '+
        (Number.isFinite(failureCount) ? failureCount : '?')+
        ' lỗi). Không tự chuyển sang bước ghi kho.');
    note('Tendoo báo '+successCount+' dòng hàng thành công, 0 lỗi. Đang chuyển sang xác nhận phiếu…');
    step = 'complete';
    const complete = await waitUntil(() => findButton('Hoàn thành'), 20000);
    if (!complete) throw Error('Không tìm thấy nút Hoàn thành; hãy kiểm tra kết quả nhập.');
    complete.click();
    const confirmation = await waitUntil(() => {
      const text = activeText();
      return /xác nhận thanh toán/i.test(text) || findButton('Xác nhận & tạo phiếu', false);
    }, 18000);
    if (!confirmation) throw Error('Đã kiểm tra nhập Excel nhưng chưa đến màn xác nhận thanh toán.');
    step = 'confirmation';
    note('Đã chuẩn bị phiếu nhập thành công.\nChọn Trả đủ, Trả 50% hoặc Ghi nợ trên Tendoo; kiểm tra tiền, thuế, nhà cung cấp rồi BẤM “Xác nhận & tạo phiếu”. AutoTax không tự tạo phiếu thật.');
  }
  async function proceed() {
    if (running || !invoiceFile) return;
    running = true;
    action.disabled = true;
    try {
      if (step === 'confirmation') return;
      // Tendoo may keep hidden <input type="file"> in the DOM before the
      // "Nhập từ file" dialog opens. Presence of an input is NOT readiness.
      // The visible "Thực hiện" button is a reliable marker of that dialog.
      if (!findButton('Thực hiện',false)) await openImportForm();
      await uploadAndPreview();
      await checkImportResult();
    } catch (error) {
      note('Dừng tại bước '+(step || 'khởi tạo')+': '+error.message+'\nCó thể bấm Chạy lại bước nhập Excel.',true);
    } finally { running=false; action.disabled=false; }
  }
  action.addEventListener('click', proceed);
  async function bootstrap(){
    let reason='Chưa nhận được phiên nhập hàng từ AutoTax.';
    for(let attempt=0;attempt<30;attempt++){
      try{
        const binding=await chrome.runtime.sendMessage({type:'autotax-demo-tendoo-bootstrap'});
        if(binding?.ok && /^[0-9a-f-]{36}$/i.test(binding.token||'')){
          token=binding.token;
          return binding;
        }
        if(binding?.error)reason=binding.error;
      }catch(error){reason=error.message||String(error)}
      await sleep(400);
    }
    throw Error(reason+' Hãy quay lại Add-on và bấm Nhập hàng lần nữa.');
  }
  note('Đang khôi phục phiên nhập hàng AutoTax cho tab Tendoo…');
  bootstrap()
    .then(()=>chrome.runtime.sendMessage({type:'autotax-demo-tendoo-consume',token}))
    .then(result => {
      if (!result?.ok || !Array.isArray(result.bytes) || !/\.xlsx$/i.test(result.filename || ''))
        throw Error(result?.error || 'Không nhận được dữ liệu XLSX hợp lệ.');
      if (result.bytes.length > 5*1024*1024) throw Error('File nhập vượt giới hạn 5 MB của Demo.');
      invoiceFile = new File([new Uint8Array(result.bytes)], result.filename, {
        type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      action.disabled = false;
      note('Đã nhận Excel '+invoiceFile.name+'. Đang mở giao diện nhập hàng Tendoo…');
      void proceed();
    })
    .catch(error => note('Không nạp được dữ liệu từ AutoTax: '+error.message,true));
})();
