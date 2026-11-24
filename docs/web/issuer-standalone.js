/* Source-only original PDF for AutoTax Web/Lite/PWA/Android — NO Add-on required.
 * Shares the EXACT hd goc.zip TVAN/seller registry and provider core.
 * Public issuer PDF bytes arrive from a fixed-origin Cloudflare Pages Function
 * when CORS blocks the browser; authenticated/CAPTCHA portals open at issuer.
 * Never classifies rendered XML/HTML as an original PDF.
 */
(()=>{
'use strict';
const MAX=24*1024*1024;
const clean=v=>String(v??'').replace(/\D/g,'');
const safeUrl=value=>{
 try{
  const url=new URL(String(value||''));
  return url.protocol==='https:'&&!url.username&&!url.password&&
    (!url.port||url.port==='443')?url.href:'';
 }catch{return ''}
};
// Recover PDF-source references from the original GDT XML when list/detail
// metadata omitted them. Keep only lookup identifiers, never export XML itself
// or send it to another provider.
function xmlIssuerReferences(detail){
 const result={code:'',secretCode:'',link:'',providerInvoiceId:'',qrCode:''};
 const bytes=detail?.xml;
 if(!(bytes instanceof Uint8Array)||bytes.byteLength>3*1024*1024)return result;
 let xml='';
 try{xml=new TextDecoder('utf-8').decode(bytes)}catch{return result}
 const unescape=s=>String(s||'').replace(/&amp;/g,'&').trim();
 const tag=label=>{
  const pattern=new RegExp('<(?:[\\w.-]+:)?'+label+'(?:\\s[^>]*)?>\\s*([^<]{1,1000})\\s*<\\/(?:[\\w.-]+:)?'+label+'>','i');
  return unescape(xml.match(pattern)?.[1]||'');
 };
 const valid=s=>/^[A-Za-z0-9_./-]{4,150}$/.test(s);
 for(const key of ['MaTraCuu','MTCuu','MTC','LookupCode','Fkey','FKey',
  'SearchKey','KeySearch','MaNhanHoaDon']){
  const value=tag(key);if(valid(value)&&!result.code)result.code=value;
 }
 for(const key of ['MaBiMat','MaSoBiMat','MaBaoMat','SecretCode','SecurityCode']){
  const value=tag(key);if(valid(value)&&!result.secretCode)result.secretCode=value;
 }
 for(const key of ['PortalLink','LookupUrl','TraCuuURL','LinkTraCuu','DiaChiTraCuu','DCTC']){
  result.link ||= safeUrl(tag(key));
 }
 const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[đĐ]/g,'d').toLowerCase().replace(/[^a-z0-9]/g,'');
 const pairs=/<(?:[\w.-]+:)?TTin\b[^>]*>[\s\S]*?<(?:[\w.-]+:)?TTruong\b[^>]*>([^<]{1,120})<\/(?:[\w.-]+:)?TTruong>[\s\S]{0,500}?<(?:[\w.-]+:)?DLieu\b[^>]*>([^<]{1,2048})<\/(?:[\w.-]+:)?DLieu>[\s\S]*?<\/(?:[\w.-]+:)?TTin>/gi;
 for(const found of xml.matchAll(pairs)){
  const key=normalize(found[1]),value=unescape(found[2]);
  if(/(?:linktracuu|tracuutai|dctc|portal|website|url)/.test(key))
   result.link ||= safeUrl(value);
  else if(/(?:bimat|baomat|secret|security)/.test(key)&&valid(value))
   result.secretCode ||= value;
  else if(/(?:matracuu|matcuu|matc|fkey|searchkey|lookup|keysearch|manhanhoadon)/.test(key)&&valid(value))
   result.code ||= value;
 }
 result.providerInvoiceId=String(xml.match(/<(?:[\w.-]+:)?DLHDon\b[^>]*\bId\s*=\s*["']([^"']{6,160})["']/i)?.[1]||'').replace(/^_/,'');
 result.qrCode=(tag('QRCode')||tag('DLQRCode')).slice(0,750);
 return result;
}
const rawInvoice=(row={},detail=null,lookup={})=>({
 ...row,...(detail?.head||{}),...((detail?.head||{}).dlhdon||{}),
 link:lookup.link||'',lookup:{link:lookup.link||'',
  code:lookup.code||lookup.secretCode||'',secretCode:lookup.secretCode||''},
 lookupCode:lookup.code||lookup.secretCode||'',
 ngcnhat:lookup.ngcnhat||row.ngcnhat||'',
 msttcgp:lookup.msttcgp||row.msttcgp||'',
 providerInvoiceId:lookup.providerInvoiceId||'',
 qrcode:lookup.qrCode||''
});
// Reject object-valued metadata (DLHDon can be a parsed XML object).
// It must not mask a real issuer document ID recovered from XML or the row.
function issuerDocumentId(...candidates){
 for(const value of candidates){
  if(typeof value!=='string')continue;
  const id=value.trim();
  if(/^[A-Za-z0-9_-]{6,180}$/.test(id))return id;
 }
 return '';
}
function enrich(row,detail,base={}){
 const source=xmlIssuerReferences(detail);
 const result={...base,
  code:base.code||source.code||source.secretCode||'',
  secretCode:base.secretCode||source.secretCode||'',
  link:base.link||source.link||'',
  providerInvoiceId:issuerDocumentId(base.providerInvoiceId,source.providerInvoiceId,detail?.head?.providerInvoiceId,detail?.head?.idhhdon,row?.providerInvoiceId),
  qrCode:base.qrCode||source.qrCode||''};
 const core=window.InvoiceCore;
 if(!core?.normalizeInvoice)return result;
 try{
  const parsed=core.normalizeInvoice(rawInvoice(row,detail,result));
  let provider=parsed.provider||{};
  if(provider.id==='unknown'&&result.name){
   const name=String(result.name).toLowerCase();
   const aliases=[
    [/misa|meinvoice/,'misa'],[/m-invoice|minvoice/,'minvoice'],
    [/bách khoa|bach khoa|pmbk/,'bachkhoa'],[/viettel|sinvoice/,'viettel'],
    [/vnpt/,'vnpt'],[/easyinvoice|softdreams/,'easyinvoice'],
    [/bkav/,'bkav'],[/wintech|wininvoice/,'wintech'],
    [/hilo/,'hilo'],[/cyberbill/,'cyberbill'],[/thái sơn|thai son|thaison/,'thaison']
   ];
   const hinted=aliases.find(([pattern])=>pattern.test(name))?.[1];
   const hint=core.PROVIDERS.find(p=>p.id===hinted)||
    core.PROVIDERS.find(p=>String(p.name).toLowerCase()===name);
   if(hint)provider=core.providerWithFallback(hint,result.code||parsed.lookupCode,{
    sellerTaxCode:clean(row?.nbmst),providerInvoiceId:result.providerInvoiceId||parsed.providerInvoiceId
   });
  }
  const isTrustedOfficial=url=>{
   const href=safeUrl(url);
   if(!href)return '';
   try{
    const host=new URL(href).hostname;
    const current=safeUrl(base.link);
    const currentHost=current?new URL(current).hostname:'';
    // Hostname provenance: the current invoice's official portal or a URL
    // supplied by its seller/TVAN mapping. No generic arbitrary URL fetch.
    const seller=clean(row?.nbmst);
    const sellerRec=core.PROVIDER_REGISTRY?.sellers?.[seller]||
      core.PROVIDER_REGISTRY?.sellers?.[seller.slice(0,10)];
    const tvancode=String(base.ngcnhat||'');
    const official=[currentHost];
    for(const candidate of [sellerRec,core.PROVIDER_REGISTRY?.tvan?.[tvancode]]){
     if(candidate?.lookupUrl)try{official.push(new URL(candidate.lookupUrl).hostname)}catch{}
    }
    return official.includes(host)||window.IssuerPortals?.describe(href)?href:'';
   }catch{return ''}
  };
  result.providerId=provider.id||'unknown';
  result.name=result.name||provider.name||'';
  result.link=safeUrl(result.link)||isTrustedOfficial(provider.lookupUrl)||'';
  result.code=String(result.code||parsed.lookupCode||result.secretCode||'').trim().slice(0,300);
  result.secretCode=String(result.secretCode||'').trim().slice(0,150);
  result.providerInvoiceId=issuerDocumentId(result.providerInvoiceId,parsed.providerInvoiceId);
  result.directPdfUrl=isTrustedOfficial(provider.directPdfUrl)||'';
  if(!result.link&&result.providerId==='misa')result.link='https://www.meinvoice.vn/tra-cuu/';
 }catch(error){console.warn('[AutoTax] Registry PDF lookup:',error?.message||error)}
 return result;
}
function nativeUrl(row,lookup={}){
 const provider=String(lookup.providerId||'');
 const code=String(lookup.code||'').trim();
 const seller=clean(row?.nbmst);
 if(provider==='misa'&&/^[a-zA-Z0-9_-]{6,120}$/.test(code)){
  const target=new URL('https://www.meinvoice.vn/tra-cuu/DownloadHandler.ashx');
  target.searchParams.set('Type','pdf');target.searchParams.set('Code',code);
  return target.href;
 }
 if(provider==='minvoice'&&/^[a-zA-Z0-9_-]{6,120}$/.test(code)&&
   /^(?:\d{10}|\d{12}|\d{13})$/.test(seller)){
  const u=new URL('https://tracuuhoadon.minvoice.com.vn/api/Search/SearchInvoice');
  u.searchParams.set('masothue',seller);u.searchParams.set('sobaomat',code);
  u.searchParams.set('type','PDF');u.searchParams.set('inchuyendoi','false');
  return u.href;
 }
 if(lookup.directPdfUrl){
  const url=safeUrl(lookup.directPdfUrl);
  if(url&&/\.(?:pdf|zip)$/i.test(new URL(url).pathname)||
     url&&/\/(?:download|export)[^/]*|\/pdf(?:\/|$)|[?&](?:type|format)=pdf/i.test(url))return url;
 }
 return '';
}
function portalUrl(row,lookup={}){
 const link=safeUrl(lookup.link);
 if(link)return link;
 const id=String(lookup.providerId||'');
 const base={misa:'https://www.meinvoice.vn/tra-cuu/',
  bachkhoa:'https://hdbk.pmbk.vn/',minvoice:'https://tracuuhoadon.minvoice.com.vn/'};
 return base[id]||'';
}
async function bytesOf(response,lookup,row){
 if(!response.ok){
  // The Cloudflare function returns 404 when an unauthenticated public
  // publisher route has no usable bytes. This is NOT proof that the invoice
  // does not have an original PDF on the authenticated issuer website.
  let reason='';
  if(/application\/json/i.test(response.headers.get('content-type')||'')){
   try{
    const body=await response.text();
    if(body.length<2048)reason=String(JSON.parse(body)?.error||'');
   }catch{}
  }
  if(response.status===404&&reason==='issuer_has_not_returned_source_pdf')
   throw Error('API công khai nhà phát hành không trả PDF; cần phiên tra cứu nhà phát hành/tiện ích Add-on (HTTP 404).');
  throw Error('Đường lấy PDF nhà phát hành phản hồi HTTP '+response.status+
   (reason?' ('+reason+')':'')+'.');
 }
 if(Number(response.headers.get('content-length')||0)>MAX)
  throw Error('Tệp PDF/ZIP nguồn vượt giới hạn 24 MB.');
 const parts=[];let size=0;
 if(response.body){
  const reader=response.body.getReader();
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;
   if(size>MAX){await reader.cancel();throw Error('Tệp PDF/ZIP quá lớn.')}
   parts.push(value);
  }
 }else{
  const value=new Uint8Array(await response.arrayBuffer());
  size=value.byteLength;if(size>MAX)throw Error('Tệp PDF/ZIP quá lớn.');parts.push(value);
 }
 const data=new Uint8Array(size);let offset=0;
 for(const p of parts){data.set(p,offset);offset+=p.byteLength}
 const zip=data.length>=4&&data[0]===80&&data[1]===75&&data[2]===3&&data[3]===4;
 const pdf=zip?(await window.AutoTaxIssuerArchive.extractPdf(data,{
  series:row.khhdon,number:row.shdon,sellerMst:row.nbmst,
  providerInvoiceId:lookup.providerInvoiceId,lookupCode:lookup.code
 })).pdf:data;
 if(pdf.length<5||pdf.length>12*1024*1024||pdf[0]!==37||
  pdf[1]!==80||pdf[2]!==68||pdf[3]!==70||pdf[4]!==45)
  throw Error('Nhà phát hành chưa trả PDF hợp lệ.');
 const upstreamHash=response.headers.get('x-autotax-sha256');
 if(upstreamHash&&globalThis.crypto?.subtle){
  const checksum=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
  const hash=[...checksum].map(n=>n.toString(16).padStart(2,'0')).join('');
  if(hash!==upstreamHash)throw Error('Hash nguồn PDF/ZIP từ cổng không khớp.');
 }
 return pdf;
}
async function fetchOriginal(row,app,lookup={}){
 const provider=String(lookup.providerId||'');
 if(!['misa','minvoice','bachkhoa','viettel','hilo','ts24',
  'minhkhang','vinhhy','vnisc','icorp'].includes(provider))return null;
 const client=app?.getClient?.();
 if(!client?.auth?.getSession)return null;
 const session=(await client.auth.getSession()).data?.session;
 if(!session?.access_token)return null;
 const payload={provider,code:String(lookup.code||'').trim(),
  sellerMst:clean(row?.nbmst),series:String(row?.khhdon||''),
  invoiceNumber:String(row?.shdon??''),
  templateCode:String(lookup.templateCode||row?.khmshdon||''),
  providerInvoiceId:String(lookup.providerInvoiceId||'').slice(0,180)};
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),24000);
 try{
  const response=await fetch('/api/issuer-pdf',{
   method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',
   headers:{'authorization':'Bearer '+session.access_token,'content-type':'application/json'},
   body:JSON.stringify(payload),signal:controller.signal
  });
  return await bytesOf(response,lookup,row);
 }finally{clearTimeout(timer)}
}
window.AutoTaxIssuerStandalone=Object.freeze({enrich,fetchOriginal,nativeUrl,portalUrl});
})();
