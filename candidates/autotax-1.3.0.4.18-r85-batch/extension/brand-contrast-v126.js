/* AutoTax 1.2.30.4.11: select wordmark for the header's computed surface. */
(()=>{
'use strict';
const ext=location.protocol==='chrome-extension:';
const ink='./assets/branding/autotax-logo-browser-light-v13.png';
const white='./assets/branding/autotax-logo-browser-dark-v13.png';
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
  img.closest('picture')?.querySelectorAll('source').forEach(s=>s.remove());
  const floating=new URLSearchParams(location.search).get('autotax-floating')==='1';
  const desired=floating||dark(surface(img))?white:ink;
  if(floating)img.style.setProperty('filter','drop-shadow(0 0 1px #374151) drop-shadow(0 1px 1px #374151)','important');
  if(img.getAttribute('src')!==desired)img.setAttribute('src',desired);
 }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',update,{once:true});else update();
window.addEventListener('pageshow',update);
try{matchMedia('(prefers-color-scheme: dark)').addEventListener('change',update)}catch{}
const watch=new MutationObserver(update);
watch.observe(document.documentElement,{attributes:true,attributeFilter:['class','style','data-theme']});
if(document.body)watch.observe(document.body,{attributes:true,attributeFilter:['class','style','data-theme']});
})();
