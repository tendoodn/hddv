/* AutoTax R52: a fine clockwise LED with softly fading tail follows the real rounded perimeter. Original light/dark theme reference is excluded and restored separately. */
(()=>{
 'use strict';
 const ns='http://www.w3.org/2000/svg';
 const targets='#results .exports :is(#exportAllZip,#exportExcel,#exportXml,#exportHtml),'+
  'html.at-workspace-route #atSidebar :is(#atSideLogout,#extensionHeaderDownloadBtn,#appsHeaderDownloadBtn,#atSideDownloadBundle,#webLiteHeader)';
 const mounted=new WeakMap();
 const css=':host{display:block!important;position:absolute!important;inset:0!important;z-index:9!important;pointer-events:none!important}'+
 'svg{display:block!important;width:100%!important;height:100%!important;overflow:visible!important;pointer-events:none!important}'+
 'rect{fill:none!important;vector-effect:non-scaling-stroke;stroke-linecap:round;stroke-linejoin:round;stroke:var(--at-led-color,#ee3c50);stroke-width:1.45px;stroke-dasharray:9 991;animation:atLedTraceR52 3.8s linear infinite!important;animation-play-state:running!important}'+
 '@keyframes atLedTraceR52{from{stroke-dashoffset:var(--at-led-phase)}to{stroke-dashoffset:calc(var(--at-led-phase) - 1000px)}}';
 const alpha=[.91,.82,.7,.55,.41,.30,.22,.16,.10,.06,.035];
 const round=n=>Math.round(n*10)/10;
 function color(el){
  if(el.id==='atSideDownloadBundle'||el.id==='webLiteHeader')return '#22c55e';
  return '#ee3c50';
 }
 function update(el){
  const item=mounted.get(el);if(!item)return;
  const box=el.getBoundingClientRect(),w=round(box.width),h=round(box.height);
  if(w<8||h<8)return;
  const raw=getComputedStyle(el).borderTopLeftRadius.split(' ')[0];
  const radius=raw.endsWith('%')?Math.min(w,h)*parseFloat(raw)/100:parseFloat(raw);
  const rx=round(Math.max(0,Math.min(Number.isFinite(radius)?radius:0,(Math.min(w,h)-3)/2)-1.5));
  const view='0 0 '+w+' '+h;
  if(item.svg.getAttribute('viewBox')===view&&item.radius===rx)return;
  item.svg.setAttribute('viewBox',view);item.radius=rx;
  for(const rect of item.rects){
   rect.setAttribute('x',1.5);rect.setAttribute('y',1.5);
   rect.setAttribute('width',round(Math.max(2,w-3)));rect.setAttribute('height',round(Math.max(2,h-3)));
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
  const rects=alpha.map((opacity,i)=>{
   const rect=document.createElementNS(ns,'rect');
   rect.setAttribute('pathLength','1000');
   rect.style.setProperty('--at-led-phase',(-220+i*9)+'px');
   rect.style.opacity=String(opacity);
   svg.append(rect);return rect;
  });
  root.append(style,svg);el.append(host);
  el.setAttribute('data-at-led-orbit','');
  mounted.set(el,{svg,rects,radius:null});update(el);resize?.observe(el);
 }
 function scan(){document.querySelectorAll(targets).forEach(mount)}
 function init(){
  const reset=document.createElement('style');reset.id='at-led-orbit-reset-r52';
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