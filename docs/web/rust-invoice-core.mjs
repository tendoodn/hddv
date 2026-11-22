/* Opt-in AutoTax Rust/WASM experiment. No network calls with invoice data.
 * Build with: node scripts/build-rust-invoice-core.mjs
 * Activate on Web only with ?autotax_rust=1. Absent WASM => unchanged JS path.
 */
const NO_DATE = Number.MAX_SAFE_INTEGER;
let engine = null;
let faultReported = false;

export function referenceSortedIndices(kinds, times, target = 0, ascending = false) {
  if (kinds.length !== times.length) throw Error('Invoice array length mismatch');
  return Array.from({length:kinds.length}, (_,index)=>({index,time:times[index],kind:kinds[index]}))
    .filter(entry=>target===0 || entry.kind===target)
    .sort((a,b)=>(+(a.time===NO_DATE)-+(b.time===NO_DATE)) ||
      (ascending ? a.time-b.time || a.index-b.index : b.time-a.time || a.index-b.index))
    .map(entry=>entry.index);
}

function wasmSortedIndices(wasm, kinds, times, target, ascending) {
  if (kinds.length !== times.length) throw Error('Invoice array length mismatch');
  const n = kinds.length;
  if (!n) return [];
  if (n > 4294967295 || n > Math.floor(2147483647/8)) throw Error('Dataset exceeds WASM memory bounds');
  const exports = wasm.exports;
  const allocated = [];
  const reserve = bytes => {
    const ptr = exports.alloc_bytes(bytes);
    if (!ptr || ptr % 8) throw Error('WASM allocation failed or unaligned');
    allocated.push([ptr,bytes]);
    return ptr;
  };
  try {
    const kp = reserve(n), tp = reserve(n*8), op = reserve(n*4);
    // Allocate everything before creating views: memory growth invalidates old views.
    const memory = exports.memory.buffer;
    new Uint8Array(memory,kp,n).set(kinds);
    new Float64Array(memory,tp,n).set(times);
    const count = exports.sort_invoice_indices(kp,tp,n,target,ascending?1:0,op);
    if (!Number.isInteger(count) || count<0 || count>n) throw Error('Invalid WASM result length');
    return Array.from(new Uint32Array(exports.memory.buffer,op,count));
  } finally {
    for (let i=allocated.length-1;i>=0;i--) {
      const [ptr,size] = allocated[i];
      exports.free_bytes(ptr,size);
    }
  }
}

function kindId(kind) {
  return kind==='purchase'?1:kind==='sold'?2:3;
}

function makeInput(rows, timeOf) {
  const kinds = new Uint8Array(rows.length);
  const times = new Float64Array(rows.length);
  for (let i=0;i<rows.length;i++) {
    kinds[i] = kindId(rows[i]?.kind);
    const t = Number(timeOf(rows[i]));
    times[i] = Number.isFinite(t)?t:NO_DATE;
  }
  return {kinds,times};
}

function testWasm(wasm) {
  const cases = [
    {kinds:[1,2,1,2,3,1],times:[10,NO_DATE,30,30,3,30]},
    {kinds:[1,2,1,2,3,1],times:[NO_DATE,NO_DATE,NO_DATE,NO_DATE,NO_DATE,NO_DATE]},
    {kinds:[1,1,2,3,2,1],times:[-100,0,-100,500,0,4]}
  ];
  for (const c of cases) {
    const k = Uint8Array.from(c.kinds), t = Float64Array.from(c.times);
    for (const target of [0,1,2,3]) for (const asc of [false,true]) {
      const want=referenceSortedIndices(k,t,target,asc);
      const got=wasmSortedIndices(wasm,k,t,target,asc);
      if (want.length!==got.length || want.some((x,i)=>x!==got[i])) {
        throw Error('Rust/JS parity failed for target='+target+' asc='+asc);
      }
    }
  }
}

export async function init(options={}) {
  if (engine) return true;
  const url=options.wasmUrl || '/rust-lab/pkg/autotax_invoice_core.wasm';
  try {
    if (typeof WebAssembly==='undefined') throw Error('WebAssembly not available');
    const response=await fetch(url,{credentials:'same-origin',cache:'no-store'});
    if (!response.ok) throw Error('WASM build missing (HTTP '+response.status+')');
    const bytes=await response.arrayBuffer();
    const instantiated=await WebAssembly.instantiate(bytes,{});
    const candidate=instantiated.instance || instantiated;
    for (const name of ['alloc_bytes','free_bytes','sort_invoice_indices','memory']) {
      if (!(name in candidate.exports)) throw Error('Missing Rust WASM export: '+name);
    }
    testWasm(candidate);
    engine=candidate;
    if (typeof window!=='undefined') window.AutoTaxRustCore=api;
    return true;
  } catch (error) {
    console.warn('[AutoTax Rust experiment] JS fallback:',error.message);
    return false;
  }
}

export function sortRows(rows, targetKind, ascending, timeOf) {
  if (!engine || !Array.isArray(rows) || rows.length<500) return null;
  const {kinds,times}=makeInput(rows,timeOf);
  const target=targetKind==='purchase'?1:targetKind==='sold'?2:0;
  try {
    const indices=wasmSortedIndices(engine,kinds,times,target,!!ascending);
    return indices.map(index=>rows[index]);
  } catch(error) {
    engine=null;
    if (!faultReported) {
      console.warn('[AutoTax Rust experiment] disabled due to runtime error:',error.message);
      faultReported=true;
    }
    return null;
  }
}

export function isReady() { return !!engine; }
const api=Object.freeze({sortRows,isReady});
