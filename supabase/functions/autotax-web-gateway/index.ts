// AutoTax Web proxy for the fixed, official GDT host.
// Requires a logged-in AutoTax user; never stores GDT passwords, JWTs, CAPTCHA sessions, or invoice files.
const freeInvoiceKey=row=>[row?.nbmst,row?.khmshdon,row?.khhdon,row?.shdon].map(v=>String(v??'').trim());
function filterFreePage(data,allowed,remaining){
 const field=Array.isArray(data?.datas)?'datas':Array.isArray(data?.data)?'data':null;
 if(!field)return null;
 const before=data[field].length, selected=new Set(allowed);
 const rows=data[field].filter((_,i)=>selected.has(i));
 return {...data,[field]:rows,free_quota_limited:rows.length<before,free_quota_remaining:remaining};
}
const ALLOWED_ORIGINS = new Set(['https://tracuuhoadon.top','https://www.tracuuhoadon.top','https://tracuuhoadon.pages.dev']);
const GDT_BASE = 'https://hoadondientu.gdt.gov.vn';
const MAX_BODY = 14000;
const JSON_HEADERS = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
const BROWSER_UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36';
const headersFor = (origin) => ({
  ...JSON_HEADERS,'Access-Control-Allow-Origin':ALLOWED_ORIGINS.has(origin)?origin:'null',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Expose-Headers':'Retry-After','Vary':'Origin',
  'X-Content-Type-Options':'nosniff',
});
const response = (data, status, origin) => new Response(JSON.stringify(data), {status,headers:headersFor(origin)});
const cleanMst = (text) => String(text||'').replace(/[^0-9]/g,'');
const bearer = (v) => /^Bearer ([^\s]+)$/i.exec(v||'')?.[1]||'';
const parseJwtSub = (jwt) => {
  try {
    const segment=jwt.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    const payload=JSON.parse(atob(segment));
    if(payload.exp && payload.exp*1000 < Date.now()) return '';
    return cleanMst(payload.sub);
  }catch{return '';}
};
async function upstream(url, init, timeout=25000) {
  return await fetch(url,{...init,redirect:'manual',signal:AbortSignal.timeout(timeout)});
}
const baseBrowserHeaders=(endpoint='/tra-cuu/tra-cuu-hoa-don')=>({
  'User-Agent':BROWSER_UA,
  'Accept':'application/json, text/plain, */*',
  'Accept-Language':'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control':'no-cache',
  'Pragma':'no-cache',
  'Referer':GDT_BASE+endpoint,
  'Origin':GDT_BASE,
  'Sec-Fetch-Dest':'empty',
  'Sec-Fetch-Mode':'cors',
  'Sec-Fetch-Site':'same-origin',
  'request-id':crypto.randomUUID(),
  'Action':'',
  'End-Point':endpoint,
});
function cookiePairs(headers){
  const values=[];
  try{
    const list=headers.getSetCookie?.();
    if(Array.isArray(list)) values.push(...list);
  }catch{}
  if(!values.length){
    const raw=headers.get('set-cookie');
    if(raw) values.push(raw);
  }
  const out=[];
  for(const line of values){
    for(const part of String(line).split(/,(?=[^;,]+=)/)){
      const first=part.split(';')[0].trim();
      if(/^[!#$%&'*+.^_\x60|~0-9A-Za-z-]+=[^;\r\n]{0,1000}$/.test(first)) out.push(first);
    }
  }
  return [...new Set(out)].slice(0,12);
}
function mergeCookieStrings(...parts){
  const map=new Map();
  for(const part of parts){
    for(const pair of String(part||'').split(/;\s*/)){
      const i=pair.indexOf('=');
      if(i>0) map.set(pair.slice(0,i),pair.slice(i+1));
    }
  }
  return [...map].map(([k,v])=>k+'='+v).join('; ').slice(0,3500);
}
function validSessionCookie(value){
  const s=String(value||'');
  return s.length<=3500 && /^[\x20-\x7E]*$/.test(s) && !/[\r\n]/.test(s) ? s : '';
}
async function primeGdt(){
  for(const path of ['/dang-nhap','/']){
    try{
      const r=await upstream(GDT_BASE+path,{headers:{
        'User-Agent':BROWSER_UA,'Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language':'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7','Cache-Control':'no-cache','Pragma':'no-cache'
      }},10000);
      const cookies=cookiePairs(r.headers).join('; ');
      try{await r.body?.cancel()}catch{}
      if(cookies) return cookies;
      if(r.ok || (r.status>=300&&r.status<400)) return '';
    }catch{}
  }
  return '';
}
async function getCaptchaFromGdt(seedCookie=''){
  const cookie=mergeCookieStrings(seedCookie,await primeGdt());
  let lastStatus=502,lastType='',lastText='',retryAfter='';
  for(let attempt=0;attempt<2;attempt++){
    const headers=baseBrowserHeaders('/tra-cuu/tra-cuu-hoa-don');
    if(cookie) headers['Cookie']=cookie;
    headers['request-id']=crypto.randomUUID();
    const r=await upstream(GDT_BASE+'/api/captcha',{headers},20000);
    lastStatus=r.status;lastType=r.headers.get('content-type')||'';retryAfter=r.headers.get('retry-after')||'';
    const text=await r.text();
    lastText=text;
    const nextCookie=mergeCookieStrings(cookie,cookiePairs(r.headers).join('; '));
    let data=null;
    try{data=JSON.parse(text)}catch{}
    if(r.ok && data?.key && data?.content){
      return {data:{...data,session:nextCookie||undefined},status:200};
    }
    // One fresh warm-up is useful for a blocked/stale anti-bot session; do not spin.
    if(attempt===0 && [502,503].includes(r.status)) continue;
    break;
  }
  return {data:{error:lastStatus===429?'gdt_rate_limited':'gdt_captcha_unavailable',
    upstreamStatus:lastStatus,upstreamType:lastType.slice(0,120)},status:lastStatus===429?429:502,retryAfter};
}
Deno.serve(async(req) => {
  const origin=req.headers.get('origin')||'';
  if(req.method==='OPTIONS') return new Response(null,{status:204,headers:headersFor(origin)});
  if(req.method!=='POST') return response({error:'method_not_allowed'},405,origin);
  if(!ALLOWED_ORIGINS.has(origin)) return response({error:'origin_not_allowed'},403,origin);
  const autoToken=bearer(req.headers.get('authorization'));
  if(!autoToken) return response({error:'autotax_sign_in_required'},401,origin);
  const supaUrl=Deno.env.get('SUPABASE_URL')||'';
  const supaKey=Deno.env.get('SUPABASE_ANON_KEY')||'';
  if(!supaUrl||!supaKey) return response({error:'gateway_not_configured'},503,origin);
  let stage='verify_autotax';
  try {
    const userRes=await upstream(supaUrl+'/auth/v1/user',{headers:{apikey:supaKey,Authorization:'Bearer '+autoToken}},7000);
    if(!userRes.ok) return response({error:'autotax_session_expired'},401,origin);
    if(Number(req.headers.get('content-length')||0)>MAX_BODY) return response({error:'payload_too_large'},413,origin);
    const text=await req.text();
    if(text.length>MAX_BODY) return response({error:'payload_too_large'},413,origin);
    const input=JSON.parse(text);
    const op=input.op;
    if(op==='captcha'){
      stage='gdt_captcha';
      const result=await getCaptchaFromGdt(validSessionCookie(input.session));
      const out=response(result.data,result.status,origin);
      if(result.retryAfter)out.headers.set('Retry-After',result.retryAfter);
      return out;
    }
    if(op==='authenticate'){
      const username=String(input.username||'').trim();
      const password=String(input.password||'');
      const ckey=String(input.ckey||'');
      const cvalue=String(input.cvalue||'').trim();
      const session=validSessionCookie(input.session);
      if(!/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13}|[0-9]{10}-[0-9]{3})(?:-U[0-9]{3})?$/.test(username)||
          password.length<1||password.length>256||ckey.length>150||!cvalue||cvalue.length>20)
        return response({error:'invalid_login_details'},400,origin);
      stage='gdt_authenticate';
      const headers={...baseBrowserHeaders('/dang-nhap'),'Content-Type':'application/json',
        'Action':encodeURIComponent('Đăng nhập'),'End-Point':'/dang-nhap'};
      if(session) headers['Cookie']=session;
      const r=await upstream(GDT_BASE+'/api/security-taxpayer/authenticate',{
        method:'POST',headers,body:JSON.stringify({username,password,ckey,cvalue})},30000);
      const payload=await r.text();
      const out=new Response(payload,{status:r.status,headers:headersFor(origin)});
      if(r.headers.get('retry-after'))out.headers.set('Retry-After',r.headers.get('retry-after'));
      return out;
    }
    if(op!=='get') return response({error:'unsupported_operation'},400,origin);
    const url=new URL(String(input.url||''));
    if(url.origin!==GDT_BASE||!url.pathname.startsWith('/api/')) return response({error:'invalid_upstream_host'},400,origin);
    const allowed=[
      /^\/api\/security-taxpayer\/profile$/,
      /^\/api\/(?:query|sco-query)\/invoices\/(?:purchase|sold)$/,
      /^\/api\/(?:query|sco-query)\/invoices\/(?:detail|export-xml)$/,
    ];
    if(!allowed.some(re=>re.test(url.pathname))) return response({error:'upstream_path_not_allowed'},403,origin);
    const govtToken=String(input.gdtToken||'');
    if(!govtToken||govtToken.length>5000) return response({error:'gdt_sign_in_required'},401,origin);
    const govtMst=parseJwtSub(govtToken);
    const requestedMst=cleanMst(input.mst);
    if(!govtMst||!requestedMst||govtMst!==requestedMst) return response({error:'gdt_mst_mismatch'},403,origin);
    stage='verify_entitlement';
    const entitlement=await upstream(supaUrl+'/rest/v1/rpc/addon_verify_session_mst_v33',{
      method:'POST',headers:{apikey:supaKey,Authorization:'Bearer '+autoToken,'Content-Type':'application/json'},
      body:JSON.stringify({p_mst:requestedMst})},9000);
    if(!entitlement.ok) return response({error:'autotax_entitlement_unavailable'},403,origin);
    const permission=await entitlement.json();
    let freeOnlyAuthorized=false;
     if(!permission?.allowed) {
       if(!['lite','full'].includes(input.appSurface)) return response({error:permission?.reason||'mst_not_authorized'},403,origin);
       const free=await upstream(supaUrl+'/rest/v1/rpc/autotax_tracuu_verify_v1',{
         method:'POST',headers:{apikey:supaKey,Authorization:'Bearer '+autoToken,'Content-Type':'application/json'},
         body:JSON.stringify({p_mst:requestedMst})},9000);
       if(!free.ok) return response({error:'tracuu_entitlement_required'},403,origin);
       const freeAccess=await free.json().catch(()=>null);
       if(freeAccess?.allowed!==true||freeAccess?.can_export!==false)
         return response({error:freeAccess?.reason||'tracuu_entitlement_required',
           bound_mst:freeAccess?.bound_mst||null},403,origin);
       if(!freeAccess?.bound_mst&&!/\/invoices\/(?:purchase|sold)$/.test(url.pathname)&&url.pathname!=='/api/security-taxpayer/profile')
         return response({error:'tracuu_mst_not_bound'},403,origin);
       freeOnlyAuthorized=true;
     }
    const freeQuota=async(keys,claim)=>{const rr=await upstream(supaUrl+'/rest/v1/rpc/autotax_free_invoice_quota_v120',{method:'POST',headers:{apikey:supaKey,Authorization:'Bearer '+autoToken,'Content-Type':'application/json'},body:JSON.stringify({p_mst:requestedMst,p_keys:keys,p_claim:claim})},9000);return rr.ok?await rr.json():null;};
    if(freeOnlyAuthorized&&/\/invoices\/(?:detail|export-xml)$/.test(url.pathname)){
     const quota=await freeQuota([freeInvoiceKey(Object.fromEntries(url.searchParams))],false);
     if(!quota?.allowed_indexes?.includes(0))return response({error:'tracuu_monthly_invoice_limit'},403,origin);
    }
    const extra=input.headers&&typeof input.headers==='object'?input.headers:{};
    const h={...baseBrowserHeaders('/tra-cuu/tra-cuu-hoa-don'),'Authorization':'Bearer '+govtToken,
      'Action':String(extra.Action||'').slice(0,220),'End-Point':'/tra-cuu/tra-cuu-hoa-don'};
    for(const k of ['ckey','cvalue']) if(extra[k]) h[k]=String(extra[k]).slice(0,150);
    stage='gdt_invoice_api';
    const r=await upstream(url.toString(),{headers:h},90000);
    if(r.ok&&/\/invoices\/(?:purchase|sold)$/.test(url.pathname)){
       const commit=await upstream(supaUrl+'/rest/v1/rpc/autotax_tracuu_record_lookup_v2',{
         method:'POST',headers:{apikey:supaKey,Authorization:'Bearer '+autoToken,'Content-Type':'application/json'},
         body:JSON.stringify({p_mst:requestedMst})},9000).catch(()=>null);
       const saved=commit?.ok?await commit.json().catch(()=>null):null;
       if(freeOnlyAuthorized&&saved?.allowed!==true){
         try{await r.body?.cancel()}catch{}
         return response({error:saved?.reason||'tracuu_mst_lock_failed',
           bound_mst:saved?.bound_mst||null},403,origin);
       }
     }
     if(freeOnlyAuthorized&&r.ok&&/\/invoices\/(?:purchase|sold)$/.test(url.pathname)){
      const data=await r.json(),list=Array.isArray(data?.datas)?data.datas:data?.data;
      if(!Array.isArray(list))return response({error:'tracuu_invoice_response_invalid'},502,origin);
      const quota=await freeQuota(list.map(freeInvoiceKey),true);
      if(!Array.isArray(quota?.allowed_indexes)||quota.reason)return response({error:'tracuu_quota_unavailable'},403,origin);
      return response(filterFreePage(data,quota.allowed_indexes,quota.remaining),200,origin);
     }
     const ct=r.headers.get('content-type')||'application/octet-stream';
    return new Response(r.body,{status:r.status,headers:{...headersFor(origin),'Content-Type':ct,'Cache-Control':'no-store',...(r.headers.get('retry-after')?{'Retry-After':r.headers.get('retry-after')}:{})}});
  }catch(e){
    const status=e?.name==='TimeoutError'?504:502;
    console.warn('[autotax-web-gateway]',stage,status);
    if(stage==='gdt_captcha') return response({error:status===504?'gdt_captcha_timeout':'gdt_captcha_unavailable'},status,origin);
    if(stage==='verify_autotax') return response({error:'autotax_auth_unavailable'},status,origin);
    if(stage==='verify_entitlement') return response({error:'autotax_entitlement_unavailable'},status,origin);
    return response({error:status===504?'gdt_timeout':'gdt_connection_unavailable'},status,origin);
  }
});