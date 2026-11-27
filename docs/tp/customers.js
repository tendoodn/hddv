// Customer identity is the connected set of nonempty CCCD/MST values in one group.
export const customerIds=r=>[...new Set([r.cccd,r.mst].filter(Boolean).map(String))];
export const customerOrder=(a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||''))||String(a.id).localeCompare(String(b.id));
export function customerGroups(records){
 const parent=records.map((_,i)=>i),keys=new Map();
 const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i};
 for(let i=0;i<records.length;i++)for(const id of customerIds(records[i])){
  const key=String(records[i].group_id||'')+':'+id;
  if(keys.has(key))parent[root(i)]=root(keys.get(key));else keys.set(key,i);
 }
 const groups=new Map();
 records.forEach((r,i)=>{const k=root(i);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r)});
 return [...groups.values()].map(items=>{items.sort(customerOrder);return {root:items[0],items,ids:[...new Set(items.flatMap(customerIds))]}});
}
export function customerMatches(r,ids){return customerIds(r).some(id=>ids.includes(id))}
