// AutoTax Team Mode: mock-only regression, no session, passwords, MST or network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../docs/customer.js',import.meta.url),'utf8');
const match=source.match(/function entitlementSnapshot\(license\)\{[\s\S]*?\n\}/);
assert.ok(match,'User portal entitlementSnapshot() missing');
const snapshot=new Function(match[0]+'\nreturn entitlementSnapshot;')();
const base={
 mode:'mst',allowed:true,packages:{invoice:{remaining:10},mst:{active_quantity:1}},
 team_mst_allowed_msts:['0000000001'],
 team_mst_shared_profiles:[{mst:'0000000001',team_id:'fake-id',can_use_mst_package:true,
  can_use_invoice_package:false,personally_authorized:false}],
 team_mst_count:1,team_mst_package_capacity:1,team_invoice_remaining:0,
 updated_at:'2026-11-11T10:00:00Z'
};
test('Team Mode rights-only change without quota change refreshes /user',()=>{
 const revoked={...base,team_mst_shared_profiles:base.team_mst_shared_profiles.map(x=>({
  ...x,can_use_mst_package:false
 }))};
 assert.notEqual(snapshot(base),snapshot(revoked),
  'Revoking MST share without changing total quota must update UI');
 const replacement={...base,team_mst_allowed_msts:['0000000002'],
  team_mst_shared_profiles:[{...base.team_mst_shared_profiles[0],mst:'0000000002'}]};
 assert.notEqual(snapshot(base),snapshot(replacement),'Replacing shared MST must update UI');
 const removed={...base,team_mst_shared_profiles:[],team_mst_allowed_msts:[]};
 assert.notEqual(snapshot(base),snapshot(removed),'Kicking member removes shared MST display');
});
test('Unchanged permissions and volatile timestamps never trigger needless refresh',()=>{
 const onlyTime={...base,updated_at:'2026-11-11T10:01:00Z'};
 assert.equal(snapshot(base),snapshot(onlyTime));
 assert.equal(snapshot(base),snapshot({...base}));
 assert.notEqual(snapshot(base),snapshot({...base,mode:'invoice'}));
});
test('User refresh still uses live entitlement RPC and does not cache license grants',()=>{
 assert.match(source,/client\.rpc\("autotax_my_entitlements_v118"\)/);
 assert.match(source,/if\(entitlementSnapshot\(data\)!==lastQuotaSnapshot\)await refresh\(\)/);
 assert.match(source,/team_mst_allowed_msts/);
 assert.match(source,/team_mst_shared_profiles/);
});
