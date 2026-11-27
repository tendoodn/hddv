import {assertGrant,invoiceLookupRanges,invoiceIdentity,MAX_XML_BYTES} from './policy.mjs';
import {admitOperation} from './budget.mjs';
import {admitEligibility,admitResource} from './resource-budget.mjs';
import {cloudDeployment,cloudEligibilityEnabled} from './deployment.mjs';
import {isCalendarDay,parseCatalogQuery,readCatalogPage} from './catalog.mjs';
import {runPurge,backfillIssueDays} from './purge.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const failure=(code,status)=>Object.assign(Error(code),{status});
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
async function digest(bytes){return hex(await crypto.subtle.digest('SHA-256',bytes))}
async function bounded(stream,max){
 if(!stream)throw failure('empty_body',400);
 const reader=stream.getReader(),chunks=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();throw failure('payload_too_large',413)}chunks.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(n);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.byteLength}return bytes;
}
async function grant(env,req,mst,operation,allowNeverEnrolled=false){
 const authorization=req.headers.get('Authorization');
 if(!authorization||!/^Bearer [^\s]+$/.test(authorization))throw failure('unauthorized',401);
 if(!env.CLOUD_GRANTS)throw failure('grant_service_unavailable',503);
 const path=cloudDeployment(env.CLOUD_ENVIRONMENT).pathPrefix+'/authorize';
 const response=await env.CLOUD_GRANTS.fetch('https://internal'+path,{method:'POST',headers:{Authorization:authorization,'Content-Type':'application/json'},body:JSON.stringify({mst,operation}),redirect:'manual'});
 if(response.status===403&&allowNeverEnrolled&&cloudEligibilityEnabled(env)&&
    (await response.json().catch(()=>null))?.error==='cloud_never_enrolled')
  throw failure('cloud_never_enrolled',403);
 if(response.status===401||response.status===403)throw failure('cloud_access_denied',403);
 if(!response.ok)throw failure('grant_service_unavailable',503);
 const g=await response.json();
 try{assertGrant(g,{subject:g.subject,mst,operation});}catch{throw failure('cloud_access_denied',403)}
 if(typeof g.vaultId!=='string'||! /^[a-zA-Z0-9_-]{1,128}$/.test(g.vaultId))throw failure('cloud_access_denied',403);
 return g;
}
const stmt=(env,sql,...args)=>env.INDEX.prepare(sql).bind(...args);
// Date catalog: staging, or production once D1 010 is applied and the owner approves.
const catalogEnabled=env=>{const approval=cloudDeployment(env.CLOUD_ENVIRONMENT)?.approval;
 return !!approval&&env.CLOUD_XML_CATALOG_ENABLED===approval;};
const metaEnabled=env=>{const approval=cloudDeployment(env.CLOUD_ENVIRONMENT)?.approval;
 return !!approval&&env.CLOUD_XML_META_ENABLED===approval;};
