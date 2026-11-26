/* AutoTax 1.2.4.25 TEST: limited-origin in-tab overlay, never a Chrome popup window.
 * injected by our service worker only on existing permitted first-party tabs.
 * The page cannot access the closed ShadowRoot or the extension iframe DOM.
 */
(()=>{
 'use strict';
 if(window!==window.top)return;
 const ROOT_ID='autotax-floating-host-v12425';
 if(document.getElementById(ROOT_ID))return;
 const root=document.createElement('div');root.id=ROOT_ID;
 root.style.cssText='all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
 const shadow=root.attachShadow({mode:'closed'});
 const style=document.createElement('style');
 style.textContent=`
  :host{all:initial}
  *{box-sizing:border-box}
  .panel{pointer-events:auto;position:fixed;right:18px;top:18px;width:clamp(330px,34vw,540px);height:min(78vh,760px);
    min-width:320px;min-height:68px;max-width:95vw;max-height:95vh;display:flex;flex-direction:column;
    resize:both;overflow:hidden;background:var(--floating-bg,#fff);border:1px solid var(--floating-line,#ced8e3);border-radius:14px;
    box-shadow:0 18px 65px #0009;color:var(--floating-fg,#172033);font:600 13px system-ui,sans-serif}
  .bar{flex:none;display:flex;align-items:center;gap:9px;padding:7px 9px;min-height:44px;
    background:var(--floating-bg,#fff);border-bottom:1px solid var(--floating-line,#ced8e3);touch-action:none;cursor:grab;user-select:none}
  .bar:active{cursor:grabbing}
  .brand{flex:1;display:flex;align-items:center;gap:8px;min-width:0;white-space:nowrap;cursor:grab;touch-action:none}
  .brand img{width:125px;max-width:100%;height:25px;object-fit:contain;flex:none;
    pointer-events:none;user-select:none;-webkit-user-drag:none;filter:drop-shadow(0 0 1px #374151) drop-shadow(0 1px 1px #374151)}
  .brand span{font:750 12px system-ui,sans-serif;min-width:0;overflow:hidden;text-overflow:ellipsis}
  button{font:700 12px system-ui,sans-serif;padding:7px 10px;border:1px solid #7da3b9;
    border-radius:8px;background:#f2f8ff;color:#16435d;cursor:pointer}
  button:focus-visible{outline:3px solid #54b8ff;outline-offset:2px}
  iframe{flex:1;display:block;width:100%;min-height:0;border:0;background:var(--floating-bg,#fff)}
  .panel.minimized{height:45px!important;min-height:45px;resize:none}
  .panel.minimized>iframe{display:none}
  .bar iframe.pin-frame{flex:0 0 54px;width:54px;height:30px;min-height:30px;background:transparent;pointer-events:auto}
  @media (max-width:600px){.panel{width:min(95vw,440px);height:76vh;right:8px;top:8px}}
 `;
 const panel=document.createElement('section');panel.className='panel';panel.setAttribute('aria-label','Cửa sổ nổi');
 const bar=document.createElement('div');bar.className='bar';
 const brand=document.createElement('div');brand.className='brand';
 const logo=document.createElement('img');
 logo.alt='AutoTax';logo.decoding='async';logo.draggable=false;
 logo.src=chrome.runtime.getURL('assets/branding/autotax-logo-browser-dark-v13.png');
 const title=document.createElement('span');title.setAttribute('role','status');
 brand.append(logo,title);
 const mini=document.createElement('button');mini.type='button';mini.textContent='Thu gọn';mini.title='Thu gọn thanh nổi';
 const viewId=crypto.randomUUID();
 const pin=document.createElement('iframe');pin.className='pin-frame';pin.title='Ghim lại vào Side Panel';pin.src=chrome.runtime.getURL('floating-pin.html?autotax-view-id='+viewId);pin.referrerPolicy='no-referrer';
 bar.append(brand,mini,pin);
 const frame=document.createElement('iframe');frame.src=chrome.runtime.getURL('index.html?autotax-floating=1&autotax-view-id='+viewId);
 frame.title='Bảng điều khiển AutoTax';frame.referrerPolicy='no-referrer';
 panel.append(bar,frame);shadow.append(style,panel);document.documentElement.append(root);
 mini.addEventListener('click',()=>{
  const collapsed=panel.classList.toggle('minimized');mini.textContent=collapsed?'Hiện':'Thu gọn';
 });
 let drag=null;
 bar.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.target.closest('button'))return;
  event.preventDefault();
  const bounds=panel.getBoundingClientRect();
  drag={x:event.clientX,y:event.clientY,left:bounds.left,top:bounds.top};
  panel.style.left=bounds.left+'px';panel.style.top=bounds.top+'px';panel.style.right='auto';
  bar.setPointerCapture(event.pointerId);
 });
 bar.addEventListener('pointermove',event=>{
  if(!drag)return;
  const width=panel.offsetWidth,height=panel.offsetHeight;
  const left=Math.max(0,Math.min(innerWidth-width,drag.left+event.clientX-drag.x));
  const top=Math.max(0,Math.min(innerHeight-height,drag.top+event.clientY-drag.y));
  panel.style.left=left+'px';panel.style.top=top+'px';
 });
 const stop=()=>{drag=null};bar.addEventListener('pointerup',stop);bar.addEventListener('pointercancel',stop);
 chrome.runtime.onMessage.addListener(message=>{
  if(message?.type==='autotax-floating-hide')root.remove();
 });
})();
