import test from 'node:test';
import assert from 'node:assert/strict';
import {referenceSortedIndices} from '../../../docs/web/rust-invoice-core.mjs';

const noDate=Number.MAX_SAFE_INTEGER;
function legacy(kinds,times,target,asc) {
  return Array.from(kinds, (kind,index)=>({kind,index,time:times[index]}))
    .filter(row=>!target||row.kind===target)
    .sort((a,b)=>(+(a.time===noDate)-+(b.time===noDate)) ||
      (asc?(a.time-b.time||a.index-b.index):(b.time-a.time||a.index-b.index)))
    .map(row=>row.index);
}

test('JS reference preserves Web ordering, stable equal dates, empty kinds and no dates',()=>{
  const kinds=Uint8Array.from([1,2,2,3,1,2,1,3]);
  const times=Float64Array.from([noDate,5,5,2,10,-5,10,noDate]);
  for(const kind of [0,1,2,3])for(const asc of [false,true])
    assert.deepEqual(referenceSortedIndices(kinds,times,kind,asc),legacy(kinds,times,kind,asc));
});

test('JS reference matches legacy on 10,000 synthetic invoices',()=>{
  const n=10000,kinds=new Uint8Array(n),times=new Float64Array(n);
  for(let i=0;i<n;i++){
    kinds[i]=i%11===0?3:i%2===0?1:2;
    times[i]=i%17===0?noDate:Math.floor(i/4)*86400000;
  }
  for(const kind of [0,1,2])for(const asc of [false,true])
    assert.deepEqual(referenceSortedIndices(kinds,times,kind,asc),legacy(kinds,times,kind,asc));
});

test('mismatched inputs fail rather than returning incorrect invoices',()=>{
  assert.throws(()=>referenceSortedIndices(new Uint8Array(2),new Float64Array(1)),/length mismatch/);
});