// Tax status / signed day per invoice identity (not inside the XML).
async function readMeta(env,vaultId,mst,identities){
 if(!metaEnabled(env)||!identities.length)return new Map();
 // D1 permits 100 bound variables, including vaultId and mst.
 const unique=[...new Set(identities)],meta=new Map();
 const maxIdentities=98;
 for(let offset=0;offset<unique.length;offset+=maxIdentities){
  const chunk=unique.slice(offset,offset+maxIdentities);
  const marks=chunk.map(()=>'?').join(',');
  const {results}=await stmt(env,`SELECT identity,tax_status,signed_day FROM revision_meta WHERE vault_id=? AND mst=? AND identity IN (${marks})`,vaultId,mst,...chunk).all();
  for(const r of results)meta.set(r.identity,{taxStatus:r.tax_status,signedDay:r.signed_day});
 }
 return meta;
}
const withMeta=(items,meta)=>items.map(item=>{const m=meta.get(item.identity);return m?{...item,...(m.taxStatus!==null?{taxStatus:m.taxStatus}:{}),...(m.signedDay?{signedDay:m.signedDay}:{})}:item;});
async function writeMeta(req,env,g,mst){
 if(!metaEnabled(env))throw failure('cloud_meta_disabled',503);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type')||''))throw failure('json_required',415);
 const body=JSON.parse(new TextDecoder().decode(await bounded(req.body,128*1024)));
 const items=Array.isArray(body?.items)?body.items:null;
 if(!items||!items.length||items.length>100)throw failure('invalid_meta',400);
 const now=Date.now(),rows=[];
 for(const item of items){
  if(typeof item?.identity!=='string'||item.identity.length>2048)throw failure('invalid_meta',400);
  const status=item.taxStatus===null||item.taxStatus===undefined?null:Number(item.taxStatus);
  if(status!==null&&(!Number.isInteger(status)||status<0||status>99))throw failure('invalid_meta',400);
  const day=item.signedDay||null;if(day!==null&&!isCalendarDay(day))throw failure('invalid_meta',400);
  rows.push([item.identity,status,day]);
 }
 const statements=rows.map(([identity,status,day])=>stmt(env,`INSERT INTO revision_meta(vault_id,mst,identity,tax_status,signed_day,updated_at)
  SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM revisions WHERE vault_id=? AND mst=? AND identity=?)
  ON CONFLICT(vault_id,mst,identity) DO UPDATE SET tax_status=COALESCE(excluded.tax_status,tax_status),
   signed_day=COALESCE(excluded.signed_day,signed_day),updated_at=excluded.updated_at`,g.vaultId,mst,identity,status,day,now,g.vaultId,mst,identity));
 const results=await env.INDEX.batch(statements);
 return json({stored:results.reduce((n,r)=>n+(r?.meta?.changes||0),0)});
}
async function vault(env,g,mst){
 const v=await stmt(env,'SELECT cap_bytes,allocated_bytes FROM vaults WHERE vault_id=? AND mst=? AND enabled=1',g.vaultId,mst).first();
 if(!v)throw failure('cloud_access_denied',403);
 return v;
}
async function validate(env,bytes,mst){
 // A separate trusted validator MUST parse full XML securely and derive the
 // identity and direction from actual invoice parties. No regex-only parser.
 if(!env.XML_VALIDATOR)throw failure('validator_unavailable',503);
 let s;try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw failure('invalid_xml',400)}
 if(!s.trimStart().startsWith('<')||/<!\s*(?:DOCTYPE|ENTITY)/i.test(s))throw failure('invalid_xml',400);
 const path=cloudDeployment(env.CLOUD_ENVIRONMENT).pathPrefix+'/validate';
 const r=await env.XML_VALIDATOR.fetch('https://internal'+path,{method:'POST',headers:{'Content-Type':'application/xml','X-AutoTax-MST':mst},body:bytes,redirect:'manual'});
 if(r.status===400||r.status===415)throw failure('invalid_xml',400);
 if(!r.ok)throw failure('validator_unavailable',503);
 const row=await r.json();
 if(!row||!((row.kind==='purchase'&&String(row.nmmst)===mst)||(row.kind==='sold'&&String(row.nbmst)===mst)))throw failure('invoice_mst_mismatch',403);
 try{return {identity:invoiceIdentity(row),issueDay:row.issueDay}}catch{throw failure('invalid_invoice_identity',400)}
}
async function upload(req,env,g,mst){
 const rev=req.headers.get('X-Expected-Revision');
 if(rev===null||!/^\d+$/.test(rev)||!Number.isSafeInteger(Number(rev)))throw failure('expected_revision_required',400);
 if(req.headers.get('Content-Encoding')&&req.headers.get('Content-Encoding')!=='identity')throw failure('send_raw_xml',415);
 if(!/^application\/(?:xml|octet-stream)(?:;|$)/i.test(req.headers.get('Content-Type')||''))throw failure('xml_content_type_required',415);
 const bytes=await bounded(req.body,MAX_XML_BYTES);
 if(!bytes.length)throw failure('invalid_xml',400);
 const {identity,issueDay}=await validate(env,bytes,mst),sha=await digest(bytes);
 const indexDate=catalogEnabled(env);
 if(indexDate&&!isCalendarDay(issueDay))throw failure('validator_issue_day_unavailable',503);
 const lookupLatest=()=>stmt(env,'SELECT revision,sha256 FROM revisions WHERE vault_id=? AND mst=? AND identity=? ORDER BY revision DESC LIMIT 1',g.vaultId,mst,identity).first();
 const recordDay=revision=>stmt(env,`UPDATE revisions SET issue_day=?
  WHERE vault_id=? AND mst=? AND identity=? AND revision=? AND sha256=? AND issue_day IS NULL`,
  issueDay,g.vaultId,mst,identity,revision,sha);
 const unchanged=async revision=>{
  const again=await grant(env,req,mst,'write');if(again.subject!==g.subject||again.vaultId!==g.vaultId)throw failure('cloud_access_denied',403);
  if(indexDate)await recordDay(revision).run();
  return json({state:'unchanged',identity,sha256:sha,revision});
 };
 const latest=await lookupLatest();
 if(latest?.sha256===sha)return unchanged(latest.revision);
 if(Number(rev)!==(latest?.revision||0))throw failure('revision_conflict',409);
 const compressed=await bounded(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')),MAX_XML_BYTES+65536);
 const prefix=g.vaultId+'/'+mst+'/';
 const validKey=k=>typeof k==='string'&&k.startsWith(prefix)&&(k===prefix+sha+'.xml.gz'||new RegExp('^'+sha+'-[0-9a-f-]{36}\\.xml\\.gz$').test(k.slice(prefix.length)));
 // Exact retries reuse the original reservation. No timeout-based release or blind deletion.
 const lookupPending=()=>stmt(env,"SELECT id,sha256,expected_revision,raw_bytes,compressed_bytes,object_key FROM uploads WHERE vault_id=? AND mst=? AND identity=? AND state='pending'",g.vaultId,mst,identity).first();
 const matches=p=>p&&p.sha256===sha&&p.expected_revision===Number(rev)&&p.raw_bytes===bytes.byteLength&&validKey(p.object_key);
 let pending=await lookupPending();
 if(pending&&!matches(pending))throw failure('upload_conflict_or_pending',409);
 let id=pending?.id||crypto.randomUUID();
 let key=pending?.object_key||prefix+sha+'-'+id+'.xml.gz';
 if(!pending){
  const existing=await stmt(env,'SELECT object_key FROM objects WHERE vault_id=? AND mst=? AND sha256=? AND state=\'ready\'',g.vaultId,mst,sha).first();
  if(existing){if(!validKey(existing.object_key))throw failure('object_key_invalid',503);key=existing.object_key;}
  try{await stmt(env,'INSERT INTO uploads(id,vault_id,mst,identity,sha256,expected_revision,compressed_bytes,raw_bytes,object_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',id,g.vaultId,mst,identity,sha,Number(rev),compressed.byteLength,bytes.byteLength,key,Date.now()).run()}
  catch(e){
   const msg=String(e?.message);
   if(/quota/.test(msg))throw failure('cloud_quota',409);
   if(!/revision_conflict|UNIQUE constraint|object_pending/.test(msg))throw failure('reservation_failed',503);
   pending=await lookupPending();
   if(!matches(pending)){
    // The exact retry may have finished publishing before this request reserved space.
    const winner=await lookupLatest();
    if(winner?.sha256===sha&&winner.revision===Number(rev)+1)return unchanged(winner.revision);
    throw failure('upload_conflict_or_pending',409);
   }
   id=pending.id;key=pending.object_key;
  }
 }
 const object=await stmt(env,'SELECT state,reservation_id,object_key,compressed_bytes,raw_bytes FROM objects WHERE vault_id=? AND mst=? AND sha256=?',g.vaultId,mst,sha).first();
 if(!object||!validKey(object.object_key)||object.raw_bytes!==bytes.byteLength)throw failure('reservation_missing',503);
 if(object.state==='pending'){
  if(object.reservation_id!==id||object.object_key!==key)throw failure('upload_conflict_or_pending',409);
  if(compressed.byteLength!==object.compressed_bytes)throw failure('compression_changed_reconcile',503);
  // A prior retry may already have put the immutable R2 object. Conditional put cannot overwrite it.
  if(!await env.XML_BUCKET.head(key))await env.XML_BUCKET.put(key,compressed,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{contentType:'application/gzip'},customMetadata:{sha256:sha}});
 }else if(object.state!=='ready')throw failure('object_state_invalid',503);
 key=object.object_key;
 // Verify stored compressed size, decompressed bytes and SHA, even for a previously ready object.
 const stored=await env.XML_BUCKET.get(key);
 if(!stored||stored.size!==object.compressed_bytes)throw failure('object_missing_reconcile',503);
 let restored;try{restored=await bounded(stored.body.pipeThrough(new DecompressionStream('gzip')),MAX_XML_BYTES)}catch{throw failure('integrity_failure',503)}
 if(restored.byteLength!==bytes.byteLength||await digest(restored)!==sha)throw failure('integrity_failure',503);
 const verified=await grant(env,req,mst,'write');
 if(verified.vaultId!==g.vaultId||verified.subject!==g.subject)throw failure('cloud_access_denied',403);
 // Concurrent identical retries may finalize once; require an exact published revision on readback.
 const finalize=stmt(env,"UPDATE uploads SET state='ready' WHERE id=? AND state='pending'",id);
 if(indexDate)await env.INDEX.batch([finalize,recordDay(Number(rev)+1)]);
 else await finalize.run();
 const published=await stmt(env,'SELECT sha256 FROM revisions WHERE vault_id=? AND mst=? AND identity=? AND revision=?',g.vaultId,mst,identity,Number(rev)+1).first();
 if(published?.sha256!==sha)throw failure('finalization_unverified',503);
 const usage=await vault(env,g,mst);
 return json({state:'ready',identity,sha256:sha,revision:Number(rev)+1,usedBytes:usage.allocated_bytes,limitBytes:usage.cap_bytes,warning:usage.allocated_bytes>=usage.cap_bytes*.9},201);
}
async function handle(req,env,url,path){
 try{
  const mst=url.searchParams.get('mst')||'';
  const catalog=path==='/v1/catalog';
  if(catalog&&!catalogEnabled(env))throw failure('cloud_catalog_disabled',503);
  const operation=(req.method==='PUT'&&path==='/v1/xml')||(req.method==='POST'&&path==='/v1/meta')?'write':req.method==='GET'&&['/v1/manifest','/v1/xml','/v1/usage','/v1/catalog'].includes(path)?'read':null;
  const validMst=/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/.test(mst);
  if(path==='/v1/eligibility'){
   if(!cloudEligibilityEnabled(env)||req.method!=='GET'||!validMst||
      [...url.searchParams.keys()].some(key=>key!=='mst')||url.searchParams.getAll('mst').length!==1)
    throw failure('invalid_lookup',400);
   if(!/^Bearer [^\s]+$/.test(req.headers.get('Authorization')||''))throw failure('unauthorized',401);
   if(!await admitEligibility(env.INDEX))throw failure('cloud_eligibility_budget',429);
   await grant(env,req,mst,'eligibility',true);
   throw failure('cloud_access_denied',403);
  }
  const resourceKind=!operation||!validMst?'invalid':path==='/v1/meta'?'meta':operation==='write'?'write':path==='/v1/xml'?'xml':'read';
  if(!await admitResource(env,resourceKind))throw failure('cloud_resource_budget',429);
  if(!validMst)throw failure('invalid_mst',400);
  if(!operation)throw failure('not_found',404);
  const hash=url.searchParams.get('sha256'),requestedIdentity=url.searchParams.get('identity');
  const expectedSource=url.searchParams.get('source');
  if(expectedSource!==null&&(operation!=='read'||path!=='/v1/xml'||requestedIdentity!==null||
    !/^[a-f0-9]{64}$/.test(hash||'')||!/^[a-f0-9]{64}$/.test(expectedSource)||url.searchParams.getAll('source').length!==1))
   throw failure('invalid_xml_source',400);
  const period=catalog?parseCatalogQuery(url.searchParams):null;
  if(catalog&&!period)throw failure('invalid_catalog_query',400);
  const g=await grant(env,req,mst,operation,path==='/v1/xml'&&operation==='read'&&requestedIdentity!==null&&hash===null),
   v=await vault(env,g,mst);
  if(!await admitOperation(env,path,operation))throw failure('cloud_operation_budget',429);
  if(path==='/v1/meta')return await writeMeta(req,env,g,mst);
  if(operation==='write')return await upload(req,env,g,mst);
  const verifyReadGrant=async()=>{
   const verified=await grant(env,req,mst,'read');
   if(verified.subject!==g.subject||verified.vaultId!==g.vaultId)throw failure('cloud_access_denied',403);
  };
  const source=()=>digest(new TextEncoder().encode(g.vaultId));
  if(catalog){
   const scope=await digest(new TextEncoder().encode(JSON.stringify([g.subject,g.vaultId,mst,period.from,period.to])));
   if(period.scope!==null&&period.scope!==scope)throw failure('catalog_cursor_scope_mismatch',400);
   const page=await readCatalogPage(env.INDEX,g.vaultId,mst,period,scope);
   const items=withMeta(page.items,await readMeta(env,g.vaultId,mst,page.items.map(i=>i.identity)));
   await verifyReadGrant();
   return json({...page,items});
  }
  if(path==='/v1/usage'){
   await verifyReadGrant();
   return json({allocatedBytes:v.allocated_bytes,limitBytes:v.cap_bytes,warning:v.allocated_bytes>=v.cap_bytes*.9});
  }
  if(path==='/v1/manifest'){
   const after=url.searchParams.get('after')||'0';if(!/^\d+$/.test(after)||!Number.isSafeInteger(Number(after)))throw failure('invalid_cursor',400);
   const latest=url.searchParams.get('latest')==='1';
   const limit=latest?8:100;
   const revision=latest?' AND r.revision=(SELECT MAX(v.revision) FROM revisions v WHERE v.vault_id=r.vault_id AND v.mst=r.mst AND v.identity=r.identity)':'';
   const result=await stmt(env,`SELECT r.seq,r.identity,r.revision,r.sha256,r.created_at FROM revisions r JOIN objects o ON o.vault_id=r.vault_id AND o.mst=r.mst AND o.sha256=r.sha256 WHERE r.vault_id=? AND r.mst=? AND r.seq>? AND o.state='ready'${revision} ORDER BY r.seq LIMIT ?`,g.vaultId,mst,Number(after),limit+1).all();
   const plain=result.results.slice(0,limit);
   const items=withMeta(plain,await readMeta(env,g.vaultId,mst,plain.map(i=>i.identity)));
   await verifyReadGrant();
   return json({items,next:plain.at(-1)?.seq??Number(after),more:result.results.length>limit,...(latest?{source:await source()}:{})});
  }
  const boundSource=expectedSource===null?null:await source();
  if(boundSource!==expectedSource)throw failure('cloud_source_changed',409);
  let o;
  if(requestedIdentity!==null){
   if(hash!==null)throw failure('ambiguous_xml_lookup',400);
   let ranges;try{ranges=invoiceLookupRanges(requestedIdentity,mst)}catch{throw failure('invalid_invoice_identity',400)}
   const scope=ranges.map(()=>'(r.vault_id=? AND r.mst=? AND r.identity BETWEEN ? AND ?)').join(' OR ');
   const {results}=await stmt(env,`SELECT r.seq,r.sha256,o.object_key,o.raw_bytes,o.state FROM revisions r LEFT JOIN objects o ON o.vault_id=r.vault_id AND o.mst=r.mst AND o.sha256=r.sha256 WHERE (${scope}) AND r.revision=(SELECT MAX(v.revision) FROM revisions v WHERE v.vault_id=r.vault_id AND v.mst=r.mst AND v.identity=r.identity) LIMIT 2`,...ranges.flatMap(([start,end])=>[g.vaultId,mst,start,end])).all();
   if(results.length!==1){
    await verifyReadGrant();
    throw results.length?failure('ambiguous_invoice_identity',409):failure('not_found',404);
   }
   [o]=results;
   if(o.state!=='ready')throw failure('object_missing_reconcile',503);
  }else{
   if(!/^[a-f0-9]{64}$/.test(hash||''))throw failure('invalid_hash',400);
   o=await stmt(env,"SELECT o.sha256,o.object_key,o.raw_bytes FROM objects o WHERE o.vault_id=? AND o.mst=? AND o.sha256=? AND o.state='ready' AND EXISTS(SELECT 1 FROM revisions r WHERE r.vault_id=o.vault_id AND r.mst=o.mst AND r.sha256=o.sha256)",g.vaultId,mst,hash).first();
   if(!o){
    if(boundSource)await verifyReadGrant();
    throw failure('not_found',404);
   }
  }
  const stored=await env.XML_BUCKET.get(o.object_key);if(!stored)throw failure('object_missing_reconcile',503);
  const bytes=await bounded(stored.body.pipeThrough(new DecompressionStream('gzip')),MAX_XML_BYTES);
  if(bytes.byteLength!==o.raw_bytes||await digest(bytes)!==o.sha256)throw failure('integrity_failure',503);
  await verifyReadGrant();
  const headers={'Content-Type':'application/xml','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-XML-SHA256':o.sha256};
  if(requestedIdentity!==null){
   if(!Number.isSafeInteger(o.seq)||o.seq<1)throw failure('integrity_failure',503);
   headers['X-XML-Sequence']=String(o.seq);
   headers['X-XML-Source']=await source();
  }else if(boundSource)headers['X-XML-Source']=boundSource;
  return new Response(bytes,{headers});
 }catch(e){return json({error:e.status?e.message:'cloud_unavailable'},e.status||503)}
}

