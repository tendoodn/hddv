import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from './worker.mjs';
import validator from './validator.mjs';
const mst='0123456789',subject='fixture-user',vaultId='vault-a',invoice={kind:'purchase',form:'hddt',khmshdon:'1',khhdon:'C26TAA',shdon:'001',nbmst:'0987654321',nmmst:mst};
const xml='<HDon><DLHDon><TTChung><SHDon>001</SHDon></TTChung></DLHDon></HDon>';
const sql=p=>readFileSync(new URL(p,import.meta.url),'utf8');
function harness(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(sql('./001-schema.sql'));db.exec(sql('./002-grants.sql'));db.exec(sql('./003-operation-budget.sql'));
 db.exec('UPDATE cloud_operation_limits SET max_reads=100,max_writes=100,max_r2_reads=200,max_r2_writes=100');
 db.exec("UPDATE cloud_budget SET cap_bytes=100000; INSERT INTO vaults(vault_id,mst,enabled,cap_bytes) VALUES('vault-a','0123456789',1,100000)");
 const state={writeFailures:0,grantCalls:0,denyOnCall:Infinity,puts:0,validatorCalls:0};
 const map=new Map();
 const INDEX={prepare(query){return {bind(...args){return {first:async()=>db.prepare(query).get(...args),all:async()=>({results:db.prepare(query).all(...args)}),run:async()=>db.prepare(query).run(...args)}}}}};
 const XML_BUCKET={
  async head(k){return map.has(k)?{size:map.get(k).length}:null},
  async put(k,bytes,options){assert.equal(options.onlyIf.get('If-None-Match'),'*');state.puts++;if(map.has(k))return null;if(state.writeFailures>0){state.writeFailures--;throw Error('fixture failure')}map.set(k,new Uint8Array(bytes));return {size:bytes.length}},
  async get(k){const b=map.get(k);return b?{size:b.length,body:new Blob([b]).stream()}:null}
 };
 const env={CLOUD_ENABLED:'staging-approved',INDEX,XML_BUCKET,CLOUD_GRANTS:{async fetch(){state.grantCalls++;if(state.grantCalls>=state.denyOnCall)return new Response(null,{status:403});return Response.json({subject,mst,vaultId,active:true,expiresAt:Date.now()+60000,operations:['read','write']})}},XML_VALIDATOR:{async fetch(){state.validatorCalls++;return Response.json(invoice)}}};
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
