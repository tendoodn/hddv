// R138 gói 0: quick-create MST grant rules (owner 27/11/2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const src=await readFile(new URL('../docs/web/mst-quick-excel-v1.js',import.meta.url),'utf8');
const window={};new Function('window','Zip',src)(window,{});
const {planQuickGrants,createGrantBudget}=window.AutoTaxMstQuickExcel;
const row=(line,grant=true,error='')=>({line,grant,error});
test('empty column D means no grant',()=>{
 assert.deepEqual(planQuickGrants([row(2,false)],5).map(x=>x.decision),['not_requested']);
});
test('5 MST left + 6 rows asking for a grant -> row 6 is not granted',()=>{
 const plan=planQuickGrants([2,3,4,5,6,7].map(l=>row(l)),5);
 assert.deepEqual(plan.map(x=>x.decision),['grant','grant','grant','grant','grant','over_quota']);
});
test('skipped/failed rows do not consume the quota',()=>{
 const budget=createGrantBudget(1);
 assert.equal(budget.take(row(2)),'grant');budget.refund(); // row 2 turned out duplicate
 assert.equal(budget.take(row(3)),'grant');
 assert.equal(budget.take(row(4)),'over_quota');
 assert.deepEqual(planQuickGrants([row(2,true,'bad'),row(3)],1).map(x=>x.decision),['error','grant']);
});
test('zero or negative remaining -> nothing granted; server limit exhausts budget',()=>{
 assert.deepEqual(planQuickGrants([row(2),row(3)],0).map(x=>x.decision),['over_quota','over_quota']);
 assert.deepEqual(planQuickGrants([row(2)],-3).map(x=>x.decision),['over_quota']);
 const b=createGrantBudget(3);b.exhaust();assert.equal(b.take(row(2)),'over_quota');
});