// Cron: backfill catalog dates, then the owner-approved 7-day purge (both env-gated).
async function scheduled(_event,env){
 const deployment=cloudDeployment(env.CLOUD_ENVIRONMENT);
 if(!deployment||env.CLOUD_ENABLED!==deployment.approval||!env.INDEX||!env.XML_BUCKET)return;
 try{await backfillIssueDays(env)}catch(error){console.error('backfill',error?.message)}
 try{await runPurge(env)}catch(error){console.error('purge',error?.message)}
}
export default {scheduled,async fetch(req,env){
 const deployment=cloudDeployment(env.CLOUD_ENVIRONMENT);
 if(!deployment||env.CLOUD_ENABLED!==deployment.approval||!env.INDEX||!env.XML_BUCKET||!env.CLOUD_GRANTS||!env.XML_VALIDATOR)return json({error:'cloud_disabled'},503);
 const url=new URL(req.url);
 const prefix=deployment.pathPrefix;
 if(prefix&&!url.pathname.startsWith(prefix+'/'))return json({error:'cloud_route_mismatch'},503);
 const response=await handle(req,env,url,url.pathname.slice(prefix.length));
 // Pages must verify this service marker before it permits fallback on a 404.
 if(prefix)response.headers.set('X-AutoTax-Cloud-Environment','production');
 return response;
}};
