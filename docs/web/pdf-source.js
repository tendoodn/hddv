/* User-selected PDF: original issuer bytes, otherwise existing AutoTax renderer.
 * The CQT-source-PDF tier is intentionally disabled. PDF rendering stays unchanged. */
(()=>{
'use strict';
const MAX_PDF=12*1024*1024;
const MAX_PAYLOAD=24*1024*1024;
const inFlight=new Map();
const clock=()=>globalThis.performance?.now?.()??Date.now();
const validPdf=bytes=>bytes instanceof Uint8Array&&bytes.byteLength>=5&&
 bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45;
const isSourcePdf=bytes=>validPdf(bytes)&&bytes.byteLength<=MAX_PDF;
const invoiceContext=app=>JSON.stringify([app.getAccount?.()?.id||'',app.getMst?.()||'']);
const bridge=()=>window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;

function lookupFor(row,detail){
 const head=detail?.head||{};
 const base={
  ...window.HDDT.originalLookup(row,head),
  templateCode:head.khmshdon||row.khmshdon,
  date:head.nlap||row.tdlap,
  ngcnhat:head.ngcnhat||head.NgcNhat||row.ngcnhat,
  msttcgp:head.msttcgp||head.MSTTCGP||row.msttcgp,
  providerInvoiceId:head.providerInvoiceId||head.dlhhdon||head.idhhdon||row.providerInvoiceId||'',
  qrCode:head.qrCode||head.qrcode||row.qrCode||''
 };
 // The GDT list can omit the seller MST while the authenticated XML/detail
 // contains it. The standalone issuer registry must receive the same
 // authoritative seller identity used by the Add-on.
 const sourceRow={...row,nbmst:head.nbmst||row.nbmst||
  (row.kind==='sold'?window.WebInvoiceApp?.getMst?.():''),
  nmmst:head.nmmst||row.nmmst,
  khhdon:head.khhdon||row.khhdon,shdon:head.shdon||row.shdon};
 return window.AutoTaxIssuerStandalone?.enrich?.(sourceRow,detail,base)||base;
}

function taxPdfFromDetail(row,detail){
 if(!detail)return null;
 // A real PDF returned directly from the tax portal has priority over any
 // XML/HTML generated printout. A null 'taxPdf' must NOT hide actual ZIP files.
 if(isSourcePdf(detail.taxPdf))return detail.taxPdf;
 const files=detail.files||{};
 const xmlCount=Object.keys(files).filter(name=>/\.xml$/i.test(name)).length;
 if(!Object.keys(files).some(name=>/\.pdf$/i.test(name)))return null;
 // A single PDF belongs to this invoice only when the matched source XML
 // exists; otherwise require a unique series + number filename match.
 const matchedXml=!!detail.xml&&xmlCount===1;
 const bytes=window.HDDT.sourcePdfFromInvoiceFiles?.(files,row,{matchedXml});
 return isSourcePdf(bytes)?bytes:null;
}

function directLink(link,providerDeclared=false){
 try{
  const url=new URL(link);
  if(url.protocol==='https:'&&!url.username&&!url.password&&(!url.port||url.port==='443')&&
     window.IssuerPortals?.describe(url.href)&&
     (providerDeclared||/\.(?:pdf|zip)$/i.test(url.pathname)||
      /\/(?:download|export)[^/]*|\/pdf(?:\/|$)|format=(?:pdf|zip)/i.test(url.pathname+url.search)))return url.href;
 }catch{/* Provider registry or an assisted lookup can still be used. */}
 return '';
}

async function readDirect(url,row,lookup){
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),12000);
 try{
  // A direct <a> download on the issuer portal uses the browser's
  // existing same-site session. An omit-only CORS request can return 404
  // even when the very same link downloads a PDF successfully. Try the
  // browser-authorized issuer session first; CORS still enforces isolation.
  let response;
  try{
   response=await fetch(url,{credentials:'include',mode:'cors',redirect:'error',
    signal:controller.signal,cache:'no-store'});
  }catch(firstError){
   // Public issuer endpoints may accept anonymous CORS but reject credentialed
   // requests. Both attempts are read-only and remain bound to an official URL.
   response=await fetch(url,{credentials:'omit',mode:'cors',redirect:'error',
    signal:controller.signal,cache:'no-store'});
  }
  if(!response.ok)throw Error('HTTP '+response.status+' từ nhà phát hành.');
  if(Number(response.headers.get('content-length'))>MAX_PAYLOAD)
   throw Error('PDF/ZIP vượt 24 MB.');
  let bytes;
  if(response.body){
   const reader=response.body.getReader();
   const parts=[];
   let length=0;
   for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    length+=value.byteLength;
    if(length>MAX_PAYLOAD){await reader.cancel();throw Error('PDF/ZIP vượt 24 MB.')}
    parts.push(value);
   }
   bytes=new Uint8Array(length);
   let offset=0;
   for(const part of parts){bytes.set(part,offset);offset+=part.byteLength}
  }else{
   bytes=new Uint8Array(await response.arrayBuffer());
   if(bytes.byteLength>MAX_PAYLOAD)throw Error('PDF/ZIP vượt 24 MB.');
  }
  if(bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4){
   const result=await window.AutoTaxIssuerArchive.extractPdf(bytes,{
    series:row.khhdon,number:row.shdon,sellerMst:row.nbmst,
    providerInvoiceId:lookup.providerInvoiceId,lookupCode:lookup.code
   });
   bytes=result.pdf;
  }
  if(!isSourcePdf(bytes))throw Error('Nhà phát hành chưa trả về PDF hợp lệ.');
  return bytes;
 }finally{clearTimeout(timeout)}
}

