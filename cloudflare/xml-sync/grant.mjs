import {provisionPersonal,syncPaidEntitlement} from './personal-provisioning.mjs';
import {cloudDeployment,cloudEligibilityEnabled,validCloudAuthorization} from './deployment.mjs';
const MST=/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VAULT=/^[a-zA-Z0-9_-]{1,128}$/;
const response=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const deny=()=>response({error:'cloud_access_denied'},403);
const unavailable=()=>response({error:'grant_service_unavailable'},503);
async function upstream(fetcher,url,headers,body){
 const r=await fetcher(url,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,redirect:'manual',signal:AbortSignal.timeout(5000)});
 if(r.status===401||r.status===403)return null;
 if(!r.ok)throw Error('upstream_unavailable');
 return r.json();
}
export async function authorize(req,env,fetcher=fetch,now=Date.now()){
 try{
  const deployment=cloudDeployment(env.CLOUD_ENVIRONMENT);
  if(!deployment||env.CLOUD_GRANTS_ENABLED!==deployment.approval||!env.INDEX||!env.SUPABASE_PUBLISHABLE_KEY)return unavailable();
  if(req.method!=='POST'||new URL(req.url).pathname!==deployment.pathPrefix+'/authorize')return response({error:'not_found'},404);
  const production=env.CLOUD_ENVIRONMENT==='production';
  const provisioning=env.CLOUD_PERSONAL_PROVISIONING===deployment.approval;
  const paidOrders=provisioning&&env.CLOUD_PAID_XML_ORDERS===deployment.approval;
  if(production&&!paidOrders)return unavailable();
  const auth=req.headers.get('Authorization')||'';
  if(!validCloudAuthorization(auth))return deny();
  // Internal binding only. Limit the request envelope independently.
  const reader=req.body?.getReader();if(!reader)return deny();
  const chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();return deny()}chunks.push(value)}}finally{reader.releaseLock()}
  let body;try{body=JSON.parse(await new Response(new Blob(chunks)).text())}catch{return deny()}
  const {mst,operation}=body??{};
  const eligibility=operation==='eligibility'&&cloudEligibilityEnabled(env);
  if(typeof mst!=='string'||!MST.test(mst)||(!eligibility&&!['read','write'].includes(operation)))return deny();
  const headers={Authorization:auth,apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'};
  const supabase=(path,body)=>upstream(fetcher,deployment.authOrigin+path,headers,body);
  const user=await supabase('/auth/v1/user');
  if(!user||!UUID.test(user.id)||!user.email_confirmed_at||user.is_anonymous===true)return deny();
  const paidSnapshot=()=>supabase('/rest/v1/rpc/autotax_cloud_paid_snapshot_v1',{p_mst:mst});
  const neverEnrolled=async snapshot=>{
   if(snapshot?.state!=='never_enrolled'||snapshot.mst!==mst)return false;
   const history=await env.INDEX.prepare(`SELECT
     EXISTS(SELECT 1 FROM cloud_grants WHERE subject=? AND mst=?) OR
     EXISTS(SELECT 1 FROM cloud_personal_entitlements WHERE subject=? AND mst=?) AS enrolled`)
    .bind(user.id,mst,user.id,mst).first();
   return history?.enrolled===0;
  };
  const notEnrolled=()=>response({error:'cloud_never_enrolled'},403);
  if(eligibility)return await neverEnrolled(await paidSnapshot())?notEnrolled():deny();
  const managed="g.vault_id GLOB 'auto-xml-*'";
  const paidFilter=production?" AND g.vault_id GLOB 'auto-xml-paid-*'":paidOrders?'':" AND g.vault_id NOT GLOB 'auto-xml-paid-*'";
  // The flag also closes managed vaults. Old deployments with manual grants
  // do not need the new staging table until the flag is enabled.
  const join=provisioning?' LEFT JOIN cloud_personal_entitlements e ON e.subject=g.subject AND e.mst=g.mst':'';
  const expires=provisioning?`CASE WHEN ${managed} THEN MIN(g.expires_at,e.expires_at) ELSE g.expires_at END`:'g.expires_at';
  const entitlement=provisioning?' OR (e.active=1 AND e.starts_at<=? AND e.expires_at>?)':'';
  const own=()=>{
   const at=Date.now();
   return env.INDEX.prepare(`SELECT g.vault_id,${expires} AS expires_at,g.can_read,g.can_write
    FROM cloud_grants g JOIN vaults v ON v.vault_id=g.vault_id AND v.mst=g.mst${join}
    WHERE g.subject=? AND g.mst=? AND g.active=1 AND g.expires_at>? AND v.enabled=1
    AND (NOT (${managed})${entitlement})${paidFilter}`).bind(user.id,mst,at,...(provisioning?[at,at]:[])).first();
  };
  const shared=()=>env.INDEX.prepare("SELECT g.vault_id,MIN(g.expires_at,o.expires_at) AS expires_at,MIN(g.can_read,o.can_read) AS can_read,MIN(g.can_write,o.can_write) AS can_write,g.owner_subject,g.group_id FROM cloud_shared_grants g JOIN cloud_grants o ON o.vault_id=g.vault_id AND o.mst=g.mst AND o.subject=g.owner_subject JOIN vaults v ON v.vault_id=g.vault_id AND v.mst=g.mst WHERE g.subject=? AND g.mst=? AND g.active=1 AND o.active=1 AND g.expires_at>? AND o.expires_at>? AND v.enabled=1 AND o.vault_id NOT GLOB 'auto-xml-*'").bind(user.id,mst,Date.now(),Date.now()).first();
  const verifyPersonal=async()=>await supabase('/rest/v1/rpc/autotax_cloud_personal_allowed_v1',{p_mst:mst})===true;
  let g=await own(),isShared=false;
  if(!g&&!production&&env.CLOUD_SHARED_ENABLED==='staging-approved'){g=await shared();isShared=Boolean(g);}
  const checkPaid=paidOrders&&(!g||g.vault_id?.startsWith('auto-xml-paid-'));
  if(checkPaid){
   // This single live snapshot includes the paid MST and Auth session checks.
   const snapshot=await paidSnapshot();
   if(production&&operation==='read'&&await neverEnrolled(snapshot))return notEnrolled();
   if(!await syncPaidEntitlement(env.INDEX,user.id,mst,snapshot,Date.now()))return deny();
   g=await own();
  }
  const provisioned=!g&&provisioning&&
   await provisionPersonal(env.INDEX,user.id,mst,checkPaid?()=>true:verifyPersonal,checkPaid,production&&checkPaid);
  if(provisioned)g=await own();
  const permits=(x,at)=>x&&VAULT.test(x.vault_id)&&Number.isSafeInteger(x.expires_at)&&x.expires_at>at&&(operation==='read'?x.can_read===1:x.can_write===1)&&(!isShared||UUID.test(x.owner_subject)&&UUID.test(x.group_id)&&x.owner_subject!==user.id&&(operation!=='write'||env.CLOUD_SHARED_WRITE_ENABLED==='staging-approved'));
  if(!permits(g,now))return deny();
  if(isShared){
   // Exact owner/group/member relationship, owner rank and current capacity are verified by a separate reviewed RPC.
   const allowed=await supabase('/rest/v1/rpc/autotax_cloud_share_allowed_v1',{p_mst:mst,p_owner:g.owner_subject,p_group:g.group_id});
   if(allowed!==true)return deny();
  }else if(!checkPaid&&!provisioned&&!await verifyPersonal())return deny();
  const current=await (isShared?shared():own());
  if(!permits(current,Date.now())||current.vault_id!==g.vault_id||(isShared&&(current.owner_subject!==g.owner_subject||current.group_id!==g.group_id)))return deny();
  return response({subject:user.id,mst,vaultId:current.vault_id,active:true,expiresAt:current.expires_at,operations:[operation]});
 }catch{return unavailable()}
}
export default {fetch(req,env){return authorize(req,env)}};
