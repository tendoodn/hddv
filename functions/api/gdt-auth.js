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
  if(Number(request.headers.get('content-length')||0)>4096)return reply({error:'payload_too_large'},413);
  const authorization=request.headers.get('authorization')||'';
  if(!/^Bearer [A-Za-z0-9_.-]+$/i.test(authorization))return reply({error:'autotax_sign_in_required'},401);
  const auth=await fetch(SUPABASE+'/auth/v1/user',{
   headers:{authorization,apikey:APIKEY},signal:AbortSignal.timeout(7000)
  });
  if(!auth.ok)return reply({error:'autotax_session_expired'},401);
  const input=await request.json();
  const op=String(input?.op||'');
  if(op!=='captcha'&&op!=='authenticate')return reply({error:'unsupported_operation'},400);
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
