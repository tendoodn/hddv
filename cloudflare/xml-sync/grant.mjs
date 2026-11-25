// Staging-only dedicated Cloud entitlement resolver; owner vaults only.
const MST=/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VAULT=/^[a-zA-Z0-9_-]{1,128}$/;
const STAGING='https://vzunqerkttcctnxzmfot.supabase.co';
const response=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const deny=()=>response({error:'cloud_access_denied'},403);
const unavailable=()=>response({error:'grant_service_unavailable'},503);
async function upstream(fetcher,path,headers,body){
 const r=await fetcher(STAGING+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(5000)});
 if(r.status===401||r.status===403)return null;
 if(!r.ok)throw Error('upstream_unavailable');
 return r.json();
}
export async function authorize(req,env,fetcher=fetch,now=Date.now()){
 try{
  if(env.CLOUD_GRANTS_ENABLED!=='staging-approved'||!env.INDEX||!env.SUPABASE_PUBLISHABLE_KEY)return unavailable();
  if(req.method!=='POST'||new URL(req.url).pathname!=='/authorize')return response({error:'not_found'},404);
  const auth=req.headers.get('Authorization')||'';
  if(!/^Bearer [^\s]{1,8192}$/.test(auth))return deny();
  // Internal binding only. Limit the request envelope independently.
  const reader=req.body?.getReader();if(!reader)return deny();
  const chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();return deny()}chunks.push(value)}}finally{reader.releaseLock()}
  let body;try{body=JSON.parse(await new Response(new Blob(chunks)).text())}catch{return deny()}
  const {mst,operation}=body??{};
  if(typeof mst!=='string'||!MST.test(mst)||!['read','write'].includes(operation))return deny();
  const headers={Authorization:auth,apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'};
  const user=await upstream(fetcher,'/auth/v1/user',headers);
  if(!user||!UUID.test(user.id)||!user.email_confirmed_at||user.is_anonymous===true)return deny();
  // The ledger is operator-managed, never derived from client metadata or ordinary MST package rights.
  const g=await env.INDEX.prepare("SELECT g.vault_id,g.expires_at,g.can_read,g.can_write FROM cloud_grants g JOIN vaults v ON v.vault_id=g.vault_id AND v.mst=g.mst WHERE g.subject=? AND g.mst=? AND g.active=1 AND g.expires_at>? AND v.enabled=1").bind(user.id,mst,now).first();
  if(!g||!VAULT.test(g.vault_id)||!Number.isSafeInteger(g.expires_at)||g.expires_at<=now||!(operation==='read'?g.can_read===1:g.can_write===1))return deny();
  const rights=await upstream(fetcher,'/rest/v1/rpc/autotax_verify_session_mst_v118',headers,{p_mst:mst});
  // Initially accept only explicitly assigned personal MST mode; invoice-mode and shared vaults are intentionally blocked.
  if(!rights||rights.allowed!==true||rights.mst!==mst||rights.mode!=='mst'||rights.shared_readonly===true||rights.source==='mst_share'||rights.reason!=='ok')return deny();
  // Fresh read after network call so revoked grants never pass via stale cache.
  const current=await env.INDEX.prepare("SELECT g.vault_id,g.expires_at,g.can_read,g.can_write FROM cloud_grants g JOIN vaults v ON v.vault_id=g.vault_id AND v.mst=g.mst WHERE g.subject=? AND g.mst=? AND g.active=1 AND g.expires_at>? AND v.enabled=1").bind(user.id,mst,Date.now()).first();
  if(!current||current.vault_id!==g.vault_id||!Number.isSafeInteger(current.expires_at)||current.expires_at<=Date.now()||!(operation==='read'?current.can_read===1:current.can_write===1))return deny();
  return response({subject:user.id,mst,vaultId:current.vault_id,active:true,expiresAt:current.expires_at,operations:[operation]});
 }catch{return unavailable()}
}
export default {fetch(req,env){return authorize(req,env)}};
