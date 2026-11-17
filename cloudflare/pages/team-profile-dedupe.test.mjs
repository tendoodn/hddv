// Offline verification: reuse the exact Team Mode snapshot already computed
// inside autotax_my_entitlements_v118. No Supabase requests or real credentials.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const web=readFileSync(new URL('../../docs/web/web.js',import.meta.url),'utf8');
const user=readFileSync(new URL('../../docs/customer.js',import.meta.url),'utf8');
const webHtml=readFileSync(new URL('../../docs/index.html',import.meta.url),'utf8');
const liteHtml=readFileSync(new URL('../../docs/lite/index.html',import.meta.url),'utf8');
const userHtml=readFileSync(new URL('../../docs/user/index.html',import.meta.url),'utf8');

function webResolver(){
 const match=web.match(/async function teamProfilesFromEntitlementsOrFetch\(ent,fetchFallback\)\{[\s\S]*?\n\}/);
 assert.ok(match,'Web resolver helper must exist');
 return new Function(match[0]+'\nreturn teamProfilesFromEntitlementsOrFetch;')();
}

test('Web reuses identical authorized profile rows with no extra shared MST RPC',async()=>{
 const resolve=webResolver();
 let fetches=0;
 const sample=[{mst:'075182007153',team_id:'test-team',can_use_invoice_package:true,can_use_mst_package:false}];
 const fallback=async()=>{fetches++;return {data:['fallback']}};
 const normal=await resolve({data:{team_mst_shared_profiles:sample},error:null},fallback);
 assert.strictEqual(normal.data,sample,'Must retain exact authoritative rows');
 assert.equal(fetches,0);
 const empty=await resolve({data:{team_mst_shared_profiles:[]},error:null},fallback);
 assert.deepEqual(empty.data,[],'A valid empty list must not trigger fallback');
 assert.equal(fetches,0);
 const missing=await resolve({data:{},error:null},fallback);
 assert.deepEqual(missing,{data:['fallback']});
 assert.equal(fetches,1,'Missing field retries the separate RPC once');
 await resolve({data:{team_mst_shared_profiles:sample},error:{message:'expired'}},fallback);
 assert.equal(fetches,2,'Failed entitlement is not trusted even if it contains a list');
 await resolve({data:{team_mst_shared_profiles:{}},error:null},fallback);
 assert.equal(fetches,3,'Malformed field falls back to protected RPC');
});

function userAssignmentRpcBatch(){
 const start=user.indexOf(' const [rows,deletePermission,borrowed,paidTendooMsts]=await Promise.all([');
 assert(start>0,'MST assignment loader missing');
 const end=user.indexOf(' ]);',start);
 assert(end>start,'MST assignment batch not found');
 const snippet=user.slice(start,end+4);
 assert.match(snippet,/Array\.isArray\(freshSharedFromEntitlements\)/);
 return new Function('rpc','Promise','freshSharedFromEntitlements',
  'return (async()=>{\n'+snippet+'\nreturn {rows,deletePermission,borrowed,paidTendooMsts};\n})();');
}

test('User portal reuses fresh entitlement rows only within the same refresh',async()=>{
 const fn=userAssignmentRpcBatch();
 const calls=[];
 const rpc=async name=>{calls.push(name);return name==='autotax_my_paid_tendoo_msts_v12304'?[]:name==='autotax_team_shared_mst_profiles_v119'?
 [{mst:'live-team'}]:name==='addon_list_my_mst_assignments'?
 [{mst:'self'}]:true};
 const sample=[{mst:'authorized-team'}];
 const reused=await fn(rpc,Promise,sample);
 assert.strictEqual(reused.borrowed,sample);
 assert.deepEqual(calls,['addon_list_my_mst_assignments','addon_my_mst_deletion_allowed_v115','autotax_my_paid_tendoo_msts_v12304']);
 calls.length=0;
 const zero=await fn(rpc,Promise,[]);
 assert.deepEqual(zero.borrowed,[],'Empty entitlement snapshot is authoritative');
 assert.equal(calls.length,3);
 calls.length=0;
 const fresh=await fn(rpc,Promise,null);
 assert.deepEqual(fresh.borrowed,[{mst:'live-team'}]);
 assert.equal(calls.length,4,'Explicit user MST edits always get a fresh team RPC');
 assert.match(user,/loadMstAssignments\(session\.user\.id,Array\.isArray\(license\.team_mst_shared_profiles\)/);
 assert.match(user,/await loadMstAssignments\(\)/,'Member authorization action must re-fetch rights');
});

test('Same entitlement RPC source feeds Web, Lite and User with bumped cache keys',()=>{
 assert.match(web,/client\.rpc\('autotax_my_entitlements_v118'\)/);
 assert.match(web,/teamProfilesFromEntitlementsOrFetch\(ent,/);
 assert.doesNotMatch(web,/let \[ent,profiles,sharedRows,invalidated\]/);
 assert.match(webHtml,/web\/web\.js\?v=20261111teamdedupe1/);
 assert.match(liteHtml,/web\/web\.js\?v=20261111teamdedupe1/);
 const release=JSON.parse(readFileSync(new URL('../../docs/version.json',import.meta.url),'utf8')).version;
 assert.ok(userHtml.includes('customer.js?v='+release),'Team Mode must run the current User release');
 assert.match(user,/loadMstAssignments\(session\.user\.id,Array\.isArray\(license\.team_mst_shared_profiles\)/);
});
