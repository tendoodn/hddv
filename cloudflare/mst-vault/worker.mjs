/* Staging candidate. Do not bind production R2 or route until migration,
 * shared MST revocation and key-rotation tests are accepted.
 * No paid-plan dependency. Supabase validates the owner; Worker owns AES key.
 */
const ORIGINS=new Set(['https://tracuuhoadon.top','chrome-extension://mkiaplokedmdchiblhfgjgopbfnibhij']);
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const validMst=/^(?:\d{10}|\d{12}|\d{13})$/;
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
class HttpError extends Error{constructor(status,code){super(code);this.status=status;}}
const fail=(status,code)=>{throw new HttpError(status,code)};
async function owner(request,env,mst){
 const auth=request.headers.get('Authorization')||'';
 if(!/^Bearer [A-Za-z0-9_.-]{30,8192}$/.test(auth))fail(401,'authentication_required');
 const base=new URL(env.SUPABASE_URL);
 if(base.protocol!=='https:'||!base.hostname.endsWith('.supabase.co')||base.pathname!=='/')fail(503,'auth_configuration');
 const headers={Authorization:auth,apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'};
 const get=await fetch(new URL('/auth/v1/user',base),{headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!get.ok)fail(get.status===401||get.status===403?401:503,'authentication_unavailable');
 const user=await get.json();if(!uuid.test(user?.id||''))fail(401,'authentication_required');
 // This existing RPC returns ONLY auth.uid()'s own assignments. A paid MST
 // entitlement or shared grant is NOT used to gate free personal storage.
 const response=await fetch(new URL('/rest/v1/rpc/addon_list_my_mst_assignments',base),{method:'POST',headers,body:'{}',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!response.ok)fail(503,'profile_lookup_failed');
 const rows=await response.json();if(!Array.isArray(rows))fail(503,'profile_lookup_failed');
 if(!rows.some(x=>x?.mst===mst))fail(403,'profile_not_owned');
 return user.id.toLowerCase();
}
async function key(env){const raw=unb64(env.MST_VAULT_KEY_V2||'');if(raw.length!==32)fail(503,'key_unavailable');return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);}
const aad=(uid,mst)=>enc.encode(JSON.stringify(['autotax-mst-v2',uid,mst]));
async function seal(env,uid,mst,password){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(uid,mst)},await key(env),enc.encode(password));
 return JSON.stringify({v:2,iv:b64(iv),data:b64(data)});
}
async function open(env,uid,mst,obj){
 if(obj?.v!==2||typeof obj.iv!=='string'||typeof obj.data!=='string')fail(503,'record_invalid');
 const iv=unb64(obj.iv),data=unb64(obj.data);if(iv.length!==12||data.length>1040)fail(503,'record_invalid');
 return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(uid,mst)},await key(env),data));
}
async function body(request){
 const reader=request.body?.getReader();if(!reader)fail(400,'invalid_body');
 let count=0,parts=[];try{for(;;){const r=await reader.read();if(r.done)break;count+=r.value.length;if(count>2048){await reader.cancel();fail(413,'body_too_large')}parts.push(r.value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(count);let at=0;for(const part of parts){bytes.set(part,at);at+=part.length}
 let value;try{value=JSON.parse(dec.decode(bytes))}catch{fail(400,'invalid_body')}
 if(!value||Object.keys(value).length!==1||typeof value.password!=='string'||!value.password.trim()||value.password.length>256)fail(400,'invalid_password');
 return value.password;
}
function condition(request){
 const create=request.headers.get('If-None-Match'),match=request.headers.get('If-Match');
 if(create==='*'&&!match)return new Headers({'If-None-Match':'*'});
 if(!create&&/^"[a-f0-9]{32,64}"$/i.test(match||''))return new Headers({'If-Match':match});
 fail(428,'conditional_write_required');
}
export default {async fetch(request,env){
 const origin=request.headers.get('Origin'),headers=new Headers({'Cache-Control':'no-store, private','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Type':'application/json; charset=utf-8','Vary':'Origin'});
 if(origin&&ORIGINS.has(origin)){headers.set('Access-Control-Allow-Origin',origin);headers.set('Access-Control-Allow-Methods','GET, PUT, OPTIONS');headers.set('Access-Control-Allow-Headers','Authorization, Content-Type, If-Match, If-None-Match');headers.set('Access-Control-Expose-Headers','ETag');}
 const respond=(status,obj,etag)=>{const h=new Headers(headers);if(etag)h.set('ETag',etag);return new Response(JSON.stringify(obj),{status,headers:h});};
 try{
  if(origin&&!ORIGINS.has(origin))fail(403,'origin_denied');
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  // Must be explicitly enabled in an isolated staging environment. No
  // production endpoint exists until client migration and deletion are proven.
  if(env.MST_VAULT_STAGE!=='staging')fail(503,'vault_disabled');
  const url=new URL(request.url),mst=/^\/v1\/mst\/(\d+)$/.exec(url.pathname)?.[1]||'';
  if(!validMst.test(mst)||url.search)fail(404,'route_not_found');
  if(!['GET','PUT'].includes(request.method))fail(405,'method_not_allowed');
  const uid=await owner(request,env,mst),path='v2/'+uid+'/'+mst+'.json';
  if(request.method==='GET'){
   const obj=await env.MST_VAULT.get(path);if(!obj)fail(404,'credential_not_found');
   if(obj.size>2048)fail(503,'record_invalid');
   return respond(200,{password:await open(env,uid,mst,await obj.json())},obj.httpEtag);
  }
  const onlyIf=condition(request),password=await body(request);
  const record=await seal(env,uid,mst,password);
  // Conditional PUT is atomic. A migration uses If-None-Match: * and can
  // never overwrite a current credential. Updates require the current ETag.
  const result=await env.MST_VAULT.put(path,record,{onlyIf,httpMetadata:{contentType:'application/json',cacheControl:'no-store'}});
  if(!result)fail(412,'credential_changed');
  return respond(200,{stored:true},result.httpEtag);
 }catch(e){return respond(e instanceof HttpError?e.status:503,{error:e instanceof HttpError?e.message:'vault_unavailable'});}
}};
