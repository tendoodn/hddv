import {admitResource} from './resource-budget.mjs';
// Private maintenance binding only. No scheduled cleanup, no public route, no deletion of XML.
const stmt=(env,sql,...args)=>env.INDEX.prepare(sql).bind(...args);
export async function reconcileReservation(env,id,now=Date.now()){
 const {CLOUD_ENVIRONMENT='staging'}=env;
 if(CLOUD_ENVIRONMENT!=='staging'||env.CLOUD_MAINTENANCE_ENABLED!=='staging-approved'||!env.INDEX||!env.XML_BUCKET)throw Error('maintenance_disabled');
 if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(id)||!Number.isSafeInteger(now))throw Error('invalid_reservation');
 if(!await admitResource(env,'maintenance',now))return {state:'budget_blocked'};
 const prior=await stmt(env,'SELECT released_bytes FROM abandoned_uploads WHERE id=?',id).first();
 if(prior)return {state:'already_abandoned',releasedBytes:prior.released_bytes};
 const u=await stmt(env,"SELECT u.id,u.vault_id,u.mst,u.sha256,u.created_at,o.state AS object_state,o.object_key,o.reservation_id,o.compressed_bytes FROM uploads u JOIN objects o ON o.vault_id=u.vault_id AND o.mst=u.mst AND o.sha256=u.sha256 WHERE u.id=? AND u.state='pending'",id).first();
 if(!u)return {state:'not_pending'};
 if(u.created_at>now-86400000)return {state:'too_recent'};
 let reason, released=0;
 if(u.object_state==='ready')reason='ready_reuse';
 else if(u.object_state==='pending'&&u.reservation_id===id){
  // The empty marker fences late conditional PUTs. Never overwrite or delete a real object.
  const key=u.object_key;
  if(typeof key!=='string'||!key.startsWith(u.vault_id+'/'+u.mst+'/')||!key.endsWith('.xml.gz'))throw Error('invalid_object_key');
  let h=await env.XML_BUCKET.head(key);
  if(!h){await env.XML_BUCKET.put(key,new Uint8Array(0),{onlyIf:new Headers({'If-None-Match':'*'}),customMetadata:{autotaxAbandoned:id},httpMetadata:{contentType:'application/octet-stream'}});h=await env.XML_BUCKET.head(key)}
  if(!h||h.size!==0||h.customMetadata?.autotaxAbandoned!==id)return {state:'retain_object'};
  reason='fenced_empty';released=u.compressed_bytes;
 }else return {state:'retain_conflict'};
 // D1 trigger atomically checks references, removes only pending state and refunds held bytes.
 try{await stmt(env,'INSERT INTO abandoned_uploads(id,vault_id,mst,sha256,object_key,released_bytes,abandoned_at,reason) VALUES(?,?,?,?,?,?,?,?)',id,u.vault_id,u.mst,u.sha256,u.object_key,released,now,reason).run()}
 catch(e){const existing=await stmt(env,'SELECT released_bytes FROM abandoned_uploads WHERE id=?',id).first();if(existing)return {state:'already_abandoned',releasedBytes:existing.released_bytes};throw e}
 return {state:'abandoned',releasedBytes:released};
}
export default {async fetch(req,env){
 if(req.method!=='POST'||new URL(req.url).pathname!=='/reconcile')return new Response(null,{status:404});
 try{const id=req.headers.get('X-Reservation-ID');return Response.json(await reconcileReservation(env,id),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({error:'maintenance_denied_or_unavailable'},{status:503,headers:{'Cache-Control':'no-store'}})}
}};
