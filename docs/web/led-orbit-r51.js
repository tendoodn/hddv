/* AutoTax R51: a luminous segment traces the actual rounded SVG border.
 * Shadow DOM isolates the tracer from legacy button and pseudo-element CSS.
 * UI only: never touches invoice data, downloads, tokens or PDF rendering. */
(()=>{
 'use strict';
 const ns='http://www.w3.org/2000/svg';
 const targets='#results .exports :is(#exportAllZip,#exportExcel,#exportXml,#exportHtml),'+
  'html.at-workspace-route #atSidebar :is(#atSideLogout,#extensionHeaderDownloadBtn,#appsHeaderDownloadBtn,#atSideDownloadBundle,#webLiteHeader,#atSidebarThemeToggle)';
 const mounted=new WeakMap();
 const css=':host{display:block!important;position:absolute!important;inset:0!important;z-index:9!important;pointer-events:none!important;overflow:visible!important}'+
 'svg{display:block!important;width:100%!important;height:100%!important;overflow:visible!important;pointer-events:none!important}'+
 'rect{fill:none!important;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round;stroke-dashoffset:0;animation:atLedTrace 1.85s linear infinite!important;animation-play-state:running!important}'+
 'rect.trace{stroke:var(--at-led-color,#ff304e);stroke-width:3;stroke-dasharray:125 875;filter:drop-shadow(0 0 2px var(--at-led-color,#ff304e))}'+
 'rect.glint{stroke:#fff;stroke-width:1.7;stroke-dasharray:18 982}'+
 '@keyframes atLedTrace{from{stroke-dashoffset:0}to{stroke-dashoffset:-1000}}';
 const round=n=>Math.round(n*10)/10;
 function color(el){
  if(el.id==='atSidebarThemeToggle')return '#eab308';
  if(el.id==='atSideDownloadBundle'||el.id==='webLiteHeader')return '#22c55e';
  return '#ff304e';
 }
 function update(el){
  const item=mounted.get(el);if(!item)return;
  const box=el.getBoundingClientRect(),w=round(box.width),h=round(box.height);
  if(w<8||h<8)return;
  const raw=getComputedStyle(el).borderTopLeftRadius.split(' ')[0];
  const radius=raw.endsWith('%')?Math.min(w,h)*parseFloat(raw)/100:parseFloat(raw);
  const rx=round(Math.min(Math.max(0,radius||0),Math.min(w,h)/2)-Math.min(1,Math.max(0,radius||0)));
  const view='0 0 '+w+' '+h;
  if(item.svg.getAttribute('viewBox')===view&&item.radius===rx)return;
  item.svg.setAttribute('viewBox',view);item.radius=rx;
  for(const rect of item.rects){
   rect.setAttribute('x',2);rect.setAttribute('y',2);
   rect.setAttribute('width',round(w-4));rect.setAttribute('height',round(h-4));
   rect.setAttribute('rx',rx);rect.setAttribute('ry',rx);
  }
 }
 const resize=typeof ResizeObserver==='function'?new ResizeObserver(entries=>{
  for(const item of entries)update(item.target);
 }):null;
 function mount(el){
  if(mounted.has(el))return;
  const host=document.createElement('span');host.className='at-led-orbit-host';
  host.setAttribute('aria-hidden','true');host.style.setProperty('--at-led-color',color(el));
  const root=host.attachShadow({mode:'open'});
  const style=document.createElement('style');style.textContent=css;
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
  svg.setAttribute('preserveAspectRatio','none');
  const rects=['trace','glint'].map(name=>{
   const rect=document.createElementNS(ns,'rect');
   rect.setAttribute('class',name);rect.setAttribute('pathLength','1000');
   svg.append(rect);return rect;
  });
  root.append(style,svg);el.append(host);
  el.setAttribute('data-at-led-orbit','');
  mounted.set(el,{svg,rects,radius:null});update(el);resize?.observe(el);
 }
 function scan(){document.querySelectorAll(targets).forEach(mount)}
 function init(){
  const reset=document.createElement('style');reset.id='at-led-orbit-reset-r51';
  reset.textContent='[data-at-led-orbit]::after{content:none!important;display:none!important}';
  document.head.append(reset);scan();
  document.addEventListener('autotax-sidebar-profile-changed',scan);
  const sidebar=document.getElementById('atSidebar');
  if(sidebar&&typeof MutationObserver==='function'){
   const observer=new MutationObserver(changes=>{
    if(changes.some(change=>[...change.addedNodes].some(node=>node.nodeType===1&&
     !(node.classList?.contains('at-led-orbit-host')))))scan();
   });
   observer.observe(sidebar,{childList:true,subtree:true});
  }
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
 else init();
})();