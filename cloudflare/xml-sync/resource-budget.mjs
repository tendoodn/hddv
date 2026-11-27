// Reserve conservative upper bounds before auth/body/R2. Not provider billing telemetry.
const fields=['requests','auth_calls','r2_reads','r2_writes','work_bytes','d1_calls'];
const tests=fields.map(f=>`max_${f}>=?`).join(' AND ');
const updates=fields.map(f=>`${f}=${f}+excluded.${f}`).join(',');
const guards=fields.map(f=>`${f}+excluded.${f}<=(SELECT max_${f} FROM cloud_resource_limits WHERE id=1)`).join(' AND ');
const SQL=`INSERT INTO cloud_resource_usage(utc_month,${fields.join(',')}) SELECT ?,?,?,?,?,?,? FROM cloud_resource_limits WHERE id=1 AND ${tests} ON CONFLICT(utc_month) DO UPDATE SET ${updates} WHERE ${guards} RETURNING utc_month`;
const MiB=1024*1024;
// Each grant can call Auth + rights RPC (at most two); up to two grants per operation.
// D1 counts are conservative statement allowances, not rows scanned/written.
const costs={write:[1,4,2,1,21*MiB,64],xml:[1,4,1,0,11*MiB,40],read:[1,4,0,0,0,40],meta:[1,4,0,0,256*1024,8],invalid:[1,0,0,0,0,4],maintenance:[1,0,2,1,0,24]};
export async function admitResource(env,kind,now=Date.now()){
 const cost=costs[kind];if(!cost||!Number.isFinite(now)||!env.INDEX)throw Error('resource_budget_unavailable');
 const month=new Date(now).toISOString().slice(0,7);
 const row=await env.INDEX.prepare(SQL).bind(month,...cost,...cost).first();
 return row?.utc_month===month;
}

export async function admitEligibility(index,now=Date.now()){
 const day=new Date(now).toISOString().slice(0,10);
 const row=await index.prepare(`UPDATE cloud_eligibility_budget
  SET checks=CASE WHEN utc_day=? THEN checks+1 ELSE 1 END,utc_day=?
  WHERE id=1 AND max_checks>0 AND (utc_day<? OR (utc_day=? AND checks<max_checks))
  RETURNING id`).bind(day,day,day,day).first();
 return row?.id===1;
}
