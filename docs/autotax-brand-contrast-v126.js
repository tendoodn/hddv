/* AutoTax 1.2.30.4.8: select wordmark for the header's computed surface. */
(()=>{
'use strict';
const ext=location.protocol==='chrome-extension:';
const ink=ext?'./autotax-wordmark-ink-v12418.svg':'/assets/autotax-wordmark-ink-v12418.svg';
const white=ext?'./autotax-wordmark-white-v12418.svg':'/assets/autotax-wordmark-white-v12418.svg';
function surface(img){
 let node=img.closest('header,.topbar')||img.parentElement;
 for(let i=0;node&&i<12;node=node.parentElement,i++){
  const c=getComputedStyle(node).backgroundColor;
  const a=/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s\/]+([\d.]+))?/.exec(c||'');
  if(a&&Number(a[4]??1)>=.75)return [+a[1],+a[2],+a[3]];
 }
 return [255,255,255];
}
function dark(rgb){
 const l=c=>{const v=c/255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4)};
 return .2126*l(rgb[0])+.7152*l(rgb[1])+.0722*l(rgb[2])<.32;
}
function update(){
 for(const img of document.querySelectorAll('img.autotax-wordmark')){
  // Exact supplied v13 PNG is managed by brand-browser-v13, never replace it.
  if(/autotax-logo-browser-(light|dark)-v13\.png/.test(img.getAttribute('src')||''))continue;
  img.closest('picture')?.querySelectorAll('source').forEach(s=>s.remove());
  const desired=dark(surface(img))?white:ink;
  if(img.getAttribute('src')!==desired)img.setAttribute('src',desired);
 }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',update,{once:true});else update();
window.addEventListener('pageshow',update);
window.addEventListener('autotax-theme-change',update);
const watch=new MutationObserver(update);
watch.observe(document.documentElement,{attributes:true,attributeFilter:['class','style','data-theme']});
if(document.body)watch.observe(document.body,{attributes:true,attributeFilter:['class','style','data-theme']});
})();
