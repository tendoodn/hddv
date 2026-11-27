// Conservative admission counter: bounds admitted requests and worst-case R2 operations.
// Does not measure all Cloudflare charges, auth traffic, rejected requests or D1 scans.
const SQL="INSERT INTO cloud_operation_usage(utc_day,reads,writes,r2_reads,r2_writes) SELECT ?,?,?,?,? FROM cloud_operation_limits WHERE id=1 AND ?>=0 AND max_reads>=? AND max_writes>=? AND max_r2_reads>=? AND max_r2_writes>=? ON CONFLICT(utc_day) DO UPDATE SET reads=reads+excluded.reads,writes=writes+excluded.writes,r2_reads=r2_reads+excluded.r2_reads,r2_writes=r2_writes+excluded.r2_writes WHERE reads+excluded.reads<=(SELECT max_reads FROM cloud_operation_limits WHERE id=1) AND writes+excluded.writes<=(SELECT max_writes FROM cloud_operation_limits WHERE id=1) AND r2_reads+excluded.r2_reads<=(SELECT max_r2_reads FROM cloud_operation_limits WHERE id=1) AND r2_writes+excluded.r2_writes<=(SELECT max_r2_writes FROM cloud_operation_limits WHERE id=1) RETURNING utc_day";
export async function admitOperation(env,path,operation,now=Date.now()){
 if(!Number.isFinite(now)||!env.INDEX)throw Error('budget_unavailable');
 let cost;
 if(operation==='write'&&path==='/v1/xml')cost=[0,1,2,1];
 else if(operation==='write'&&path==='/v1/meta')cost=[0,1,0,0];
 else if(operation==='read'&&['/v1/usage','/v1/manifest','/v1/catalog','/v1/xml'].includes(path))cost=[1,0,path==='/v1/xml'?1:0,0];
 else throw Error('budget_invalid_operation');
 const day=new Date(now).toISOString().slice(0,10);
 const row=await env.INDEX.prepare(SQL).bind(day,...cost,now,...cost).first();
 return row?.utc_day===day;
}
