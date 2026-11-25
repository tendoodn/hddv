/* AutoTax TNCN Bridge – service worker.
   Talks ONLY to https://tracuunnt.gdt.gov.vn with the user's own network and
   cookie jar. Never solves CAPTCHA, never stores identifiers or results. */
importScripts('gdt-parse.js');
const BASE='https://tracuunnt.gdt.gov.vn/tcnnt/';
const PAGES={personal:'mstcn.jsp',business:'mstdn.jsp'};
const ALLOWED_PAGE=/^https:\/\/(?:www\.)?tracuuhoadon\.top\/mst|^https:\/\/(?:[a-z0-9-]+\.)?tracuuhoadon\.pages\.dev\/mst/;

async function gdtFetch(url,init={}){
 const res=await fetch(url,{credentials:'include',cache:'no-store',redirect:'follow',
  signal:AbortSignal.timeout(20000),...init});
 if(new URL(res.url).origin!=='https://tracuunnt.gdt.gov.vn')throw new Error('official_external_redirect_blocked');
 return res;
}
function toDataUrl(bytes,type){
 let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
 return 'data:'+type+';base64,'+btoa(s);
}
async function captcha(kind){
 const page=BASE+PAGES[kind];
 let html;
 try{const r=await gdtFetch(page);if(!r.ok)throw new Error('official_page_http_'+r.status);html=await r.text()}
 catch(e){throw new Error(String(e.message||'').startsWith('official_')?e.message:'official_page_network_unavailable')}
 const src=self.AutoTaxGdtParse.captchaSrc(html)||'captcha.png?uid=';
 const url=new URL(src,page);
 if(url.origin!=='https://tracuunnt.gdt.gov.vn')throw new Error('official_invalid_captcha_url');
 url.searchParams.set('uid',String(Date.now()));
 const r=await gdtFetch(url.toString(),{headers:{Accept:'image/*'}});
 const type=(r.headers.get('content-type')||'image/png').split(';')[0];
 if(!r.ok||!type.startsWith('image/'))throw new Error('official_captcha_unavailable');
 const bytes=new Uint8Array(await r.arrayBuffer());
 if(bytes.length<50||bytes.length>500000)throw new Error('official_captcha_invalid_size');
 return {image:toDataUrl(bytes,type),session:'bridge'};
}
async function lookup(kind,identifier,code){
 const n=self.AutoTaxGdtParse.normalize(identifier);
 if(!n)throw new Error('invalid_tax_code');
 if(!/^[0-9A-Za-z]{3,12}$/.test(String(code||'')))throw new Error('captcha_required');
 const body=new URLSearchParams({cm:'cm',mst:n.display,fullname:'',address:'',cmt:'',captcha:code});
 const r=await gdtFetch(BASE+PAGES[kind],{method:'POST',
  headers:{'Content-Type':'application/x-www-form-urlencoded'},body:body.toString()});
 if(r.status===429)throw new Error('official_lookup_rate_limited');
 if(!r.ok)throw new Error('official_lookup_http_'+r.status);
 return self.AutoTaxGdtParse.parseLookup(await r.text(),kind,n.display);
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||!ALLOWED_PAGE.test(sender.url||''))return false;
 const kind=msg?.kind==='business'?'business':'personal';
 const job=msg?.op==='official_captcha'?captcha(kind):
  msg?.op==='official_lookup'?lookup(kind,msg.identifier,String(msg.captcha||'').trim()):
  msg?.op==='ping'?Promise.resolve({version:chrome.runtime.getManifest().version}):
  Promise.reject(new Error('unsupported_operation'));
 job.then(data=>reply({success:true,...data}),
  e=>reply({success:false,error:String(e?.message||'bridge_failed')}));
 return true;
});
