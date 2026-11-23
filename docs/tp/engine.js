// TP Office calculations. Uses Rust/WASM when separately compiled and deployed.
// JavaScript fallback is deliberately feature-complete and deterministic.
// Never handles authorization: Supabase RLS + database triggers enforce permissions.
let wasm=null;
let loaded=false;
export async function initialize(){
 if(loaded)return !!wasm;
 loaded=true;
 if(!window.TP_CONFIG?.wasmAvailable)return false;
 try{
   const response=await fetch('/tp/engine.wasm',{cache:'force-cache'});
   if(!response.ok)throw new Error('WASM unavailable');
   let result;
   if(WebAssembly.instantiateStreaming){
      try{result=await WebAssembly.instantiateStreaming(response.clone(),{})}
      catch{result=await WebAssembly.instantiate(await response.arrayBuffer(),{})}
   }else result=await WebAssembly.instantiate(await response.arrayBuffer(),{});
   wasm=result.instance.exports;
   if(wasm.tp_engine_version?.()!==1)throw new Error('Incompatible Rust engine');
   return true;
 }catch(error){wasm=null;console.warn('[TP] JS calculation fallback:',error.message);return false}
}
function pack(ymd){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(ymd||''))return 0;
 const [year,month,day]=ymd.split('-').map(Number);
 if(year<1900||year>2200||month<1||month>12||day<1||day>31)return 0;
 const dt=new Date(Date.UTC(year,month-1,day,12));
 if(dt.getUTCFullYear()!==year||dt.getUTCMonth()!==month-1||dt.getUTCDate()!==day)return 0;
 return year*10000+month*100+day;
}
function unpack(n){
 if(!n)return null;
 const y=Math.trunc(n/10000),m=Math.trunc(n/100)%100,d=n%100;
 return [y,String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
}
export function debt(amount,paid){
 const a=Number(amount),p=Number(paid);
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(p)||a<0||p<0)return 0;
 if(wasm?.tp_debt_vnd){
   const n=Number(wasm.tp_debt_vnd(BigInt(a),BigInt(p)));
   if(Number.isSafeInteger(n)&&n>=0)return n;
 }
 return Math.max(0,a-p);
}
export function expiry(start,years){
 const n=pack(start),duration=Number(years);
 if(!n||!Number.isInteger(duration)||duration<1||duration>3)return null;
 if(wasm?.tp_expiry_yyyymmdd)return unpack(wasm.tp_expiry_yyyymmdd(n,duration));
 const y=Math.trunc(n/10000)+duration,m=Math.trunc(n/100)%100,d=n%100;
 const last=new Date(Date.UTC(y,m,0,12)).getUTCDate();
 return unpack(y*10000+m*100+Math.min(d,last));
}
export function daysBetween(from,to){
 const a=pack(from),b=pack(to);if(!a||!b)return null;
 if(wasm?.tp_days_between){const n=wasm.tp_days_between(a,b);if(n!==-2147483648)return n}
 const da=new Date(from+'T12:00:00Z'),db=new Date(to+'T12:00:00Z');
 return Math.round((db-da)/86400000);
}