async function resolveInvoice(row,app,context,{useAddon=false}={}){
 const started=clock(),failures=[];
 let detailMs=0,issuerMs=0,sourceMethod='',sourceHost='';
 // Independent Web/Lite/PWA PDF and ZIP never require or wait for Chrome.
 // An extension may be opted into explicitly by a future standalone control,
 // but it is not an implicit prerequisite for PDF output.
 const addon=useAddon===true?bridge():null;
 let detail=app.peekDetail?.(row);
 if(detail?.error)detail=null;
 let lookup=lookupFor(row,detail);
 const sourceRow=()=>{
  const h=detail?.head||{};
  return {...row,nbmst:h.nbmst||row.nbmst||
   (row.kind==='sold'?app.getMst?.():''),nmmst:h.nmmst||row.nmmst,
   khhdon:h.khhdon||row.khhdon,shdon:h.shdon||row.shdon};
 };
 const ensureContext=()=>{
  if(invoiceContext(app)!==context)throw Error('Tài khoản hoặc MST đã thay đổi. Hãy chọn lại hóa đơn.');
 };
 const result=(origin,bytes)=>{ensureContext();return {origin,bytes,lookup,detail,reason:failures.join('; '),
  sourceMethod,sourceHost,
  timings:{detailMs:Math.round(detailMs),issuerMs:Math.round(issuerMs),totalMs:Math.round(clock()-started)}}};
 const trySource=async(label,get)=>{
  ensureContext();
  const start=clock();
  try{
   const bytes=await get();
   return isSourcePdf(bytes)?bytes:null;
  }catch(error){
   failures.push(label+': '+(error.message||String(error)));
   return null;
  }finally{issuerMs+=clock()-start}
 };
 const triedLinks=new Set(),triedStandalone=new Set();
 const tryStandalone=async()=>{
  const api=window.AutoTaxIssuerStandalone;
  const provider=String(lookup.providerId||'');
  if(!api?.fetchOriginal||!['misa','bachkhoa','minvoice','viettel','hilo',
    'ts24','minhkhang','vinhhy','vnisc','icorp'].includes(provider))return null;
  // Minh Khang and Vinh Hy use verified issuer document IDs instead of the
  // short lookup code; Bách Khoa uses the seller/template/series/number.
  if(!['bachkhoa','minhkhang','vinhhy'].includes(provider)&&!lookup.code)return null;
  if(['minhkhang','vinhhy'].includes(provider)&&!lookup.providerInvoiceId)return null;
  const invoice=sourceRow();
  const key=JSON.stringify([provider,lookup.code,lookup.templateCode,lookup.providerInvoiceId,
   invoice.nbmst,invoice.khhdon,invoice.shdon]);
  if(triedStandalone.has(key))return null;
  triedStandalone.add(key);
  const pdf=await trySource('Web độc lập không cần Add-on',()=>api.fetchOriginal(sourceRow(),app,lookup));
  if(pdf){
   sourceMethod='web-public-issuer-api';
   sourceHost=({
    misa:'www.meinvoice.vn',
    minvoice:'tracuuhoadon.minvoice.com.vn',
    bachkhoa:'hdbk.pmbk.vn',
    viettel:'vinvoice.viettel.vn',
    hilo:'tracuuhddt78.hilo.com.vn',
    ts24:'tracuu.xuathoadon.vn',minhkhang:'hoadondientuvat.com',
    vinhhy:'ehoadondientu.com',vnisc:'invoice.abcsys.vn',icorp:'hddt.bizzi.vn'
   })[provider]||'';
  }
  return pdf;
 };
 const tryLink=async()=>{
  // Use provider-derived official direct PDFs instead of just the homepage.
  // TS24, Minh Khang, Vinh Hy, VNISC and iCorp may expose these routes
  // when a genuine lookup code/providerInvoiceId is present.
  // This MUST be the same official URL shown by the working button
  // 'Tải PDF gốc trực tiếp (không Add-on)' in issuer-pdf.js.
  // Previously the ZIP path never attempted that nativeUrl at all.
  const officialNative=window.AutoTaxIssuerStandalone?.nativeUrl?.(sourceRow(),lookup)||'';
  const sources=[directLink(officialNative,true),
   directLink(lookup.directPdfUrl,true),directLink(lookup.link)];
  for(const url of sources){
   if(!url||triedLinks.has(url))continue;
   triedLinks.add(url);
   const pdf=await trySource('PDF nhà phát hành',()=>readDirect(url,sourceRow(),lookup));
   if(pdf){sourceMethod='official-direct-url';sourceHost=new URL(url).hostname;return pdf}
  }
  return null;
 };
 const tryProvider=async()=>{
  if(!addon?.matches?.(lookup,sourceRow(),detail))return null;
  const pdf=await trySource('Add-on',()=>addon.fetchProvider?.(sourceRow(),app,lookup));
  if(pdf){sourceMethod='addon-issuer-registry';sourceHost='';}
  return pdf;
 };

 const tryMisaAddon=async()=>{
  const provider=[lookup.providerId,lookup.name,lookup.providerName].filter(Boolean).join(' ');
  const code=String(lookup.code||lookup.secretCode||'').trim();
  if(!/misa|meinvoice/i.test(provider)||!/^[a-z0-9_-]{6,64}$/i.test(code)||
     !addon?.fetchMisa||!addon?.matches?.(lookup,sourceRow(),detail))return null;
  const pdf=await trySource('MISA DownloadHandler qua Add-on',
   ()=>addon.fetchMisa(sourceRow(),app,code));
  if(pdf){sourceMethod='addon-misa-source-bytes';sourceHost='www.meinvoice.vn'}
  return pdf;
 };

 // Prefer issuer PDF bytes already verified and captured in this account's
 // Add-on cache. This avoids a redundant network request (up to 12 seconds)
 // when the user has already downloaded the same real invoice.
 // Both cache and direct URL are still classified as publisher originals.
 let bytes=null;
 // The installed Add-on may already have the verified original bytes. Read
 // that account-scoped cache BEFORE a slow unauthenticated issuer request:
 // this is the main Web/Add-on parity route for authenticated supplier PDFs.
 if(addon?.matches?.(lookup,sourceRow(),detail)){
  bytes=await trySource('Bộ nhớ PDF gốc của Add-on',()=>addon.retrieve?.(sourceRow(),app,lookup));
  if(bytes){sourceMethod='addon-verified-cache';return result('issuer',bytes)}
 }
 // An installed Add-on may have a valid publisher session that the
 // unauthenticated Cloudflare public issuer API cannot use (its 404 is not
 // proof that a signed original doesn't exist). Try the account-scoped
 // Add-on route before the public API whenever publisher evidence is known.
 const providerKnown=!!(lookup.code||lookup.secretCode||
   lookup.providerInvoiceId||lookup.directPdfUrl);
 if(providerKnown&&addon?.matches?.(lookup,sourceRow(),detail)){
  bytes=await tryProvider();
  if(bytes)return result('issuer',bytes);
 }
 bytes=await tryStandalone();
 if(!bytes)bytes=await tryLink();
 if(bytes)return result('issuer',bytes);

 const lookupBefore=JSON.stringify(lookup);
 const triedProvider=!!(detail||lookup.code||lookup.secretCode||lookup.providerInvoiceId);
 bytes=await tryMisaAddon();
 if(bytes)return result('issuer',bytes);
 if(triedProvider&&!providerKnown){
  bytes=await tryProvider();
  if(bytes)return result('issuer',bytes);
 }
 if(!detail){
  ensureContext();
  const detailStart=clock();
  try{detail=await app.fetchDetail(row)}
  catch(error){failures.push('Dữ liệu cổng Thuế: '+(error.message||String(error)))}
  finally{detailMs+=clock()-detailStart}
  ensureContext();
  if(detail)lookup=lookupFor(row,detail);
 }
 // Detail may supply the issuer token absent in the list row. Retry the
 // cache, public fixed routes and Add-on registry before rendering any PDF.
 if(addon?.matches?.(lookup,sourceRow(),detail)){
  bytes=await trySource('PDF gốc đã nhận sau chi tiết',()=>addon.retrieve?.(sourceRow(),app,lookup));
  if(bytes){sourceMethod='addon-verified-cache';return result('issuer',bytes)}
 }
 bytes=await tryStandalone();
 if(!bytes)bytes=await tryLink();
 if(!bytes)bytes=await tryMisaAddon();
 if(!bytes&&(!triedProvider||JSON.stringify(lookup)!==lookupBefore))bytes=await tryProvider();
 if(!bytes&&addon?.hasAddon&&!(await addon.hasAddon().catch(()=>false)))
  failures.push('Cầu nối Add-on PDF gốc: không khả dụng trong trình duyệt hoặc tài khoản này.');
 if(bytes)return result('issuer',bytes);

 // Skip CQT PDF source. The requested fallback is PDF dựng AutoTax.
 // Last fallback: reuse the EXACT existing AutoTax PDF renderer (no
 // template, watermark, signature or styling changes in this module).
 // 3in1's HTML->Chromium converter is deliberately not used here: its
 // output is reconstructed, not an official PDF returned by the tax portal.
 if(detail&&window.Pdf?.buildInvoicePdf){
  ensureContext();
  const startedRender=clock();
  try{
   const rebuilt=await window.Pdf.buildInvoicePdf(row,detail,lookup);
   ensureContext();
   if(!isSourcePdf(rebuilt))throw Error('PDF dựng vượt 12 MB hoặc không hợp lệ.');
   sourceMethod='autotax-existing-renderer';sourceHost='';
   return result('rendered',rebuilt);
  }catch(error){failures.push('PDF dựng AutoTax: '+(error.message||String(error)))}
  finally{detailMs+=clock()-startedRender}
 }
 if(!failures.length)failures.push('Chưa lấy được PDF gốc nhà phát hành hoặc PDF dựng AutoTax.');
 return result('',null);
}

function resolve(row,app=window.WebInvoiceApp,options={}){
 const context=invoiceContext(app);
 const key=JSON.stringify([context,options.useAddon===true,row.kind,row.form,row.nbmst,row.nmmst,
  row.khmshdon,row.khhdon,row.shdon]);
 if(!inFlight.has(key)){
  const pending=resolveInvoice(row,app,context,options).finally(()=>inFlight.delete(key));
  inFlight.set(key,pending);
 }
 return inFlight.get(key);
}

window.AutoTaxPdfSource=Object.freeze({resolve,lookupFor,validPdf,taxPdfFromDetail});
})();
