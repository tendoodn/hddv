/* AutoTax source PDF edge: no extension required. Public issuer APIs only.
 * Fixed origins/routes, authenticated AutoTax user, no cookies, no credentials,
 * no redirect following, bounded response, no HTML/XML-to-PDF conversion.
 * CQT and the unchanged AutoTax PDF renderer remain separate.
 */
const SUPABASE='https://lggtdlxztweyyzdcjkbg.supabase.co';
const APIKEY='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
const BASE={'misa':'https://www.meinvoice.vn','bachkhoa':'https://hdbk.pmbk.vn',
  'minvoice':'https://tracuuhoadon.minvoice.com.vn'};
const HEADERS={'cache-control':'no-store','x-content-type-options':'nosniff',
 'referrer-policy':'no-referrer','access-control-allow-origin':'https://tracuuhoadon.top',
 'vary':'Origin'};
const reply=(error,status=400)=>new Response(JSON.stringify({ok:false,error}),{
 status,headers:{...HEADERS,'content-type':'application/json; charset=utf-8'}});
const ms=v=>String(v??'').replace(/\D/g,'').slice(0,13);
const codeValid=v=>/^[a-zA-Z0-9_-]{6,120}$/.test(v);
async function boundedPdf(response){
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
  return boundedPdf(await getUpstream(source.href));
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
  if(!['misa','minvoice','bachkhoa'].includes(String(payload?.provider||'')))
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
