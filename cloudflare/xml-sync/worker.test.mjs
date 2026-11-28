import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from './worker.mjs';
import validator from './validator.mjs';
import {reconcileReservation} from './reconcile.mjs';
const mst='0123456789',subject='fixture-user',vaultId='vault-a',invoice={kind:'purchase',form:'hddt',khmshdon:'1',khhdon:'C26TAA',shdon:'001',nbmst:'0987654321',nmmst:mst};
const xml='<HDon><DLHDon><TTChung><SHDon>001</SHDon></TTChung></DLHDon></HDon>';
const sql=p=>readFileSync(new URL(p,import.meta.url),'utf8');
function harness(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(sql('./001-schema.sql'));db.exec(sql('./002-grants.sql'));db.exec(sql('./003-operation-budget.sql'));db.exec(sql('./004-reconciliation.sql'));db.exec(sql('./005-shared-grants.sql'));db.exec(sql('./006-resource-budget.sql'));db.exec(sql('./007-vault-lifecycle.sql'));db.exec(sql('./010-issue-date-index.sql'));db.exec(sql('./012-revision-meta.sql'));db.exec(sql('./013-account-quota.sql'));
 db.exec('UPDATE cloud_resource_limits SET max_requests=1000,max_auth_calls=10000,max_r2_reads=10000,max_r2_writes=10000,max_work_bytes=100000000000,max_d1_calls=100000');
 db.exec('UPDATE cloud_operation_limits SET max_reads=100,max_writes=100,max_r2_reads=200,max_r2_writes=100');
 db.exec("UPDATE cloud_budget SET cap_bytes=100000; INSERT INTO vaults(vault_id,mst,enabled,cap_bytes) VALUES('vault-a','0123456789',1,100000)");
 const state={writeFailures:0,grantCalls:0,denyOnCall:Infinity,puts:0,validatorCalls:0};
 const map=new Map(),metadata=new Map();
 const INDEX={prepare(query){return {bind(...args){assert.ok(args.length<=100,'D1 bind limit: '+args.length);return {first:async()=>db.prepare(query).get(...args),all:async()=>({results:db.prepare(query).all(...args)}),run:async()=>db.prepare(query).run(...args),runSync:()=>db.prepare(query).run(...args)}}}},
  async batch(list){db.exec('BEGIN');try{const out=list.map(x=>({meta:x.runSync()}));db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
 const XML_BUCKET={
  async head(k){return map.has(k)?{size:map.get(k).length,customMetadata:metadata.get(k)}:null},
  async put(k,bytes,options){assert.equal(options.onlyIf.get('If-None-Match'),'*');state.puts++;if(map.has(k))return null;if(state.writeFailures>0){state.writeFailures--;throw Error('fixture failure')}map.set(k,new Uint8Array(bytes));metadata.set(k,options.customMetadata);return {size:bytes.length}},
  async delete(keys){for(const k of [].concat(keys)){map.delete(k);metadata.delete(k)}},
  async list({prefix='',cursor,limit=1000}={}){const all=[...map.keys()].filter(k=>k.startsWith(prefix)).sort(),start=Number(cursor||0),page=all.slice(start,start+limit);
   return {objects:page.map(key=>({key})),truncated:start+limit<all.length,cursor:String(start+limit)}},
  async get(k){const b=map.get(k);return b?{size:b.length,body:new Blob([b]).stream()}:null}
 };
 const env={CLOUD_MAINTENANCE_ENABLED:'staging-approved',CLOUD_ENABLED:'staging-approved',INDEX,XML_BUCKET,CLOUD_GRANTS:{async fetch(){state.grantCalls++;if(state.grantCalls>=state.denyOnCall)return new Response(null,{status:403});return Response.json({subject,mst,vaultId,active:true,expiresAt:Date.now()+60000,operations:['read','write']})}},XML_VALIDATOR:{async fetch(){state.validatorCalls++;return Response.json(invoice)}}};
 const request=(method,path,body,revision=0)=>new Request('https://fixture/v1/'+path+'?mst='+mst,{method,headers:{Authorization:'Bearer fixture',...(method==='PUT'?{'Content-Type':'application/xml','X-Expected-Revision':String(revision)}:{})},...(body?{body}:{})});
 const send=(method,path,body,revision)=>worker.fetch(request(method,path,body,revision),env);
 const usage=()=>db.prepare('SELECT allocated_bytes FROM cloud_budget').get().allocated_bytes;
 const revisions=()=>db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n;
 return {state,map,env,db,send,usage,revisions,request};
}
test('initial gate denies every endpoint without bindings',async()=>assert.equal((await worker.fetch(new Request('https://fixture/v1/usage?mst='+mst),{})).status,503));
test('R2 failure retains reservation; exact retry publishes once and restores exact bytes',async t=>{
 const h=harness(t);h.state.writeFailures=1;
 assert.equal((await h.send('PUT','xml',xml,0)).status,503);
 const reserved=h.usage();assert.ok(reserved>0);assert.equal(h.revisions(),0);
 assert.equal((await h.send('PUT','xml',xml+' ',0)).status,409);
 const ready=await h.send('PUT','xml',xml,0);assert.equal(ready.status,201);
 const result=await ready.json();assert.equal(h.usage(),reserved);assert.equal(h.revisions(),1);
 const duplicate=await h.send('PUT','xml',xml,0);assert.equal((await duplicate.json()).state,'unchanged');assert.equal(h.usage(),reserved);
 const read=await worker.fetch(new Request('https://fixture/v1/xml?mst='+mst+'&sha256='+result.sha256,{headers:{Authorization:'Bearer fixture'}}),h.env);
 assert.equal(read.status,200);assert.equal(await read.text(),xml);
});
test('a SHA read bound to the previous manifest source stops before R2',async t=>{
 const h=harness(t);
 const upload=await h.send('PUT','xml',xml,0);
 assert.equal(upload.status,201);
 const {sha256}=await upload.json();
 const request=query=>worker.fetch(new Request('https://fixture/v1/'+query,{headers:{Authorization:'Bearer fixture'}}),h.env);
 const manifest=await (await request('manifest?mst='+mst+'&latest=1')).json();
 const read='xml?mst='+mst+'&sha256='+sha256+'&source=';
 const valid=await request(read+manifest.source);
 assert.equal(valid.status,200);
 assert.equal(valid.headers.get('X-XML-Source'),manifest.source);
 assert.equal(await valid.text(),xml);
 h.env.XML_BUCKET.get=()=>assert.fail('outdated source accessed R2');
 const changed=await request(read+'b'.repeat(64));
 assert.equal(changed.status,409);
 assert.deepEqual(await changed.json(),{error:'cloud_source_changed'});
 assert.equal((await request(read+'invalid')).status,400);
});
test('revocation after R2 write leaves pending; later authorized exact retry verifies existing bytes',async t=>{
 const h=harness(t);h.state.denyOnCall=2;assert.equal((await h.send('PUT','xml',xml,0)).status,403);
 assert.equal(h.revisions(),0);assert.equal(h.map.size,1);assert.equal(h.state.puts,1);
 h.state.denyOnCall=Infinity;assert.equal((await h.send('PUT','xml',xml,0)).status,201);
 assert.equal(h.revisions(),1);assert.equal(h.state.puts,1);
});
test('tampered stored compressed bytes never publish',async t=>{
 const h=harness(t);h.state.denyOnCall=2;assert.equal((await h.send('PUT','xml',xml,0)).status,403);
 const [key,b]=h.map.entries().next().value;b[0]^=0xff;h.map.set(key,b);h.state.denyOnCall=Infinity;
 const r=await h.send('PUT','xml',xml,0);assert.equal(r.status,503);assert.equal((await r.json()).error,'integrity_failure');assert.equal(h.revisions(),0);
});
test('stale revision rejected; changed XML creates new revision',async t=>{
 const h=harness(t);assert.equal((await h.send('PUT','xml',xml,0)).status,201);
 assert.equal((await h.send('PUT','xml',xml+' ',0)).status,409);
 assert.equal((await h.send('PUT','xml',xml+' ',1)).status,201);
 assert.equal(h.revisions(),2);
});
test('late reservation returns the winning revision only for the same XML and live grant',{timeout:5000},async t=>{
 for(const scenario of ['same XML','different XML','revoked grant'])await t.test(scenario,async t=>{
  const h=harness(t);
  const reachedInsert=Promise.withResolvers(),resumeInsert=Promise.withResolvers();
  const prepare=h.env.INDEX.prepare;
  let firstInsert=true;
  h.env.INDEX.prepare=query=>{
   if(!query.startsWith('INSERT INTO uploads')||!firstInsert)return prepare(query);
   firstInsert=false;
   return {bind(...args){
    const statement=prepare(query).bind(...args);
    return {...statement,async run(){
     reachedInsert.resolve();
     await resumeInsert.promise;
     return statement.run();
    }};
   }};
  };
  const retry=h.send('PUT','xml',scenario==='different XML'?xml+' ':xml,0);
  await reachedInsert.promise;
  let winner;
  try{
   const response=await h.send('PUT','xml',xml,0);
   assert.equal(response.status,201);
   winner=await response.json();
   if(scenario==='revoked grant')h.state.denyOnCall=h.state.grantCalls+1;
  }finally{
   resumeInsert.resolve();
  }
  const result=await retry;
  if(scenario==='same XML'){
   assert.equal(result.status,200);
   assert.deepEqual(await result.json(),{state:'unchanged',identity:winner.identity,sha256:winner.sha256,revision:1});
  }else{
   assert.equal(result.status,scenario==='different XML'?409:403);
  }
  assert.equal(h.revisions(),1);
  assert.equal(h.state.puts,1);
  assert.equal(h.usage(),winner.usedBytes);
 });
});
test('DTD blocked before validator and quota reservation',async t=>{
 const h=harness(t);assert.equal((await h.send('PUT','xml','<!DOCTYPE HDon [<!ENTITY bad SYSTEM "file:///fixture">]><HDon>&bad;</HDon>',0)).status,400);
 assert.equal(h.state.validatorCalls,0);assert.equal(h.usage(),0);
});
test('cloud grant ledger allows one owner per vault and one vault per owner/MST',t=>{
 const h=harness(t),u='12345678-1234-1234-1234-123456789abc',v='12345678-1234-1234-1234-123456789abd';
 h.db.prepare('INSERT INTO cloud_grants(subject,mst,vault_id,expires_at) VALUES(?,?,?,?)').run(u,mst,vaultId,Date.now()+60000);
 assert.equal(h.db.prepare('SELECT active FROM cloud_grants').get().active,0);
 assert.throws(()=>h.db.prepare('INSERT INTO cloud_grants(subject,mst,vault_id,expires_at) VALUES(?,?,?,?)').run(v,mst,vaultId,Date.now()+60000),/UNIQUE/);
 h.db.prepare('INSERT INTO vaults(vault_id,mst) VALUES(?,?)').run('vault-b',mst);
 assert.throws(()=>h.db.prepare('INSERT INTO cloud_grants(subject,mst,vault_id,expires_at) VALUES(?,?,?,?)').run(u,mst,'vault-b',Date.now()+60000),/UNIQUE/);
});

test('Worker calls actual strict XML validator, restores exact original and denies wrong parties',async t=>{
 const h=harness(t);
 h.env.XML_VALIDATOR={fetch:(url,opts)=>validator.fetch(new Request(url,opts),{XML_VALIDATOR_ENABLED:'staging-approved'})};
 const original='<HDon><DLHDon><TTChung><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon><SHDon>00000123</SHDon><NLap>2026-11-25</NLap></TTChung><NDHDon><NBan><MST>0987654321</MST></NBan><NMua><MST>0123456789</MST></NMua><TToan/></NDHDon></DLHDon></HDon>';
 assert.equal((await h.send('PUT','xml',original.replace('0123456789','1111111111'),0)).status,400);
 assert.equal(h.usage(),0);assert.equal(h.state.puts,0);
 const result=await h.send('PUT','xml',original,0);assert.equal(result.status,201);
 const body=await result.json();assert.equal(JSON.parse(body.identity)[4],'00000123');
 const res=await worker.fetch(new Request('https://fixture/v1/xml?mst='+mst+'&sha256='+body.sha256,{headers:{Authorization:'Bearer fixture'}}),h.env);
 assert.equal(res.status,200);assert.equal(await res.text(),original);
});
test('closed operation budget blocks write before validator and R2',async t=>{
 const h=harness(t);h.db.exec('UPDATE cloud_operation_limits SET max_writes=0');
 const r=await h.send('PUT','xml',xml,0);assert.equal(r.status,429);assert.equal((await r.json()).error,'cloud_operation_budget');
 assert.equal(h.state.validatorCalls,0);assert.equal(h.usage(),0);assert.equal(h.state.puts,0);
});
test('unavailable validator is retriable, not falsely reported as invalid XML',async t=>{
 const h=harness(t);h.env.XML_VALIDATOR={fetch:async()=>new Response(null,{status:503})};
 const r=await h.send('PUT','xml',xml,0);assert.equal(r.status,503);assert.equal((await r.json()).error,'validator_unavailable');assert.equal(h.usage(),0);
});

const stale=()=>Date.now()+86400001;
const reservation=h=>h.db.prepare("SELECT id,object_key FROM uploads WHERE state='pending'").get();
test('missing stale object fenced, refunded once; old writer cannot overwrite; fresh retry gets new key',async t=>{
 const h=harness(t);h.state.writeFailures=1;assert.equal((await h.send('PUT','xml',xml,0)).status,503);
 const held=h.usage(),old=reservation(h);assert.ok(held>0);
 assert.equal((await reconcileReservation(h.env,old.id)).state,'too_recent');assert.equal(h.usage(),held);
 const result=await reconcileReservation(h.env,old.id,stale());assert.deepEqual(result,{state:'abandoned',releasedBytes:held});
 assert.equal(h.usage(),0);assert.equal(h.revisions(),0);assert.equal(h.map.get(old.object_key).length,0);
 assert.equal(await h.env.XML_BUCKET.put(old.object_key,new Uint8Array([1,2,3]),{onlyIf:new Headers({'If-None-Match':'*'})}),null);
 assert.equal((await reconcileReservation(h.env,old.id,stale())).state,'already_abandoned');assert.equal(h.usage(),0);
 assert.equal((await h.send('PUT','xml',xml,0)).status,201);assert.equal(h.usage(),held);assert.equal(h.revisions(),1);
 const current=h.db.prepare('SELECT object_key FROM objects').get();assert.notEqual(current.object_key,old.object_key);
});
test('nonempty R2 objects never deleted or refunded, even when old or corrupt',async t=>{
 const h=harness(t);h.state.denyOnCall=2;assert.equal((await h.send('PUT','xml',xml,0)).status,403);
 const old=reservation(h),held=h.usage(),data=h.map.get(old.object_key).slice();
 assert.equal((await reconcileReservation(h.env,old.id,stale())).state,'retain_object');assert.deepEqual(h.map.get(old.object_key),data);assert.equal(h.usage(),held);assert.equal(h.revisions(),0);
});
test('simultaneous reconciliations refund once',async t=>{
 const h=harness(t);h.state.writeFailures=1;await h.send('PUT','xml',xml,0);const old=reservation(h);const held=h.usage();
 const results=await Promise.all([reconcileReservation(h.env,old.id,stale()),reconcileReservation(h.env,old.id,stale())]);
 assert.equal(results.filter(x=>x.state==='abandoned').length,1);assert.equal(h.usage(),0);assert.equal(h.db.prepare('SELECT SUM(released_bytes) AS n FROM abandoned_uploads').get().n,held);
});
test('actual put wins race with tombstone; reservation remains intact',async t=>{
 const h=harness(t);h.state.writeFailures=1;await h.send('PUT','xml',xml,0);const old=reservation(h),held=h.usage();const put=h.env.XML_BUCKET.put;
 h.env.XML_BUCKET.put=async (k,b,o)=>{if(b.length===0)await put(k,new Uint8Array([1,2,3]),{onlyIf:new Headers({'If-None-Match':'*'})});return put(k,b,o)};
 assert.equal((await reconcileReservation(h.env,old.id,stale())).state,'retain_object');assert.equal(h.usage(),held);assert.equal(h.map.get(old.object_key).length,3);
});
test('maintenance gate and budget deny before R2 touch',async t=>{
 const h=harness(t);h.state.writeFailures=1;await h.send('PUT','xml',xml,0);const old=reservation(h),puts=h.state.puts;
 await assert.rejects(()=>reconcileReservation({...h.env,CLOUD_MAINTENANCE_ENABLED:'disabled'},old.id,stale()),/maintenance_disabled/);
 h.db.exec('UPDATE cloud_resource_limits SET max_requests=0');assert.equal((await reconcileReservation(h.env,old.id,stale())).state,'budget_blocked');assert.equal(h.state.puts,puts);
});
test('published revision prevents abandonment and retains ready storage',async t=>{
 const h=harness(t);await h.send('PUT','xml',xml,0);const old=h.db.prepare('SELECT id FROM uploads').get();const held=h.usage();
 assert.equal((await reconcileReservation(h.env,old.id,stale())).state,'not_pending');assert.equal(h.usage(),held);assert.equal(h.revisions(),1);
});
test('ready reuse abandoned without deleting shared object or refunding used bytes',async t=>{
 const h=harness(t);await h.send('PUT','xml',xml,0);const o=h.db.prepare('SELECT * FROM objects').get(),held=h.usage();
 h.db.prepare('INSERT INTO uploads(id,vault_id,mst,identity,sha256,expected_revision,compressed_bytes,raw_bytes,object_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run('reuse',vaultId,mst,'another-invoice',o.sha256,0,o.compressed_bytes,o.raw_bytes,o.object_key,1000);
 assert.deepEqual(await reconcileReservation(h.env,'reuse',stale()),{state:'abandoned',releasedBytes:0});assert.equal(h.usage(),held);assert.equal(h.map.size,1);assert.equal(h.revisions(),1);
});
test('resource budget blocks before external auth, validation or R2',async t=>{
 const h=harness(t);h.db.exec('UPDATE cloud_resource_limits SET max_auth_calls=0');const r=await h.send('PUT','xml',xml,0);assert.equal(r.status,429);assert.equal((await r.json()).error,'cloud_resource_budget');assert.equal(h.state.grantCalls,0);assert.equal(h.state.validatorCalls,0);assert.equal(h.state.puts,0);
});
test('revoked grant before manifest return suppresses metadata',async t=>{
 const h=harness(t);h.state.denyOnCall=2;assert.equal((await h.send('GET','manifest')).status,403);
});

test('invoice metadata: write needs a stored revision, merges, and is returned by manifest',async t=>{
 const h=harness(t);h.env.CLOUD_XML_META_ENABLED='staging-approved';
 const meta=items=>h.env&&worker.fetch(new Request('https://fixture/v1/meta?mst='+mst,{method:'POST',headers:{Authorization:'Bearer fixture','Content-Type':'application/json'},body:JSON.stringify({items})}),h.env);
 const created=await (await h.send('PUT','xml',xml,0)).json();
 assert.equal((await (await meta([{identity:'["purchase","x"]',taxStatus:1}])).json()).stored,0);
 assert.equal((await meta([{identity:created.identity,taxStatus:1,signedDay:'2026-11-05'}])).status,200);
 assert.equal((await meta([{identity:created.identity,taxStatus:3}])).status,200);
 assert.equal((await meta([{identity:created.identity,taxStatus:500}])).status,400);
 assert.equal((await meta([{identity:created.identity,signedDay:'2026-13-40'}])).status,400);
 const list=await (await h.send('GET','manifest')).json();
 assert.deepEqual([list.items[0].taxStatus,list.items[0].signedDay],[3,'2026-11-05']);
 delete h.env.CLOUD_XML_META_ENABLED;
 assert.equal((await meta([{identity:created.identity,taxStatus:1}])).status,503);
 assert.equal((await (await h.send('GET','manifest')).json()).items[0].taxStatus,undefined);
});
test('catalog gate accepts production only with production approval',async t=>{
 const h=harness(t);
 const catalog=()=>worker.fetch(new Request('https://fixture/v1/catalog?mst='+mst+'&from=2026-11-01&to=2026-11-30',{headers:{Authorization:'Bearer fixture'}}),h.env);
 assert.equal((await catalog()).status,503);
 h.env.CLOUD_XML_CATALOG_ENABLED='staging-approved';
 assert.equal((await catalog()).status,200);
 h.env.CLOUD_XML_CATALOG_ENABLED='production-approved';
 assert.equal((await catalog()).status,503);
});
test('purge v2: claim, fence first, delete only after settle, orphan R2 keys, guarded mark',async t=>{
 const {runPurge,purgeVaultMst,FENCE_SETTLE_MS}=await import('./purge.mjs');
 const h=harness(t),user='00000000-0000-0000-0000-000000000001',claim='11111111-1111-4111-8111-111111111111';
 h.db.exec("INSERT INTO cloud_grants(subject,mst,vault_id,active,can_read,can_write,expires_at) VALUES('"+user+"','"+mst+"','vault-a',1,1,1,9999999999999)");
 await h.send('PUT','xml',xml,0);
 h.map.set('vault-a/'+mst+'/orphan-1.xml.gz',new Uint8Array([1]));
 h.map.set('vault-b/'+mst+'/keep.xml.gz',new Uint8Array([2]));
 assert.equal(h.map.size,3);
 assert.deepEqual(await runPurge(h.env),{skipped:'disabled'});
 const calls=[];let fencedAt=null,answers={};
 h.env.CLOUD_PURGE_ENABLED='staging-approved';h.env.SUPABASE_SERVICE_ROLE_KEY='k';
 h.env.fetch=async(url,init)=>{const name=url.split('/').pop();calls.push(name);
  if(name==='autotax_cloud_claim_purges_v2')return Response.json([{user_id:user,mst,claim_id:claim,fenced_at:fencedAt}]);
  return Response.json(name in answers?answers[name]:true)};
 const now=Date.now();
 // Run 1: fence only.
 assert.deepEqual(await runPurge(h.env,now),{fenced:1,purged:0});
 assert.equal(h.map.size,3);
 assert.equal(h.db.prepare('SELECT enabled FROM vaults').get().enabled,0);
 assert.equal(h.db.prepare('SELECT active FROM cloud_grants').get().active,0);
 assert.equal((await h.send('GET','manifest')).status,403);
 // Run 2: fenced too recently -> nothing deleted.
 fencedAt=new Date(now).toISOString();
 assert.deepEqual(await runPurge(h.env,now+FENCE_SETTLE_MS-1),{fenced:0,purged:0});
 assert.equal(h.map.size,3);
 // Run 3: lost mark (claim taken over) is an error, data already gone is fine to redo.
 answers.autotax_cloud_mark_purged_v2=null;
 await assert.rejects(()=>runPurge(h.env,now+FENCE_SETTLE_MS),/purge_mark_lost/);
 delete answers.autotax_cloud_mark_purged_v2;
 assert.deepEqual(await runPurge(h.env,now+FENCE_SETTLE_MS),{fenced:0,purged:1});
 assert.deepEqual([...h.map.keys()],['vault-b/'+mst+'/keep.xml.gz']);
 for(const table of ['objects','revisions','uploads','cloud_grants','vaults','revision_meta'])
  assert.equal(h.db.prepare('SELECT COUNT(*) AS n FROM '+table).get().n,0,table);
 assert.equal(h.db.prepare('SELECT allocated_bytes FROM cloud_budget').get().allocated_bytes,0);
 assert.deepEqual(calls.filter(c=>c!=='autotax_cloud_claim_purges_v2'),['autotax_cloud_fence_purge_v2','autotax_cloud_mark_purged_v2','autotax_cloud_mark_purged_v2']);
 assert.ok(!calls.some(c=>/_v1$/.test(c)));
 assert.equal(await purgeVaultMst(h.env,'vault-a',mst),true);
});
test('purge v2: lost fence stops before any deletion; malformed claims are ignored',async t=>{
 const {runPurge}=await import('./purge.mjs');
 const h=harness(t),user='00000000-0000-0000-0000-000000000001';
 h.db.exec("INSERT INTO cloud_grants(subject,mst,vault_id,active,can_read,can_write,expires_at) VALUES('"+user+"','"+mst+"','vault-a',1,1,1,9999999999999)");
 await h.send('PUT','xml',xml,0);
 h.env.CLOUD_PURGE_ENABLED='staging-approved';h.env.SUPABASE_SERVICE_ROLE_KEY='k';
 h.env.fetch=async url=>url.endsWith('claim_purges_v2')
  ?Response.json([{user_id:user,mst,claim_id:'not-a-uuid'},{user_id:user,mst,claim_id:'22222222-2222-4222-8222-222222222222'}])
  :Response.json(null);
 await assert.rejects(()=>runPurge(h.env),/purge_fence_lost/);
 assert.equal(h.map.size,1);
 assert.equal(h.db.prepare('SELECT COUNT(*) AS n FROM objects').get().n,1);
});

test('full 100-item manifest retains metadata across D1 chunks and preserves cursor',async t=>{
 const h=harness(t);
 h.env.CLOUD_XML_META_ENABLED='staging-approved';
 const uploaded=await h.send('PUT','xml',xml,0);assert.equal(uploaded.status,201);
 const {sha256}=await uploaded.json();
 // Reuse a ready object to seed 101 distinct invoice identities, no external writes.
 const add=h.db.prepare('INSERT INTO revisions(vault_id,mst,identity,revision,sha256,created_at) VALUES(?,?,?,?,?,?)');
 const meta=h.db.prepare('INSERT INTO revision_meta(vault_id,mst,identity,tax_status,signed_day,updated_at) VALUES(?,?,?,?,?,?)');
 const initial=h.db.prepare('SELECT identity FROM revisions').get().identity;
 meta.run(vaultId,mst,initial,1,'2026-11-05',1);
 for(let i=1;i<=100;i++){
  const id='fixture-identity-'+i;
  add.run(vaultId,mst,id,1,sha256,i);
  meta.run(vaultId,mst,id,i%10,'2026-11-06',i);
 }
 const response=await h.send('GET','manifest');assert.equal(response.status,200);
 const page=await response.json();
 assert.equal(page.items.length,100);assert.equal(page.more,true);
 assert.equal(page.items[0].taxStatus,1);
 for(let i=1;i<100;i++){
  assert.equal(page.items[i].identity,'fixture-identity-'+i);
  assert.equal(page.items[i].taxStatus,i%10);
  assert.equal(page.items[i].signedDay,'2026-11-06');
 }
 const next=await worker.fetch(new Request('https://fixture/v1/manifest?mst='+mst+'&after='+page.next,{headers:{Authorization:'Bearer fixture'}}),h.env);
 assert.equal(next.status,200);const tail=await next.json();
 assert.equal(tail.items.length,1);assert.equal(tail.items[0].identity,'fixture-identity-100');assert.equal(tail.items[0].taxStatus,0);assert.equal(tail.more,false);
});

test('purge batches 193 distinct object keys without exceeding D1 bind limit',async t=>{
 const {purgeVaultMst,R2_DELETE_BATCH}=await import('./purge.mjs');
 const h=harness(t);const total=193;
 const addObject=h.db.prepare("INSERT INTO objects(vault_id,mst,sha256,object_key,compressed_bytes,raw_bytes,state,reservation_id) VALUES(?,?,?,?,1,1,'ready',?)");
 const addRevision=h.db.prepare('INSERT INTO revisions(vault_id,mst,identity,revision,sha256,created_at) VALUES(?,?,?,?,?,?)');
 const addMeta=h.db.prepare('INSERT INTO revision_meta(vault_id,mst,identity,tax_status,signed_day,updated_at) VALUES(?,?,?,?,?,?)');
 for(let i=0;i<total;i++){
  const hash=i.toString(16).padStart(64,'0'),key=vaultId+'/'+mst+'/'+hash+'.xml.gz',identity='fixture-'+i;
  addObject.run(vaultId,mst,hash,key,'reservation-'+i);
  addRevision.run(vaultId,mst,identity,1,hash,i);
  addMeta.run(vaultId,mst,identity,1,'2026-11-05',i);
  h.map.set(key,new Uint8Array([1]));
 }
 const deleted=[];const original=h.env.XML_BUCKET.delete;
 h.env.XML_BUCKET.delete=async keys=>{deleted.push(keys.length);return original(keys)};
 assert.equal(R2_DELETE_BATCH,96);
 assert.equal(await purgeVaultMst(h.env,vaultId,mst),true);
 assert.deepEqual(deleted,[96,96,1]);assert.equal(h.map.size,0);
 for(const table of ['objects','revisions','revision_meta','uploads','vaults'])
  assert.equal(h.db.prepare('SELECT COUNT(*) AS n FROM '+table).get().n,0,table);
 assert.equal(h.usage(),0);
});

test('grant revoked during metadata read suppresses the manifest',async t=>{
 const h=harness(t);
 h.env.CLOUD_XML_META_ENABLED='staging-approved';
 assert.equal((await h.send('PUT','xml',xml,0)).status,201);
 const prepare=h.env.INDEX.prepare;
 h.env.INDEX.prepare=query=>{
  const statement=prepare(query);
  if(!query.includes('FROM revision_meta'))return statement;
  return {bind(...args){
   const bound=statement.bind(...args);
   return {...bound,async all(){
    const rows=await bound.all();
    h.state.denyOnCall=h.state.grantCalls+1;
    return rows;
   }};
  }};
 };
 const response=await h.send('GET','manifest');
 assert.equal(response.status,403);
 assert.deepEqual(await response.json(),{error:'cloud_access_denied'});
});

test('purge retries after R2 delete and failed D1 batch without double-refund',async t=>{
 const {purgeVaultMst}=await import('./purge.mjs');
 const h=harness(t);assert.equal((await h.send('PUT','xml',xml,0)).status,201);
 const held=h.usage();assert.ok(held>0);
 const batch=h.env.INDEX.batch;let calls=0;
 // call 1 = fence, call 2 = first delete batch (after the R2 delete).
 h.env.INDEX.batch=async statements=>{
  if(++calls===2)throw Error('fixture D1 unavailable after R2 delete');
  return batch(statements);
 };
 await assert.rejects(()=>purgeVaultMst(h.env,vaultId,mst),/fixture D1 unavailable/);
 assert.equal(h.map.size,0);assert.equal(h.revisions(),1);assert.equal(h.usage(),held);
 assert.equal(await purgeVaultMst(h.env,vaultId,mst),true);
 assert.equal(h.revisions(),0);assert.equal(h.usage(),0);
 assert.equal(await purgeVaultMst(h.env,vaultId,mst),true);assert.equal(h.usage(),0);
});
test('metadata write accepts at most 40 items per request (D1 query budget)',async t=>{
 const h=harness(t);h.env.CLOUD_XML_META_ENABLED='staging-approved';
 const created=await (await h.send('PUT','xml',xml,0)).json();
 const meta=n=>worker.fetch(new Request('https://fixture/v1/meta?mst='+mst,{method:'POST',headers:{Authorization:'Bearer fixture','Content-Type':'application/json'},
  body:JSON.stringify({items:Array.from({length:n},()=>({identity:created.identity,taxStatus:1}))})}),h.env);
 assert.equal((await meta(40)).status,200);
 assert.equal((await meta(41)).status,400);
});

test('account quota: all MSTs of one account share the account cap',async t=>{
 const h=harness(t),user='00000000-0000-0000-0000-000000000001';
 h.db.exec("INSERT INTO cloud_grants(subject,mst,vault_id,active,can_read,can_write,expires_at) VALUES('"+user+"','"+mst+"','vault-a',1,1,1,9999999999999)");
 // Another MST vault of the same account already holds almost the whole package.
 h.db.exec("INSERT INTO vaults(vault_id,mst,cap_bytes,allocated_bytes,enabled) SELECT 'vault-b','0399999999',cap_bytes,0,1 FROM vaults WHERE vault_id='vault-a'");
 h.db.exec("INSERT INTO cloud_grants(subject,mst,vault_id,active,can_read,can_write,expires_at) VALUES('"+user+"','0399999999','vault-b',1,1,1,9999999999999)");
 h.db.exec("UPDATE cloud_account_limits SET account_cap_bytes=5000");
 h.db.exec("UPDATE vaults SET allocated_bytes=4990 WHERE vault_id='vault-b'");
 const res=await h.send('PUT','xml',xml,0);
 assert.equal(res.status,409);assert.equal((await res.json()).error,'cloud_quota');
 h.db.exec("UPDATE cloud_account_limits SET account_cap_bytes=1000000000");
 assert.equal((await h.send('PUT','xml',xml,0)).status,201);
});
