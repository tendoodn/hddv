/* R138 gói 4 (28/11/2026): the PDF / issuer-reference stack (~630 KB) is no longer
   parsed on page open. It loads in its original order when the user previews a PDF,
   opens "PDF gốc" or exports, and is preloaded once the page is idle. */
(()=>{'use strict';
const base=new URL('./',document.currentScript?.src||location.href);
const FILES=['issuer-reference-provider-registry.js?v=20261118standalone1','issuer-reference-core.js?v=20261118standalone1','issuer-standalone.js?v=20261119-p46-issuer-http404','pdf.js?v=20261120-test19-green-tick-always','issuer-archive.js?v=20261118source12','vinvoice-bridge.js?v=20261119-pdf-popup-bridge-a2','pdf-viewer-gestures.js?v=20261128-qa10','pdf-preview-v120a.js?v=20261128-qa10','pdf-source.js?v=20261120-web-standalone','issuer-pdf.js?v=20261120-web-standalone'];
let task=null;
function inject(name){return new Promise((resolve,reject)=>{
 const src=new URL(name,base).href;
 if([...document.scripts].some(s=>s.src===src&&s.dataset.autotaxLoaded==='1'))return resolve();
 const s=document.createElement('script');s.src=src;s.async=false;
 s.onload=()=>{s.dataset.autotaxLoaded='1';resolve()};
 s.onerror=()=>reject(Error('Không tải được bộ PDF ('+name.split('?')[0]+'). Kiểm tra mạng rồi thử lại.'));
 document.head.append(s);
});}
function load(){
 if(!task)task=(async()=>{for(const name of FILES)await inject(name);})().catch(error=>{task=null;throw error});
 return task;
}
const note=msg=>{try{const n=document.getElementById('notice');if(n&&msg){n.hidden=false;n.textContent=msg}}catch{}};
const stubs=new Set();
const lazyCall=(global,method)=>async(...args)=>{
 if(!stubs.has(window[global]))return window[global][method](...args);
 note('Đang tải bộ PDF…');
 await load();
 const real=window[global];
 if(!real||stubs.has(real))throw Error('Bộ PDF chưa khởi tạo được; làm mới trang để thử lại.');
 const n=document.getElementById('notice');if(n&&n.textContent==='Đang tải bộ PDF…'){n.hidden=true;n.textContent=''}
 return real[method](...args);
};
if(!window.WebPdfPreview){window.WebPdfPreview={open:lazyCall('WebPdfPreview','open'),openSource:lazyCall('WebPdfPreview','openSource')};stubs.add(window.WebPdfPreview);}
if(!window.IssuerPdf){window.IssuerPdf={open:lazyCall('IssuerPdf','open')};stubs.add(window.IssuerPdf);}
window.AutoTaxPdfStack=Object.freeze({load,files:FILES.slice()});
const idle=()=>(window.requestIdleCallback||(f=>setTimeout(f,1)))(()=>void load().catch(()=>{}),{timeout:8000});
if(document.readyState==='complete')setTimeout(idle,2500);else window.addEventListener('load',()=>setTimeout(idle,2500),{once:true});
})();
