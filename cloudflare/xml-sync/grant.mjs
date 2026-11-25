// Staging-only dedicated Cloud entitlement resolver; personal or explicit shared vaults.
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
  // Explicit personal or shared grant; personal grant takes precedence.
  const own=()=>env.INDEX.prepare("SELECT g.vault_id,g.expires_at,g.can_read,g.can_write FROM cloud_grants g JOIN vaults v ON v.vault_id=g.vault_id AND v.mst=g.mst WHERE g.subject=? AND g.mst=? AND g.active=1 AND g.expires_at>? AND v.enabled=1").bind(user.id,mst,Date.now()).first();
  const shared=()=>env.INDEX.prepare("SELECT g.vault_id,MIN(g.expires_at,o.expires_at) AS expires_at,MIN(g.can_read,o.can_read) AS can_read,MIN(g.can_write,o.can_write) AS can_write,g.owner_subject,g.group_id FROM cloud_shared_grants g JOIN cloud_grants o ON o.vault_id=g.vault_id AND o.mst=g.mst AND o.subject=g.owner_subject JOIN vaults v ON v.vault_id=g.vault_id AND v.mst=g.mst WHERE g.subject=? AND g.mst=? AND g.active=1 AND o.active=1 AND g.expires_at>? AND o.expires_at>? AND v.enabled=1").bind(user.id,mst,Date.now(),Date.now()).first();
  let g=await own(),isShared=false;
  if(!g&&env.CLOUD_SHARED_ENABLED==='staging-approved'){g=await shared();isShared=true;}
  const permits=(x,at)=>x&&VAULT.test(x.vault_id)&&Number.isSafeInteger(x.expires_at)&&x.expires_at>at&&(operation==='read'?x.can_read===1:x.can_write===1)&&(!isShared||UUID.test(x.owner_subject)&&UUID.test(x.group_id)&&x.owner_subject!==user.id&&(operation!=='write'||env.CLOUD_SHARED_WRITE_ENABLED==='staging-approved'));
  if(!permits(g,now))return deny();
  if(isShared){
   // Exact owner/group/member relationship, owner rank and current capacity are verified by a separate reviewed RPC.
   const allowed=await upstream(fetcher,'/rest/v1/rpc/autotax_cloud_share_allowed_v1',headers,{p_mst:mst,p_owner:g.owner_subject,p_group:g.group_id});
   if(allowed!==true)return deny();
  }else{
   const rights=await upstream(fetcher,'/rest/v1/rpc/autotax_verify_session_mst_v118',headers,{p_mst:mst});
   if(!rights||rights.allowed!==true||rights.mst!==mst||rights.mode!=='mst'||rights.shared_readonly===true||rights.source==='mst_share'||rights.reason!=='ok')return deny();
  }
  const current=await (isShared?shared():own());
  if(!permits(current,Date.now())||current.vault_id!==g.vault_id||(isShared&&(current.owner_subject!==g.owner_subject||current.group_id!==g.group_id)))return deny();
  return response({subject:user.id,mst,vaultId:current.vault_id,active:true,expiresAt:current.expires_at,operations:[operation]});
 }catch{return unavailable()}
}
export default {fetch(req,env){return authorize(req,env)}};
