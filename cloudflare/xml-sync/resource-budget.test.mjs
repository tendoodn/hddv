import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {admitEligibility,admitResource} from './resource-budget.mjs';
function fixture(t){const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec(readFileSync(new URL('./006-resource-budget.sql',import.meta.url),'utf8'));return {db,env:{INDEX:{prepare(sql){return {bind(...a){return {first:async()=>db.prepare(sql).get(...a)}}}}}}}}
const month=Date.UTC(2026,10,25);
test('eligibility has its own atomic ceiling and UTC day rollover',async t=>{
 const {db,env}=fixture(t);
 db.exec(readFileSync(new URL('./011-eligibility-budget.sql',import.meta.url),'utf8'));
 assert.equal(await admitEligibility(env.INDEX,month),false);
 db.exec('UPDATE cloud_eligibility_budget SET max_checks=2');
 const results=await Promise.all(Array.from({length:6},()=>admitEligibility(env.INDEX,month)));
 assert.equal(results.filter(Boolean).length,2);
 assert.equal(await admitResource(env,'xml',month),false);
 assert.equal(await admitEligibility(env.INDEX,month+86_400_000),true);
 assert.equal(await admitEligibility(env.INDEX,month),false);
 assert.equal(db.prepare('SELECT count(*) AS n FROM cloud_resource_usage').get().n,0);
});
test('monthly budgets closed by default, even invalid request',async t=>{const {env}=fixture(t);for(const kind of ['read','xml','write','invalid','maintenance'])assert.equal(await admitResource(env,kind,month),false)});
test('atomic cap across concurrent requests and maintenance',async t=>{const {db,env}=fixture(t);db.exec('UPDATE cloud_resource_limits SET max_requests=10,max_auth_calls=40,max_r2_reads=3,max_r2_writes=2,max_work_bytes=100000000,max_d1_calls=1000');const r=await Promise.all(Array.from({length:12},()=>admitResource(env,'write',month)));assert.equal(r.filter(Boolean).length,1);assert.equal(await admitResource(env,'maintenance',month),false);assert.equal(await admitResource(env,'xml',month),true);assert.equal(db.prepare('SELECT r2_reads FROM cloud_resource_usage').get().r2_reads,3)});
test('monthly rollover and independent work byte cap',async t=>{const {db,env}=fixture(t);db.exec('UPDATE cloud_resource_limits SET max_requests=2,max_auth_calls=10,max_r2_reads=10,max_r2_writes=10,max_work_bytes=1,max_d1_calls=100');assert.equal(await admitResource(env,'write',month),false);assert.equal(await admitResource(env,'invalid',month),true);assert.equal(await admitResource(env,'read',month),true);assert.equal(await admitResource(env,'invalid',month),false);assert.equal(await admitResource(env,'invalid',Date.UTC(2026,11,1)),true)});
