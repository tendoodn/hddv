// Owner rule (27/11/2026): Cloud data of an MST is deleted 7 days after its grant is
// revoked or the profile is removed. Supabase records the schedule
// (autotax_cloud_private.mst_grace); this module performs the physical deletion.
// The due-list RPC is not a durable purge claim. Keep physical purge disabled
// until the re-grant and in-flight upload races are fenced across Supabase/D1/R2.
import {cloudDeployment} from './deployment.mjs';
// The largest DELETE statement binds four scope parameters plus the object keys.
// D1 supports at most 100 SQL variables, so each batch is capped at 96.
export const PURGE_BATCH=10, R2_DELETE_BATCH=96;

async function rpc(env,name,body){
 const deployment=cloudDeployment(env.CLOUD_ENVIRONMENT);
 const key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!deployment||!key)throw Error('purge_unconfigured');
 const response=await (env.fetch||fetch)(deployment.authOrigin+'/rest/v1/rpc/'+name,{method:'POST',
  headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!response.ok)throw Error('purge_rpc_'+response.status);
 return response.json();
}

export async function purgeVaultMst(env,vaultId,mst){
 const db=env.INDEX;
 await db.prepare('UPDATE vaults SET enabled=0 WHERE vault_id=? AND mst=?').bind(vaultId,mst).run();
 await db.prepare('UPDATE cloud_grants SET active=0 WHERE vault_id=? AND mst=?').bind(vaultId,mst).run();
 for(;;){
  const {results}=await db.prepare('SELECT object_key FROM objects WHERE vault_id=? AND mst=? LIMIT ?').bind(vaultId,mst,R2_DELETE_BATCH).all();
  if(!results.length)break;
  await env.XML_BUCKET.delete(results.map(r=>r.object_key));
  const keys=results.map(r=>r.object_key),marks=keys.map(()=>'?').join(',');
  await db.batch([
   db.prepare(`DELETE FROM revisions WHERE vault_id=? AND mst=? AND sha256 IN (SELECT sha256 FROM objects WHERE vault_id=? AND mst=? AND object_key IN (${marks}))`).bind(vaultId,mst,vaultId,mst,...keys),
   db.prepare(`DELETE FROM uploads WHERE vault_id=? AND mst=? AND object_key IN (${marks})`).bind(vaultId,mst,...keys),
   db.prepare(`DELETE FROM objects WHERE vault_id=? AND mst=? AND object_key IN (${marks})`).bind(vaultId,mst,...keys),
  ]);
 }
 // Remove the empty vault and its grants so a later re-purchase provisions a fresh vault.
 const left=await db.prepare('SELECT COUNT(*) AS n FROM objects WHERE vault_id=? AND mst=?').bind(vaultId,mst).first();
 if(left.n)throw Error('purge_incomplete');
 await db.batch([
  db.prepare('DELETE FROM revision_meta WHERE vault_id=? AND mst=?').bind(vaultId,mst),
  db.prepare('DELETE FROM uploads WHERE vault_id=? AND mst=?').bind(vaultId,mst),
  db.prepare('DELETE FROM cloud_shared_grants WHERE vault_id=? AND mst=?').bind(vaultId,mst),
  db.prepare('DELETE FROM cloud_grants WHERE vault_id=? AND mst=?').bind(vaultId,mst),
  db.prepare('DELETE FROM cloud_vault_lifecycle WHERE vault_id=? AND mst=?').bind(vaultId,mst),
  db.prepare('UPDATE cloud_budget SET allocated_bytes=MAX(0,allocated_bytes-COALESCE((SELECT allocated_bytes FROM vaults WHERE vault_id=? AND mst=?),0)) WHERE id=1').bind(vaultId,mst),
  db.prepare('DELETE FROM vaults WHERE vault_id=? AND mst=?').bind(vaultId,mst),
 ]);
 return true;
}

export async function runPurge(env){
 const approval=cloudDeployment(env.CLOUD_ENVIRONMENT)?.approval;
 if(!approval||env.CLOUD_PURGE_ENABLED!==approval)return {skipped:'disabled'};
 const due=await rpc(env,'autotax_cloud_due_purges_v1',{p_limit:PURGE_BATCH});
 let purged=0;
 for(const item of Array.isArray(due)?due:[]){
  if(!/^[0-9a-f-]{36}$/i.test(item?.user_id||'')||!/^(?:\d{10}|\d{12}|\d{13})$/.test(item?.mst||''))continue;
  const {results}=await env.INDEX.prepare("SELECT DISTINCT vault_id FROM cloud_grants WHERE subject=? AND mst=?")
   .bind(item.user_id,item.mst).all();
  for(const {vault_id} of results)await purgeVaultMst(env,vault_id,item.mst);
  await rpc(env,'autotax_cloud_mark_purged_v1',{p_user:item.user_id,p_mst:item.mst,p_vaults:results.length});
  purged++;
 }
 return {purged};
}

// Fill issue_day for revisions stored before the date index existed.
export async function backfillIssueDays(env,limit=20){
 const approval=cloudDeployment(env.CLOUD_ENVIRONMENT)?.approval;
 if(!approval||env.CLOUD_XML_CATALOG_ENABLED!==approval)return {skipped:'disabled'};
 const prefix=cloudDeployment(env.CLOUD_ENVIRONMENT).pathPrefix;
 const {results}=await env.INDEX.prepare(`SELECT r.vault_id,r.mst,r.identity,r.revision,r.sha256,o.object_key
  FROM revisions r JOIN objects o ON o.vault_id=r.vault_id AND o.mst=r.mst AND o.sha256=r.sha256
  WHERE r.issue_day IS NULL AND o.state='ready' LIMIT ?`).bind(limit).all();
 let filled=0;
 for(const r of results){
  const stored=await env.XML_BUCKET.get(r.object_key);if(!stored)continue;
  const bytes=new Uint8Array(await new Response(stored.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const v=await env.XML_VALIDATOR.fetch('https://internal'+prefix+'/validate',{method:'POST',
   headers:{'Content-Type':'application/xml','X-AutoTax-MST':r.mst},body:bytes,redirect:'manual'});
  if(!v.ok)continue;
  const day=(await v.json())?.issueDay;
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))continue;
  await env.INDEX.prepare('UPDATE revisions SET issue_day=? WHERE vault_id=? AND mst=? AND identity=? AND revision=? AND sha256=? AND issue_day IS NULL')
   .bind(day,r.vault_id,r.mst,r.identity,r.revision,r.sha256).run();
  filled++;
 }
 return {filled};
}
