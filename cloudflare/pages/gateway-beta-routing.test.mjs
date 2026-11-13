// Cloudflare Gateway canary tests are self-contained and make no real HTTP requests.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../../docs/web/web.js',import.meta.url),'utf8');
const beginning=source.indexOf('async function cfBetaAllowed(');
const ending=source.indexOf('\nconst messageOf=',beginning);
assert(beginning>=0 && ending>beginning,'Find beta routing function');
const gatewayFunctions=source.slice(beginning,ending);
function makeCaller(allowed,options={}){
 const calls=[];
 const clock=options.clock||{now:1000};
 const client={auth:{getSession:async()=>({data:{session:{access_token:'test-token',user:{id:'test-uuid'}}}})}};
 const fetch=async(url,init)=>{
  const op=JSON.parse(init.body).op;
  const worker=String(url).includes('workers.dev');
  calls.push({op,worker});
  if(op==='beta_status'&&options.statusFailure?.())throw Error('Transient network error');
  if(op==='beta_status')return {ok:true,status:200,json:async()=>({allowed:options.allowlisted!==false})};
  const status=worker?(options.workerStatus||200):200;
  return {status,ok:status<400,json:async()=>({})};
 };
 const ctx={client,fetch,CF_BETA_REQUESTED:allowed,
  CF_BETA_ENDPOINT:'https://test.workers.dev/',PUBLIC_KEY:'test',
  gatewayUrl:()=> 'https://supa.test/functions/v1/gateway',
  cfBetaUser:'',cfBetaStatusPromise:null,cfBetaStatusAt:0,
  Date:{now:()=>clock.now}};
 runInNewContext(gatewayFunctions+'\nthis.invoke=authedRequest',ctx);
 return {invoke:ctx.invoke,calls};
}
test('Cloudflare beta cannot activate by a URL flag without server-side allowlist',async()=>{
 let x=makeCaller(false);await x.invoke('get');
 assert.deepEqual(x.calls,[{op:'get',worker:false}]);
 x=makeCaller(true,{allowlisted:false});await x.invoke('get');
 assert.deepEqual(x.calls,[{op:'beta_status',worker:true},{op:'get',worker:false}]);
});
test('Allowlisted beta routes GDT GET to Worker, never moves quota claims',async()=>{
 const x=makeCaller(true);await x.invoke('get');
 assert.deepEqual(x.calls,[{op:'beta_status',worker:true},{op:'beta_get',worker:true}]);
 assert.doesNotMatch(gatewayFunctions,/claim_invoice|invoice_quota|addon_record_invoice/);
});
test('Only safe GETs fallback on 502; denied MST and tax login never retry',async()=>{
 let x=makeCaller(true,{workerStatus:502});await x.invoke('get');
 assert.deepEqual(x.calls,[{op:'beta_status',worker:true},{op:'beta_get',worker:true},{op:'get',worker:false}]);
 x=makeCaller(true,{workerStatus:403});assert.equal((await x.invoke('get')).status,403);
 assert.deepEqual(x.calls,[{op:'beta_status',worker:true},{op:'beta_get',worker:true}]);
 x=makeCaller(true,{workerStatus:503});assert.equal((await x.invoke('authenticate')).status,503);
 assert.deepEqual(x.calls,[{op:'beta_status',worker:true},{op:'beta_authenticate',worker:true}]);
});

test('Beta allowlist recovers after a transient first status request failure',async()=>{
 let failures=0;
 const x=makeCaller(true,{statusFailure:()=>failures++===0});
 await x.invoke('get');
 await x.invoke('get');
 assert.deepEqual(x.calls,[
  {op:'beta_status',worker:true},{op:'get',worker:false},
  {op:'beta_status',worker:true},{op:'beta_get',worker:true}
 ]);
});

test('Beta allowlist gets a fresh check after 30 seconds without reloading',async()=>{
 const clock={now:1000};
 const x=makeCaller(true,{clock});
 await x.invoke('get');
 await x.invoke('get');
 assert.equal(x.calls.filter(c=>c.op==='beta_status').length,1);
 clock.now+=30001;
 await x.invoke('get');
 assert.equal(x.calls.filter(c=>c.op==='beta_status').length,2);
});
