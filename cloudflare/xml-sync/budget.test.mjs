import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {admitOperation} from './budget.mjs';
function fixture(t){const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec(readFileSync(new URL('./003-operation-budget.sql',import.meta.url),'utf8'));const env={INDEX:{prepare(sql){return {bind(...args){return {first:async()=>db.prepare(sql).get(...args)}}}}}};return {db,env}}
const day=Date.UTC(2026,10,25);
test('operation budget defaults closed',async t=>{const {env}=fixture(t);assert.equal(await admitOperation(env,'/v1/xml','write',day),false);assert.equal(await admitOperation(env,'/v1/usage','read',day),false)});
test('maximum conservative R2 budget counts concurrent retries before actual I/O',async t=>{const {db,env}=fixture(t);db.exec('UPDATE cloud_operation_limits SET max_reads=10,max_writes=2,max_r2_reads=3,max_r2_writes=2');const results=await Promise.all(Array.from({length:10},()=>admitOperation(env,'/v1/xml','write',day)));assert.equal(results.filter(Boolean).length,1);assert.equal(await admitOperation(env,'/v1/xml','read',day),true);assert.equal(await admitOperation(env,'/v1/xml','read',day),false);assert.equal(await admitOperation(env,'/v1/manifest','read',day),true)});
test('UTC day separation and operator reductions fail closed',async t=>{const {db,env}=fixture(t);db.exec('UPDATE cloud_operation_limits SET max_reads=1');assert.equal(await admitOperation(env,'/v1/usage','read',day),true);assert.equal(await admitOperation(env,'/v1/usage','read',day),false);assert.equal(await admitOperation(env,'/v1/usage','read',day+86400000),true);db.exec('UPDATE cloud_operation_limits SET max_reads=0');assert.equal(await admitOperation(env,'/v1/usage','read',day+2*86400000),false)});
