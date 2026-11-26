/* AutoTax V1.2.4.18 official — movable, resizable non-modal invoice details.
 * Mirrors the 9 columns of Web #invoiceDetailDialog. No network requests.
 */
(()=>{
 'use strict';
 if(globalThis.__AutoTaxInvoiceOverlay12417)return;
 globalThis.__AutoTaxInvoiceOverlay12417=true;
 const ID='autotax-invoice-detail-12417';
 const GEOMETRY='__AutoTaxInvoiceDetailWindowGeometry12418';
 const fmt=n=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('vi-VN')+' đ':'—';
 const amount=v=>v==null||v===''?null:Number(v);
 const el=(tag,cls='',text=null)=>{
  const e=document.createElement(tag);if(cls)e.className=cls;
  if(text!==null)e.textContent=String(text);return e;
 };
 function openInvoice(data){
  if(!data||!Array.isArray(data.lines)||data.lines.length>2000)return {ok:false};
  if(globalThis.__AutoTaxInvoiceOverlayClose12417)globalThis.__AutoTaxInvoiceOverlayClose12417();
  document.getElementById(ID)?.remove();
  const host=el('div');host.id=ID;
  // This transparent host allows the underlying browser tab to remain interactive.
  host.style.cssText='position:fixed;inset:0;z-index:2147483647;pointer-events:none;font:13px/1.5 system-ui,sans-serif;color:#f4f4f7;';
  const panel=el('section');panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','Chi tiết hóa đơn');
  panel.setAttribute('aria-modal','false');
  panel.style.cssText='position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;pointer-events:auto;background:#151518;border:1px solid #656570;border-radius:15px;box-shadow:0 18px 60px #0009;width:min(1100px,calc(100vw - 24px));height:min(76dvh,720px);min-width:min(320px,calc(100vw - 16px));min-height:170px;max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);overflow:hidden;';
  const top=el('div');top.tabIndex=0;top.setAttribute('aria-label','Thanh tiêu đề: kéo để di chuyển cửa sổ, hoặc dùng phím mũi tên');
  top.style.cssText='display:flex;justify-content:space-between;align-items:center;padding:12px 15px;gap:10px;border-bottom:1px solid #444;cursor:move;touch-action:none;user-select:none;flex-shrink:0;';
  const title=el('h2','', 'Chi tiết hóa đơn');title.style.cssText='font-size:19px;font-weight:700;margin:0';
  const dragHint=el('small','', '⠿ Kéo để di chuyển');dragHint.style.cssText='font-size:11px;color:#b9b9c7;font-weight:400;white-space:nowrap';
  const titleGroup=el('div');titleGroup.style.cssText='display:flex;gap:10px;align-items:baseline;min-width:0;flex-wrap:wrap';titleGroup.append(title,dragHint);
  const controls=el('div');controls.style.cssText='display:flex;gap:7px;align-items:center;flex-shrink:0';
  const minimize=el('button','','Thu nhỏ');minimize.type='button';minimize.setAttribute('aria-pressed','false');
  minimize.style.cssText='padding:8px 10px;background:#27272b;color:#fff;border:1px solid #888;border-radius:9px;cursor:pointer';
  const maximize=el('button','','Phóng to');maximize.type='button';
  maximize.title='Phóng to hoặc khôi phục kích thước cửa sổ';
  maximize.style.cssText='padding:8px 10px;background:#27272b;color:#fff;border:1px solid #888;border-radius:9px;cursor:pointer';
  const close=el('button','','Đóng');close.type='button';
  close.style.cssText='padding:8px 16px;background:#27272b;color:#fff;border:1px solid #888;border-radius:9px;cursor:pointer;flex-shrink:0';
  const prior=document.activeElement;
  const dismiss=()=>{rememberGeometry();host.remove();document.removeEventListener('keydown',onKey);
   window.removeEventListener('resize',keepVisible);
   globalThis.__AutoTaxInvoiceOverlayClose12417=null;try{prior?.focus?.()}catch{}};
  globalThis.__AutoTaxInvoiceOverlayClose12417=dismiss;
  const onKey=e=>{if(e.key==='Escape'){e.stopPropagation();dismiss()}};
  close.addEventListener('click',dismiss);
  // Do not close when the user works in the tab behind the floating panel.
  controls.append(minimize,maximize,close);top.append(titleGroup,controls);
  const meta=el('p');
  meta.style.cssText='font-size:12px;color:#c6c6d0;margin:0;padding:12px 18px;line-height:1.65';
  meta.textContent=[`Ký hiệu / số: ${String(data.title||'—')}`,`Ngày lập: ${String(data.issuedAt||'—')}`,
   `Người bán: ${String(data.sellerName||'—')} (${String(data.sellerMst||'—')})`,
   `MST người mua: ${String(data.buyerMst||'—')}`].join('  ·  ');
  const scroller=el('div');scroller.style.cssText='overflow:auto;flex:1;min-height:90px;margin:0 15px 15px;border:1px solid #484851;border-radius:8px';
  const table=el('table');table.style.cssText='border-collapse:collapse;width:100%;min-width:1090px;font-size:12px';
  const columns=['STT','MST người bán','Tên người bán','Mã hàng hóa','Tên hàng hóa','Đơn vị tính','Thuế suất','Thành tiền chưa thuế','Thành tiền gồm thuế'];
  const thead=el('thead'),headRow=el('tr');
  for(const name of columns){const th=el('th','',name);th.style.cssText='position:sticky;top:0;background:#222229;color:#f9f9fb;text-align:left;padding:10px 9px;border-bottom:1px solid #555';headRow.append(th)}
  thead.append(headRow);const tbody=el('tbody');
  data.lines.forEach((line,i)=>{
   const pre=amount(line.thtien),tax=amount(line.tthue),sum=amount(line.ttien);
   const after=sum!==null&&Number.isFinite(sum)?sum:pre!==null&&tax!==null?pre+tax:null;
   const vals=[String(i+1),data.sellerMst||'—',data.sellerName||'—',line.ma||'—',line.ten||'—',line.dvt||'—',line.tsuat||'—',fmt(pre),fmt(after)];
   const row=el('tr');vals.forEach((v,idx)=>{const td=el('td','',v);td.style.cssText='padding:9px;border-bottom:1px solid #3e3e44;vertical-align:top;'+(idx>6?'text-align:right;white-space:nowrap':'');row.append(td)});tbody.append(row);
  });
  const tfoot=el('tfoot');
  for(const [label,value] of [['Tổng tiền thuế',data.tax],['Tổng tiền hóa đơn',data.total]]){
   const tr=el('tr'),th=el('th','',label),sum=el('th','',fmt(amount(value)));
   th.colSpan=8;th.style.cssText='text-align:right;padding:12px 9px;background:#222229;color:#fff';
   sum.style.cssText='text-align:right;padding:12px 9px;background:#222229;color:#fff;white-space:nowrap';
   tr.append(th,sum);tfoot.append(tr);
  }
  table.append(thead,tbody,tfoot);scroller.append(table);
  const grip=el('div');grip.setAttribute('role','separator');grip.setAttribute('aria-label','Kéo để thay đổi kích thước cửa sổ');
  grip.style.cssText='position:absolute;right:0;bottom:0;width:24px;height:24px;cursor:nwse-resize;touch-action:none;background:linear-gradient(135deg,transparent 55%,#9292a3 55%,#9292a3 61%,transparent 61%,transparent 73%,#9292a3 73%,#9292a3 80%,transparent 80%);';
  panel.append(top,meta,scroller,grip);host.append(panel);
  (document.body||document.documentElement).append(host);
  const viewport=()=>({width:Math.max(1,document.documentElement.clientWidth||window.innerWidth),height:Math.max(1,document.documentElement.clientHeight||window.innerHeight)});
  const number=(v,min,max)=>Math.min(Math.max(v,min),Math.max(min,max));
  const anchor=()=>{
   if(panel.style.transform==='none')return;
   const r=panel.getBoundingClientRect();
   panel.style.transform='none';panel.style.left=r.left+'px';panel.style.top=r.top+'px';
   panel.style.width=r.width+'px';panel.style.height=r.height+'px';
  };
  function keepVisible(){
   anchor();const vp=viewport(),r=panel.getBoundingClientRect();
   const width=Math.min(r.width,Math.max(180,vp.width-16));
   const height=Math.min(r.height,Math.max(90,vp.height-16));
   panel.style.width=width+'px';if(!collapsed)panel.style.height=height+'px';
   panel.style.left=number(r.left,8,vp.width-width-8)+'px';
   panel.style.top=number(r.top,8,vp.height-(collapsed?top.getBoundingClientRect().height:height)-8)+'px';
  }
  let collapsed=false,previousHeight=0,maximized=false,restoreGeometry=null;
  const rememberGeometry=()=>{
   if(maximized)return;
   const r=panel.getBoundingClientRect();
   globalThis[GEOMETRY]={left:r.left,top:r.top,width:r.width,height:collapsed?previousHeight:r.height};
  };
  const priorGeometry=globalThis[GEOMETRY];
  if(priorGeometry&&['left','top','width','height'].every(key=>Number.isFinite(priorGeometry[key]))){
   anchor();panel.style.left=priorGeometry.left+'px';panel.style.top=priorGeometry.top+'px';
   panel.style.width=priorGeometry.width+'px';panel.style.height=priorGeometry.height+'px';
   keepVisible();
  }
  maximize.addEventListener('click',()=>{
   anchor();const v=viewport();
   if(!maximized){
    const rect=panel.getBoundingClientRect();
    restoreGeometry={left:rect.left,top:rect.top,width:rect.width,height:collapsed?previousHeight:rect.height};
    if(collapsed){collapsed=false;meta.hidden=false;scroller.hidden=false;grip.hidden=false;
     panel.style.minHeight='170px';minimize.textContent='Thu nhỏ';minimize.setAttribute('aria-pressed','false');}
    maximized=true;panel.style.left='8px';panel.style.top='8px';
    panel.style.width=Math.max(180,v.width-16)+'px';panel.style.height=Math.max(170,v.height-16)+'px';
    grip.hidden=true;maximize.textContent='Khôi phục';maximize.setAttribute('aria-pressed','true');
   }else{
    maximized=false;const g=restoreGeometry;
    if(g){panel.style.left=g.left+'px';panel.style.top=g.top+'px';panel.style.width=g.width+'px';panel.style.height=g.height+'px';}
    grip.hidden=false;maximize.textContent='Phóng to';maximize.setAttribute('aria-pressed','false');
    keepVisible();rememberGeometry();
   }
  });
  minimize.addEventListener('click',()=>{
   if(maximized)maximize.click();
   anchor();collapsed=!collapsed;
   if(collapsed){previousHeight=panel.getBoundingClientRect().height;meta.hidden=true;scroller.hidden=true;grip.hidden=true;
    panel.style.height='auto';panel.style.minHeight='0';minimize.textContent='Mở rộng';}
   else{meta.hidden=false;scroller.hidden=false;grip.hidden=false;panel.style.minHeight='170px';
    panel.style.height=previousHeight+'px';minimize.textContent='Thu nhỏ';}
   minimize.setAttribute('aria-pressed',String(collapsed));keepVisible();rememberGeometry();
  });
  let gesture=null;
  const begin=(e,kind,target)=>{
   if(e.pointerType==='mouse'&&e.button!==0)return;
   if(kind==='move'&&e.target?.closest?.('button'))return;
   if(maximized)maximize.click();
   anchor();const r=panel.getBoundingClientRect();
   gesture={id:e.pointerId,kind,x:e.clientX,y:e.clientY,left:r.left,top:r.top,width:r.width,height:r.height};
   target.setPointerCapture?.(e.pointerId);e.preventDefault();
  };
  const update=e=>{
   if(!gesture||e.pointerId!==gesture.id)return;
   const g=gesture,v=viewport(),dx=e.clientX-g.x,dy=e.clientY-g.y;
   if(g.kind==='move'){
    panel.style.left=number(g.left+dx,8,v.width-g.width-8)+'px';
    panel.style.top=number(g.top+dy,8,v.height-g.height-8)+'px';
   }else if(!collapsed&&!maximized){
    panel.style.width=number(g.width+dx,Math.min(320,v.width-16),v.width-g.left-8)+'px';
    panel.style.height=number(g.height+dy,170,v.height-g.top-8)+'px';
   }
  };
  const finish=e=>{if(gesture&&gesture.id===e.pointerId){gesture=null;rememberGeometry();e.currentTarget.releasePointerCapture?.(e.pointerId)}};
  top.addEventListener('pointerdown',e=>begin(e,'move',top));
  top.addEventListener('pointermove',update);
  top.addEventListener('pointerup',finish);top.addEventListener('pointercancel',finish);
  grip.addEventListener('pointerdown',e=>{e.stopPropagation();begin(e,'resize',grip)});
  grip.addEventListener('pointermove',update);
  grip.addEventListener('pointerup',finish);grip.addEventListener('pointercancel',finish);
  top.addEventListener('keydown',e=>{
   if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||e.target!==top)return;
   anchor();const r=panel.getBoundingClientRect(),v=viewport(),step=e.shiftKey?50:16;
   const dx=e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0;
   const dy=e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0;
   panel.style.left=number(r.left+dx,8,v.width-r.width-8)+'px';
   panel.style.top=number(r.top+dy,8,v.height-r.height-8)+'px';
   rememberGeometry();e.preventDefault();
  });
  top.addEventListener('dblclick',e=>{if(!e.target?.closest?.('button'))maximize.click()});
  window.addEventListener('resize',keepVisible);
  document.addEventListener('keydown',onKey);close.focus();
  return {ok:true};
 }
 chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  if(message?.type!=='autotax-show-invoice-detail-v12417')return;
  try{sendResponse(openInvoice(message.payload))}catch(error){sendResponse({ok:false})}
 });
})();
