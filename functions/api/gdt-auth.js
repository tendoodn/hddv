/* Production fallback for GDT CAPTCHA + its matching login session.
 * Cloudflare Pages Functions: never persists passwords, tokens, CAPTCHA or cookies.
 * Hard-coded GDT host and operations; requires valid AutoTax JWT on each call.
 */
const SUPABASE='https://lggtdlxztweyyzdcjkbg.supabase.co';
const APIKEY='sb_publishable_AQwqzKthtToSqBVIVUy7Kw_dzNJMkIn';
const GDT='https://hoadondientu.gdt.gov.vn';
const JSON_HEADERS={'content-type':'application/json; charset=utf-8',
  'cache-control':'no-store','x-content-type-options':'nosniff'};
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:JSON_HEADERS});
const freeInvoiceKey=row=>[row?.nbmst,row?.khmshdon,row?.khhdon,row?.shdon].map(v=>String(v??'').trim());
function filterFreePage(data,allowed,remaining){
 const field=Array.isArray(data?.datas)?'datas':Array.isArray(data?.data)?'data':null;
 if(!field)return null;
 const before=data[field].length, selected=new Set(allowed);
 const rows=data[field].filter((_,i)=>selected.has(i));
 return {...data,[field]:rows,free_quota_limited:rows.length<before,free_quota_remaining:remaining};
}
const mstValid=v=>/^(?:\d{10}|\d{12}|\d{13})$/.test(v);
const validCookie=s=>typeof s==='string'&&s.length<=3500&&
  /^[\x20-\x7E]*$/.test(s)&&!/\r|\n/.test(s)?s:'';
