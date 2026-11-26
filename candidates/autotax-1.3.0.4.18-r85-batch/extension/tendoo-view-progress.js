/* AutoTax Demo r11 · verified Tendoo API timeline, one current tab only. */
(()=>{
 'use strict';
 if(location.origin!=='https://seller-v3.tendoo.vn'||
    !location.pathname.startsWith('/goods/inventory/import-book')||
    window.__AutoTaxTendooWatchR11)return;
 // Viewing saved order details must NEVER replay the import timeline.
 if(new URLSearchParams(location.search).get('dialog')==='ImportBookDetails')return;
 window.__AutoTaxTendooWatchR11=true;
 chrome.runtime.sendMessage({type:'autotax-demo-tendoo-watch-bootstrap'}).then(binding=>{
  if(!binding?.ok)return;
  const host=document.createElement('section');
  host.id='autotax-demo-watch-r11';
  host.style.cssText='position:fixed;z-index:2147483600;right:14px;top:80px;width:min(390px,92vw);max-height:calc(100dvh - 115px);overflow-y:auto;background:white;color:#182d40;border:2px solid #168266;border-radius:13px;padding:14px;box-shadow:0 7px 22px #1235;font:13px/1.55 system-ui;';
  const title=document.createElement('strong');title.textContent='AutoTax Demo · Theo dõi nhập hàng NHÁP';
  const desc=document.createElement('p');
  desc.textContent='Theo dõi thao tác tương ứng với API thật; không giả lập click hoặc tự bấm Hoàn thành trên Tendoo.';
  desc.style.cssText='font-size:12px;color:#526a7c;margin:6px 0 10px';
  const phases=[
    ['prepare','Chuẩn bị phiên Tendoo'],
    ['upload','Chọn Excel · tải lên Tendoo'],
    ['preview','Đọc dòng hàng và SKU'],
    ['supplier','Tìm / tạo nhà cung cấp'],
    ['price','Tính giá và thuế'],
    ['precheck','Kiểm tra trước khi lưu'],
    ['save','Bấm Lưu phiếu (API nháp)'],
    ['done','Tendoo xác nhận phiếu nháp']
  ];
  const stepper=document.createElement('ol');
  stepper.style.cssText='list-style:none;padding:0;margin:4px 0 11px;display:grid;gap:5px';
  const stepEls=phases.map(([key,label],index)=>{
    const li=document.createElement('li');
    li.style.cssText='display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:9px;background:#f4f7fa;color:#526273;border:1px solid #e0e6ee';
    const bubble=document.createElement('span');bubble.textContent=String(index+1);
    bubble.style.cssText='display:grid;place-items:center;flex:0 0 22px;height:22px;border-radius:50%;border:1px solid #becbd7;font-weight:800;font-size:11px';
    const name=document.createElement('span');name.textContent=label;name.style.cssText='font-weight:650';
    li.append(bubble,name);stepper.append(li);return {key,li,bubble,name};
  });
  const live=document.createElement('div');live.textContent='Đang chờ API thực hiện…';
  live.setAttribute('role','status');live.setAttribute('aria-live','polite');
  live.style.cssText='font-weight:700;color:#205370;padding:8px;border:1px solid #dce9f0;border-radius:8px;background:#f0f8fc;overflow-wrap:anywhere';
  const log=document.createElement('ol');log.style.cssText='padding-left:20px;max-height:135px;overflow:auto;margin:10px 0;font-size:12px;color:#546477';
  const close=document.createElement('button');close.textContent='Đóng bảng tiến trình';
  close.style.cssText='padding:7px;border:1px solid #ccd4e0;border-radius:8px;background:#f2f6f9';
  close.addEventListener('click',()=>host.remove());host.append(title,desc,stepper,live,log,close);
  let reached=0;
  const show=msg=>{
    if(!host.isConnected||msg.invoiceKey!==binding.invoiceKey)return;
    const pos=phases.findIndex(([key])=>key===msg.stage);
    if(pos>=0)reached=Math.max(reached,pos);
    const done=msg.summary?.state==='DRAFT_SAVED';
    if(done)reached=phases.length-1;
    for(let i=0;i<stepEls.length;i++){
      const entry=stepEls[i];
      const passed=done||i<reached,active=!done&&i===reached;
      entry.li.style.background=passed?'#e5f8ee':active?'#fff9dc':'#f4f7fa';
      entry.li.style.borderColor=passed?'#56ba85':active?'#d6b95a':'#e0e6ee';
      entry.li.style.color=passed?'#17643d':active?'#715000':'#526273';
      entry.bubble.textContent=passed?'✓':String(i+1);
      entry.bubble.style.borderColor=passed?'#56ba85':active?'#d6b95a':'#becbd7';
    }
    live.textContent=(msg.error?'Lỗi · ':'')+String(msg.text||'').slice(0,320);
    live.style.background=msg.error?'#ffedf0':done?'#e3faec':'#f0f8fc';
    live.style.color=msg.error?'#a41935':done?'#087443':'#205370';
    const li=document.createElement('li');li.textContent=String(msg.text||'').slice(0,320);
    if(msg.error)li.style.color='#b3233b';
    if(done)li.style.color='#117849';
    log.append(li);while(log.children.length>15)log.firstElementChild.remove();
    log.scrollTop=log.scrollHeight;
    if(done){host.remove();}
  };
  const mount=()=>{if(document.body&&!host.isConnected)document.body.append(host)};
  mount();if(!document.body)document.addEventListener('DOMContentLoaded',mount,{once:true});
  if(binding.last)show(binding.last);
  chrome.runtime.onMessage.addListener(msg=>{
    if(msg?.type==='autotax-tendoo-watch-progress')show(msg);
  });
  let dismissedOldDraft=false;
  const checkDraftDialog=()=>{
    if(dismissedOldDraft)return;
    const dialogs=[...document.querySelectorAll('[role="dialog"],[aria-modal="true"]')];
    const match=dialogs.find(el=>{
      const content=String(el.textContent||'').toLowerCase();
      return /bản nháp|ban nhap|phiếu nháp|phieu nhap/.test(content) &&
        /tiếp tục|tiep tuc|tạo mới|tao moi|đang có|dang co/.test(content);
    });
    if(!match)return;
    const cancel=[...match.querySelectorAll('button,[role="button"]')].find(el=>
      /^hủy$|^huỷ$|^cancel$/i.test(String(el.textContent||'').trim()));
    if(cancel&&!cancel.disabled){
      dismissedOldDraft=true;cancel.click();
      const li=document.createElement('li');li.textContent='Đã chọn Hủy ở hộp hỏi về bản nháp cũ. Tiếp tục nhập file mới bằng API.';
      log.append(li);
    }
  };
  const observer=new MutationObserver(checkDraftDialog);
  const body=document.body||document.documentElement;
  observer.observe(body,{childList:true,subtree:true});
  checkDraftDialog();
 }).catch(()=>{});
})();
