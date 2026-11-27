// Pure lifecycle policy: server-side authoritative snapshots only.
// No R2 deletes, database mutations or entitlements are performed by this module.
export const GRACE_MS=7*24*60*60*1000;
export const CLOUD_PRICE=Object.freeze({baseBytes:1_000_000_000,monthlyVnd:10000,yearlyVnd:79000,extraBytes:1_000_000_000,extraMonthlyVnd:5000,extraYearlyVnd:39000});
export function nextLifecycle(previous,snapshot,now){
 if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(snapshot?.version)||snapshot.version<1||
    snapshot.verified!==true||snapshot.scope!=='owner'||typeof snapshot.exists!=='boolean'||
    typeof snapshot.mstAllowed!=='boolean'||typeof snapshot.cloudPaid!=='boolean')throw Error('unverified_owner_snapshot');
 if(previous&&(!Number.isSafeInteger(previous.version)||snapshot.version<=previous.version))return previous;
 const state=(phase,deleteAt=null)=>({version:snapshot.version,phase,deleteAt});
 // A purge already claimed cannot be cancelled. New activation needs a new
 // generation after confirmed R2 deletion and D1 reconciliation.
 if(previous?.phase==='purging'||previous?.phase==='purged'||previous?.phase==='delete_pending')
  return {...previous,version:snapshot.version};
 if(previous?.phase==='grace'&&now>=previous.deleteAt)return state('delete_pending',previous.deleteAt);
 // Owner rule 27/11/2026: revoking the MST grant OR deleting the profile keeps
 // the data 7 days from that moment; re-granting within 7 days keeps it.
 if(snapshot.exists&&snapshot.mstAllowed&&snapshot.cloudPaid)return state('active');
 if(previous?.phase==='grace')return state('grace',previous.deleteAt);
 if(previous?.phase==='active')return state('grace',now+GRACE_MS);
 return state('inactive');
}
// Timer evaluation is independent of the source event version.
export function dueLifecycle(state,now){
 if(!Number.isSafeInteger(now)||now<0)throw Error('invalid_time');
 return state?.phase==='grace'&&now>=state.deleteAt?{...state,phase:'delete_pending'}:state;
}
export function canAccessCloud(state){return state?.phase==='active';}
export function cloudStatus(state,readyCount,now){
 if(!state||!Number.isSafeInteger(readyCount)||readyCount<0)return {code:'unknown',label:'Đang kiểm tra Cloud'};
 if(state.phase==='grace')return {code:'grace',label:'Tự xoá Cloud sau 7 ngày',deleteAt:state.deleteAt,remainingMs:Math.max(0,state.deleteAt-now)};
 if(state.phase==='active'&&readyCount>0)return {code:'synced',label:'Đã đồng bộ Cloud'};
 if(state.phase==='delete_pending'||state.phase==='purging')return {code:'deleting',label:'Đang xoá Cloud'};
 return {code:'unsynced',label:'Chưa đồng bộ Cloud'};
}