const cookiePairs=headers=>{
 const all=headers.getSetCookie?.()||[headers.get('set-cookie')||''];
 return all.flatMap(s=>String(s).split(/,(?=[^;,]+=)/).map(v=>v.split(';')[0].trim()))
  .filter(v=>/^[!#$%&'*+.^_`|~0-9A-Za-z-]+=[^;\r\n]{0,900}$/.test(v)).slice(0,8);
};
const upstreamHeaders=endpoint=>({
 'accept':'application/json, text/plain, */*',
 'accept-language':'vi-VN,vi;q=0.9',
 'referer':GDT+endpoint,
 'origin':GDT,
 'request-id':crypto.randomUUID(),
 'action':endpoint==='/dang-nhap'?encodeURIComponent('Đăng nhập'):'',
 'end-point':endpoint
});
export async function onRequestPost({request}){
 try{
  const origin=request.headers.get('origin');
  if(origin!=='https://tracuuhoadon.top'&&origin!=='https://www.tracuuhoadon.top')
   return reply({error:'origin_not_allowed'},403);
  if(Number(request.headers.get('content-length')||0)>14000)return reply({error:'payload_too_large'},413);
  const authorization=request.headers.get('authorization')||'';
  if(!/^Bearer [A-Za-z0-9_.-]+$/i.test(authorization))return reply({error:'autotax_sign_in_required'},401);
  const auth=await fetch(SUPABASE+'/auth/v1/user',{
   headers:{authorization,apikey:APIKEY},signal:AbortSignal.timeout(7000)
  });
  if(!auth.ok)return reply({error:'autotax_session_expired'},401);
  const raw=await request.text();
  if(raw.length>14000)return reply({error:'payload_too_large'},413);
  const input=JSON.parse(raw);
  const op=String(input?.op||'');
  if(!['captcha','authenticate','get'].includes(op))return reply({error:'unsupported_operation'},400);
  // Invoice read-only traffic stays subject to the same MST license and
  // GDT session checks as the primary Supabase gateway.
  if(op==='get'){
   const target=String(input?.url||''),taxToken=String(input?.gdtToken||'');
   if(target.length>2500||taxToken.length>5000)return reply({error:'invalid_upstream_host'},400);
   let url;try{url=new URL(target)}catch{return reply({error:'invalid_upstream_host'},400)}
   const allowed=[
    /^\/api\/security-taxpayer\/profile$/,
    /^\/api\/(?:query|sco-query)\/invoices\/(?:purchase|sold)$/,
    /^\/api\/(?:query|sco-query)\/invoices\/(?:detail|export-xml)$/
   ];
   if(url.origin!==GDT||!allowed.some(re=>re.test(url.pathname))||
     url.username||url.password)return reply({error:'upstream_path_not_allowed'},403);
   if(!taxToken)return reply({error:'gdt_sign_in_required'},401);
   let taxpayer='';
   try{
    const body=taxToken.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    const claims=JSON.parse(atob(body));
    if(claims.exp&&claims.exp*1000<Date.now())return reply({error:'gdt_sign_in_required'},401);
    taxpayer=String(claims.sub||'').replace(/\D/g,'');
   }catch{return reply({error:'gdt_sign_in_required'},401)}
   const mst=String(input.mst||'').replace(/\D/g,'');
   if(!mstValid(mst)||taxpayer!==mst)return reply({error:'gdt_mst_mismatch'},403);
   const check=await fetch(SUPABASE+'/rest/v1/rpc/addon_verify_session_mst_v33',{
    method:'POST',headers:{authorization,apikey:APIKEY,'content-type':'application/json'},
    body:JSON.stringify({p_mst:mst}),redirect:'manual',signal:AbortSignal.timeout(9000)
   });
   if(!check.ok)return reply({error:'autotax_entitlement_unavailable'},403);
   const permitted=await check.json().catch(()=>null);
   let freeOnlyAuthorized=false;
   if(permitted?.allowed!==true){
    if(!['lite','full'].includes(input?.appSurface))return reply({error:permitted?.reason||'mst_not_authorized'},403);
    const free=await fetch(SUPABASE+'/rest/v1/rpc/autotax_tracuu_verify_v1',{
      method:'POST',headers:{authorization,apikey:APIKEY,'content-type':'application/json'},
      body:JSON.stringify({p_mst:mst}),redirect:'manual',signal:AbortSignal.timeout(9000)
    }).catch(()=>null);
    if(!free?.ok)return reply({error:'tracuu_entitlement_required'},403);
    const tier=await free.json().catch(()=>null);
    if(tier?.allowed!==true||tier?.can_export!==false)
      return reply({error:tier?.reason||'tracuu_entitlement_required',bound_mst:tier?.bound_mst||null},403);
    if(!tier?.bound_mst && !/\/invoices\/(?:purchase|sold)$/.test(url.pathname)&&url.pathname!=='/api/security-taxpayer/profile')
      return reply({error:'tracuu_mst_not_bound'},403);
    freeOnlyAuthorized=true;
   }
   const freeQuota=async(keys,claim)=>{const rr=await fetch(SUPABASE+'/rest/v1/rpc/autotax_free_invoice_quota_v120',{method:'POST',headers:{authorization,apikey:APIKEY,'content-type':'application/json'},body:JSON.stringify({p_mst:mst,p_keys:keys,p_claim:claim}),redirect:'manual',signal:AbortSignal.timeout(9000)});return rr.ok?await rr.json():null;};
   if(freeOnlyAuthorized&&/\/invoices\/(?:detail|export-xml)$/.test(url.pathname)){
    const quota=await freeQuota([freeInvoiceKey(Object.fromEntries(url.searchParams))],false);
    if(!quota?.allowed_indexes?.includes(0))return reply({error:'tracuu_monthly_invoice_limit'},403);
   }
   const extra=input.headers&&typeof input.headers==='object'&&!Array.isArray(input.headers)?input.headers:{};
   const h=upstreamHeaders('/tra-cuu/tra-cuu-hoa-don');
   h.authorization='Bearer '+taxToken;
   h.action=String(extra.Action||'').slice(0,220);
   for(const k of ['ckey','cvalue'])if(extra[k])h[k]=String(extra[k]).slice(0,150);
   const invoice=await fetch(url.toString(),{
    headers:h,redirect:'manual',signal:AbortSignal.timeout(60000)
   });
   if(invoice.ok&&/\/invoices\/(?:purchase|sold)$/.test(url.pathname)){
     const commit=await fetch(SUPABASE+'/rest/v1/rpc/autotax_tracuu_record_lookup_v2',{
       method:'POST',headers:{authorization,apikey:APIKEY,'content-type':'application/json'},
       body:JSON.stringify({p_mst:mst}),redirect:'manual',signal:AbortSignal.timeout(9000)
     }).catch(()=>null);
     const saved=commit?.ok?await commit.json().catch(()=>null):null;
     if(freeOnlyAuthorized&&saved?.allowed!==true){
       try{await invoice.body?.cancel()}catch{}
       return reply({error:saved?.reason||'tracuu_mst_lock_failed',bound_mst:saved?.bound_mst||null},403);
     }
   }
   if(freeOnlyAuthorized&&invoice.ok&&/\/invoices\/(?:purchase|sold)$/.test(url.pathname)){
    const data=await invoice.json(),list=Array.isArray(data?.datas)?data.datas:data?.data;
    if(!Array.isArray(list))return reply({error:'tracuu_invoice_response_invalid'},502);
    const quota=await freeQuota(list.map(freeInvoiceKey),true);
    if(!Array.isArray(quota?.allowed_indexes)||quota.reason)return reply({error:'tracuu_quota_unavailable'},403);
    return reply(filterFreePage(data,quota.allowed_indexes,quota.remaining));
   }
   return new Response(invoice.body,{status:invoice.status,headers:{
    ...JSON_HEADERS,'content-type':invoice.headers.get('content-type')||'application/octet-stream',...(invoice.headers.get('retry-after')?{'Retry-After':invoice.headers.get('retry-after')}:{})
   }});
  }
  const endpoint=op==='captcha'?'/tra-cuu/tra-cuu-hoa-don':'/dang-nhap';
  const h=upstreamHeaders(endpoint);
  let session=validCookie(input?.session);
  if(op==='captcha'){
   try{
    const prime=await fetch(GDT+'/dang-nhap',{
      headers:{accept:'text/html,application/xhtml+xml','accept-language':'vi-VN,vi;q=0.9'},
      signal:AbortSignal.timeout(5000),redirect:'manual'
    });
    const pairs=cookiePairs(prime.headers);
    if(pairs.length)session=pairs.join('; ');
    await prime.body?.cancel();
   }catch{}
  }else{
   const username=String(input?.username||'').trim();
   const password=String(input?.password||'');
   const ckey=String(input?.ckey||''),cvalue=String(input?.cvalue||'').trim();
   if(!mstValid(username)||!password||password.length>256||!ckey||ckey.length>150||
      !cvalue||cvalue.length>20)return reply({error:'invalid_login_details'},400);
   h['content-type']='application/json';
   input.username=username;
  }
  if(session)h.cookie=session;
  const r=await fetch(GDT+(op==='captcha'?'/api/captcha':'/api/security-taxpayer/authenticate'),{
   method:op==='captcha'?'GET':'POST',
   headers:h,
   ...(op==='authenticate'?{body:JSON.stringify({
    username:input.username,password:input.password,ckey:input.ckey,cvalue:input.cvalue})}:{}),
   redirect:'manual',signal:AbortSignal.timeout(op==='captcha'?12000:20000)
  });
  if(r.status===429){const out=reply({error:'gdt_rate_limited'},429);if(r.headers.get('retry-after'))out.headers.set('Retry-After',r.headers.get('retry-after'));return out;}
  const text=await r.text();
  const json=(()=>{try{return JSON.parse(text)}catch{return null}})();
  if(op==='captcha'){
   if(!r.ok||!json?.key||!json?.content)return reply({error:'gdt_captcha_unavailable',upstreamStatus:r.status},502);
   const newCookies=cookiePairs(r.headers);
   if(newCookies.length){
    const jar=new Map(session.split(';').map(x=>x.trim().split(/=(.*)/s).slice(0,2)).filter(x=>x.length===2));
    for(const pair of newCookies){const at=pair.indexOf('=');jar.set(pair.slice(0,at),pair.slice(at+1))}
    session=[...jar].map(([k,v])=>k+'='+v).join('; ').slice(0,3500);
   }
   return reply({key:json.key,content:json.content,session},200);
  }
  // Government JWT is returned unmodified; never issue a synthetic success.
  if(!json)return reply({error:'gdt_auth_unavailable',upstreamStatus:r.status},502);
  return reply(json,r.status>=200&&r.status<600?r.status:502);
 }catch(error){
  // Never echo a request, password or token in a public error.
  return reply({error:error?.name==='TimeoutError'?'gdt_captcha_timeout':'gdt_connection_unavailable'},504);
 }
}
