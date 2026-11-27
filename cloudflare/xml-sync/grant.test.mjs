import test from 'node:test';
import assert from 'node:assert/strict';
import {authorize} from './grant.mjs';
const mst='0123456789',subject='12345678-1234-1234-1234-123456789abc';
const make=()=>({vault_id:'vault-a',expires_at:Date.now()+60000,can_read:1,can_write:1});
const request=(op='read',body={mst,operation:op})=>new Request('https://internal/authorize',{method:'POST',headers:{Authorization:'Bearer fixture'},body:JSON.stringify(body)});
function env(rows=[make(),make()]){let i=0;return {CLOUD_GRANTS_ENABLED:'staging-approved',SUPABASE_PUBLISHABLE_KEY:'fixture',INDEX:{prepare(sql){assert.match(sql,/g.subject=\?/);return {bind(s,m){assert.equal(s,subject);assert.equal(m,mst);return {first:async()=>rows[i++]??null}}}}}}}
function fetcher(allowed=true,user={id:subject,email_confirmed_at:'2026-11-25T00:00:00Z'}){return async(url,options)=>{
 if(url.endsWith('/auth/v1/user'))return Response.json(user);
 assert.ok(url.endsWith('/rest/v1/rpc/autotax_cloud_personal_allowed_v1'));
 assert.deepEqual(JSON.parse(options.body),{p_mst:mst});
 assert.equal(options.headers.Authorization,'Bearer fixture');
 return Response.json(allowed);
}}
test('owner must have independent active cloud grant and live MST rights',async()=>{const r=await authorize(request(),env(),fetcher());assert.equal(r.status,200);assert.equal((await r.json()).subject,subject)});
test('long profile sessions still pass through live Auth and MST checks',async()=>{
 const header=value=>new Request(request(),{headers:{Authorization:value}});
 const session='Bearer fixture.'+'a'.repeat(9000)+'.signature';
 let calls=0;
 const upstream=async(url,options)=>{
  assert.equal(options.headers.Authorization,session);
  calls++;
  return Response.json(url.endsWith('/auth/v1/user')?
   {id:subject,email_confirmed_at:'2026-11-25T00:00:00Z'}:true);
 };
 assert.equal((await authorize(header(session),env(),upstream)).status,200);
 assert.equal((await authorize(header('Bearer '+'a'.repeat(16385)),env(),upstream)).status,403);
 assert.equal(calls,2);
});
test('missing Cloud grant denied even when MST valid',async()=>assert.equal((await authorize(request(),env([]),fetcher())).status,403));
test('read-only grant cannot upload',async()=>assert.equal((await authorize(request('write'),env([{...make(),can_write:0}]),fetcher())).status,403));
test('personal check requires an explicit boolean approval',async()=>{for(const allowed of [false,null,'true',{allowed:true}])assert.equal((await authorize(request(),env(),fetcher(allowed))).status,403)});
test('revocation during live rights check denied',async()=>assert.equal((await authorize(request(),env([make()]),fetcher())).status,403));
test('missing personal rights RPC fails closed',async()=>assert.equal((await authorize(request(),env(),async(url,options)=>url.endsWith('/auth/v1/user')?fetcher()(url,options):new Response(null,{status:404}))).status,503));
test('unverified email denied',async()=>assert.equal((await authorize(request(),env(),fetcher(undefined,{id:subject}))).status,403));
test('disabled gate and upstream error fail closed',async()=>{assert.equal((await authorize(request(),{},fetcher())).status,503);assert.equal((await authorize(request(),env(),async()=>{throw Error('timeout')})).status,503)});

test('grant bindings cannot send credentials to Auth on a cross-environment route or an incomplete production config',async()=>{
 const requestOn=path=>new Request('https://internal'+path,request());
 const production={...env(),CLOUD_ENVIRONMENT:'production',CLOUD_GRANTS_ENABLED:'production-approved',CLOUD_PERSONAL_PROVISIONING:'production-approved',CLOUD_PAID_XML_ORDERS:'production-approved'};
 let calls=0;
 const upstream=async()=>{calls++;return Response.json(null)};
 assert.equal((await authorize(requestOn('/production/authorize'),env(),upstream)).status,404);
 assert.equal((await authorize(request(),production,upstream)).status,404);
 assert.equal((await authorize(requestOn('/production/authorize'),{...production,CLOUD_PAID_XML_ORDERS:'disabled'},upstream)).status,503);
 assert.equal((await authorize(requestOn('/production/authorize'),{...production,CLOUD_GRANTS_ENABLED:'staging-approved'},upstream)).status,503);
 assert.equal(calls,0);
});

test('Auth and rights redirects are refused without forwarding credentials',async()=>{
 const destination='https://redirect.invalid/';
 const paths=['/auth/v1/user','/rest/v1/rpc/autotax_cloud_personal_allowed_v1'];
 for(const redirectPath of paths){
  const calls=[];
  const res=await authorize(request(),env(),async(url,options)=>{
   const path=new URL(url).pathname;
   calls.push({path,redirect:options.redirect});
   if(path===redirectPath)return Response.redirect(destination,307);
   return fetcher()(url,options);
  });
  assert.equal(res.status,503);
  assert.deepEqual(calls,paths.slice(0,paths.indexOf(redirectPath)+1).map(path=>({path,redirect:'manual'})));
 }
});

test('the isolated staging eligibility check requires opt-in and does not provision',async()=>{
 const base={CLOUD_GRANTS_ENABLED:'staging-approved',SUPABASE_PUBLISHABLE_KEY:'fixture',
  INDEX:{prepare(sql){
   assert.match(sql,/EXISTS.*cloud_grants/);
   return {bind(...scope){assert.deepEqual(scope,[subject,mst,subject,mst]);return {first:async()=>({enrolled:0})};}};
  }}};
 const paths=[];
 const upstream=async url=>{
  const target=new URL(url);
  assert.equal(target.origin,'https://vzunqerkttcctnxzmfot.supabase.co');
  paths.push(target.pathname);
  return Response.json(target.pathname==='/auth/v1/user'?
   {id:subject,email_confirmed_at:'2026-11-25T00:00:00Z'}:{mst,state:'never_enrolled'});
 };
 assert.equal((await authorize(request('eligibility'),base,upstream)).status,403);
 assert.deepEqual(paths,[]);
 const enabled=await authorize(request('eligibility'),{...base,CLOUD_XML_ELIGIBILITY_STAGING:'staging-approved'},upstream);
 assert.deepEqual(await enabled.json(),{error:'cloud_never_enrolled'});
 assert.deepEqual(paths,['/auth/v1/user','/rest/v1/rpc/autotax_cloud_paid_snapshot_v1']);
});
