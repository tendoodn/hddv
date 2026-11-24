/* AutoTax source PDF edge: no extension required. Public issuer APIs only.
 * Fixed origins/routes, authenticated AutoTax user, no cookies, no credentials,
 * no redirect following, bounded response, no HTML/XML-to-PDF conversion.
 * CQT and the unchanged AutoTax PDF renderer remain separate.
 */
const SUPABASE='https://lggtdlxztweyyzdcjkbg.supabase.co';
const APIKEY='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
const BASE={'misa':'https://www.meinvoice.vn','bachkhoa':'https://hdbk.pmbk.vn',
  'minvoice':'https://tracuuhoadon.minvoice.com.vn',
  'hilo':'https://tracuuhddt78.hilo.com.vn',
  'viettel':'https://vinvoice.viettel.vn'};
const HEADERS={'cache-control':'no-store','x-content-type-options':'nosniff',
 'referrer-policy':'no-referrer','access-control-allow-origin':'https://tracuuhoadon.top',
 'vary':'Origin'};
const reply=(error,status=400)=>new Response(JSON.stringify({ok:false,error}),{
 status,headers:{...HEADERS,'content-type':'application/json; charset=utf-8'}});
const ms=v=>String(v??'').replace(/\D/g,'').slice(0,13);
const codeValid=v=>/^[a-zA-Z0-9_-]{6,120}$/.test(v);
async function boundedPdf(response,onEmpty){
 if(!response?.ok)return null;
 const cap=24*1024*1024;
 if(Number(response.headers.get('content-length')||0)>cap)return null;
 const reader=response.body?.getReader(),parts=[];let size=0;
 if(reader){
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;
   if(size>cap){await reader.cancel();return null}
   parts.push(value);
  }
 }else{
  const part=new Uint8Array(await response.arrayBuffer());
  if(part.length>cap)return null;parts.push(part);size=part.length;
 }
 if(size===0)onEmpty?.();
 const bytes=new Uint8Array(size);let offset=0;
 for(const part of parts){bytes.set(part,offset);offset+=part.length}
 const pdf=bytes.length>=5&&bytes[0]===37&&bytes[1]===80&&
   bytes[2]===68&&bytes[3]===70&&bytes[4]===45;
 const zip=bytes.length>=4&&bytes[0]===80&&bytes[1]===75&&
   bytes[2]===3&&bytes[3]===4;
 return pdf&&size<=12*1024*1024?{bytes,kind:'pdf'}:zip?{bytes,kind:'zip'}:null;
}
async function getUpstream(url,options={}){
 return fetch(url,{redirect:'manual',cache:'no-store',
  headers:{accept:'application/pdf,application/zip,application/octet-stream,*/*;q=0.5'},
  signal:AbortSignal.timeout(18000),...options});
}
// Some documented issuer endpoints return a JSON wrapper containing the
// official PDF bytes. Never accept an arbitrary third-party file URL.
function jsonPdfBytes(value){
 const raw=String(value||'').replace(/^data:application\/pdf;base64,/i,'').replace(/\s+/g,'');
 if(raw.length<8||raw.length>Math.ceil(12*1024*1024/3)*4+16||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(raw))return null;
 try{
  const data=atob(raw);
  if(data.length<5||data.length>12*1024*1024||data.slice(0,5)!=='%PDF-')return null;
  return {bytes:Uint8Array.from(data,c=>c.charCodeAt(0)),kind:'pdf'};
 }catch{return null}
}
function findPath(node,level=0){
 if(level>5||!node||typeof node!=='object')return '';
 for(const [key,value] of Object.entries(node)){
  if(/^path$/i.test(key)&&typeof value==='string'&&value.length<1800)return value;
  if(value&&typeof value==='object'){const s=findPath(value,level+1);if(s)return s}
 }
 return '';
}
async function retrieve(payload){
 const provider=String(payload.provider||''),code=String(payload.code||'').trim();
 const seller=ms(payload.sellerMst),series=String(payload.series||'').trim().slice(0,60);
 const invoiceNumber=String(payload.invoiceNumber||'').replace(/\D/g,'').slice(0,20);
 if(provider==='misa'){
  if(!codeValid(code))return null;
  const source=new URL('/tra-cuu/DownloadHandler.ashx',BASE.misa);
  source.searchParams.set('Type','pdf');source.searchParams.set('Code',code);
  const direct=await getUpstream(source.href,{signal:AbortSignal.timeout(5000)});
  let empty=false;
  const pdf=await boundedPdf(direct,()=>{empty=true});
  if(pdf)return pdf;
  // MISA documents a separate time-token download URL. Only retry an
  // empty successful response; never retry a CAPTCHA page, denial or 429.
  if(!empty||direct.status!==200||/html/i.test(direct.headers.get('content-type')||''))return null;
  const tokenResponse=await getUpstream('https://meinvoice.vn/tra-cuu/GetRequestTimeEnCode',{
   headers:{accept:'text/plain,application/json'},signal:AbortSignal.timeout(3000)
  });
  if(!tokenResponse.ok||Number(tokenResponse.headers.get('content-length')||0)>4096||
     /html/i.test(tokenResponse.headers.get('content-type')||''))return null;
  const reader=tokenResponse.body?.getReader();
  if(!reader)return null;
  const decoder=new TextDecoder();let raw='',size=0;
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;
   if(size>4096){await reader.cancel();return null}
   raw+=decoder.decode(value,{stream:true});
  }
  raw+=decoder.decode();
  // Official ViewInvoice browser example: Substring(55,8).
  // https://doc.meinvoice.vn/ticket/Document/ViewInvoice.html
  const ext=raw.slice(55,63);
  if(!/^[A-Za-z0-9_-]{8}$/.test(ext)||/<\s*(?:html|!doctype|script)\b|captcha/i.test(raw))return null;
  const documented=new URL('https://download.meinvoice.vn/downloadhandler.ashx');
  documented.searchParams.set('type','pdf');
  documented.searchParams.set('code',code);
  documented.searchParams.set('viewer','1');
  documented.searchParams.set('ext',ext);
  return boundedPdf(await getUpstream(documented.href,{signal:AbortSignal.timeout(7000)}));
 }
 if(provider==='minvoice'){
  if(!codeValid(code)||!/^\d{10}(?:\d{2,3})?$/.test(seller))return null;
  const source=new URL('/api/Search/SearchInvoice',BASE.minvoice);
  source.searchParams.set('masothue',seller);
  source.searchParams.set('sobaomat',code);
  source.searchParams.set('type','PDF');
  source.searchParams.set('inchuyendoi','false');
  return boundedPdf(await getUpstream(source.href));
 }
 // 3in1's fixed, publicly callable source contracts. These are
 // candidate routes; issuer-side authentication/CAPTCHA may still be required.
 if(provider==='hilo'){
  if(!codeValid(code)||!/^(?:\d{10}|\d{12}|\d{13})$/.test(seller))return null;
  return boundedPdf(await getUpstream(BASE.hilo+'/api/tracuu/download-pdf',{
   method:'POST',headers:{'content-type':'application/json','accept':'application/pdf,application/octet-stream'},
   body:JSON.stringify({maTraCuu:code,mst:seller})
  }));
 }
 if(provider==='viettel'){
  if(!codeValid(code)||!/^(?:\d{10}|\d{12}|\d{13})$/.test(seller)||
     !/^[A-Z0-9._-]{3,60}$/i.test(series)||!invoiceNumber)return null;
  const payloadBody=JSON.stringify({supplierTaxCode:seller,invoiceCode:code,
   invoiceNo:series+invoiceNumber,code});
  for(const endpoint of [
   '/services/einvoice-search-service/api/invoices/view-pdf',
   '/utilities/invoice-search/export-pdf'
  ]){
   try{
    const response=await getUpstream(BASE.viettel+endpoint,{
     method:'POST',headers:{'content-type':'application/json','accept':'application/pdf,application/json,*/*'},
     body:payloadBody
    });
    if(!response.ok)continue;
    const mime=String(response.headers.get('content-type')||'');
    if(/^application\/json/i.test(mime)){
     if(Number(response.headers.get('content-length')||0)>17*1024*1024)continue;
     const body=await response.text();
     if(body.length>17*1024*1024)continue;
     let parsed;try{parsed=JSON.parse(body)}catch{continue}
     const pdf=jsonPdfBytes(parsed?.fileBase64||parsed?.pdfBase64||parsed?.data);
     if(pdf)return pdf;
    }else{
     const pdf=await boundedPdf(response);
     if(pdf)return pdf;
    }
   }catch{/* Try only the two fixed official endpoints. */}
  }
  return null;
 }
 // Fixed public original-PDF routes derived from the supplied hd goc.zip
 // provider registry. URLs are reconstructed server-side, never supplied as
 // arbitrary fetch destinations by the client.
 if(provider==='ts24'){
  if(!codeValid(code))return null;
  const url='https://tracuu.xuathoadon.vn/invoice/download/pdf/1/'+encodeURIComponent(code);
  return boundedPdf(await getUpstream(url));
 }
 if(provider==='minhkhang'){
  const id=String(payload.providerInvoiceId||'').replace(/^_/, '').trim();
  if(!/^(?:\\d{10}|\\d{12}|\\d{13})$/.test(seller)||
     !/^[A-Za-z0-9_-]{16,180}$/.test(id))return null;
  const insertAt=seller.length+4;
  const adjusted=id.length>insertAt&&id[insertAt]!=='_'?
   id.slice(0,insertAt)+'_'+id.slice(insertAt):id;
  return boundedPdf(await getUpstream(
   'https://hoadondientuvat.com/Account/GenerateFile.aspx?type=pdf&r=ct_'+
   encodeURIComponent(adjusted)));
 }
 if(provider==='vinhhy'){
  const id=String(payload.providerInvoiceId||'').replace(/^_/, '').trim();
  if(!/^[A-Za-z0-9_-]{16,180}$/.test(id))return null;
  const adjusted=id.length>14&&id[14]!=='_'?id.slice(0,14)+'_'+id.slice(14):id;
  return boundedPdf(await getUpstream(
   'https://ehoadondientu.com/Account/GenerateFile.aspx?r=ct_'+
   encodeURIComponent(adjusted)+'&type=pdf'));
 }
 if(provider==='vnisc'){
  if(!codeValid(code))return null;
  return boundedPdf(await getUpstream(
   'https://invoice.abcsys.vn/Invoice/ViewPDF?InvoiceNumber='+encodeURIComponent(code)));
 }
 if(provider==='icorp'){
  // Only the explicit Bizzi ERP provider route shipped in the source registry.
  if(!codeValid(code))return null;
  return boundedPdf(await getUpstream(
   'https://hddt.bizzi.vn/erp/rest/s1//iam-entry/invoices/'+
   encodeURIComponent(code)+'/pdf'));
 }
 if(provider==='bachkhoa'){
  const template=Number(String(payload.templateCode||'').replace(/\D/g,''));
  const number=Number(invoiceNumber);
  if(!Number.isSafeInteger(template)||template<1||template>999999||
     !Number.isSafeInteger(number)||number<1||!/^\d{10}(?:\d{2,3})?$/.test(seller)||
     !/^[A-Z0-9._-]{3,60}$/i.test(series))return null;
  const response=await fetch(BASE.bachkhoa+'/api/HoaDonDienTu/TraCuuBySoHoaDon',{
   method:'POST',redirect:'manual',cache:'no-store',
   headers:{accept:'application/json','content-type':'application/json'},
   body:JSON.stringify({kyHieuMauSoHoaDon:template,kyHieuHoaDon:series,soHoaDon:number,maSoThue:seller}),
   signal:AbortSignal.timeout(12000)
  });
  if(!response.ok||!/^application\/json/i.test(response.headers.get('content-type')||''))return null;
  const raw=await response.text();
  if(raw.length>150000)return null;
  let json;try{json=JSON.parse(raw)}catch{return null}
  const path=findPath(json);if(!path)return null;
  let url;try{url=new URL(path,BASE.bachkhoa)}catch{return null}
  if(url.origin!==BASE.bachkhoa||url.username||url.password||url.port||
     !decodeURIComponent(url.pathname).toLowerCase().includes(series.toLowerCase()))return null;
  return boundedPdf(await getUpstream(url.href));
 }
 return null;
}
export async function onRequestPost({request}){
 try{
  if(new URL(request.url).hostname!=='tracuuhoadon.top'||
     request.headers.get('origin')!=='https://tracuuhoadon.top')
   return reply('origin_not_allowed',403);
  if(Number(request.headers.get('content-length')||0)>3000)return reply('payload_too_large',413);
  const authorization=request.headers.get('authorization')||'';
  if(!/^Bearer [A-Za-z0-9_.-]+$/i.test(authorization))
   return reply('autotax_login_required',401);
  const user=await fetch(SUPABASE+'/auth/v1/user',{
   headers:{authorization,apikey:APIKEY},
   signal:AbortSignal.timeout(7000),redirect:'manual'
  });
  if(!user.ok)return reply('autotax_session_expired',401);
  const input=await request.text();
  if(input.length>3000)return reply('payload_too_large',413);
  const payload=JSON.parse(input);
  if(!['misa','minvoice','bachkhoa','hilo','viettel','ts24','minhkhang','vinhhy','vnisc','icorp'].includes(String(payload?.provider||'')))
   return reply('provider_requires_official_portal',422);
  const found=await retrieve(payload);
  if(!found)return reply('issuer_has_not_returned_source_pdf',404);
  const digest=await crypto.subtle.digest('SHA-256',found.bytes);
  const sha=[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
  return new Response(found.bytes,{status:200,headers:{...HEADERS,
   'content-type':found.kind==='pdf'?'application/pdf':'application/zip',
   'x-autotax-source':'issuer-'+payload.provider,
   'x-autotax-sha256':sha,
   'content-disposition':'inline'}});
 }catch(error){
  return reply(error?.name==='TimeoutError'?'issuer_upstream_timeout':'issuer_upstream_unavailable',504);
 }
}
export async function onRequestOptions({request}){
 return new Response(null,{status:204,headers:{...HEADERS,
  'access-control-allow-methods':'POST,OPTIONS',
  'access-control-allow-headers':'authorization,content-type'}});
}
