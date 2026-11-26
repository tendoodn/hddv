const eligible=`SELECT e.subject,e.mst,e.expires_at,e.cap_bytes
 FROM cloud_personal_entitlements e
 JOIN cloud_budget b ON b.id=1 AND b.cap_bytes>=e.cap_bytes
 WHERE e.subject=? AND e.mst=? AND e.active=1 AND e.starts_at<=? AND e.expires_at>?
 AND NOT EXISTS(SELECT 1 FROM cloud_grants g WHERE g.subject=e.subject AND g.mst=e.mst)`;

export async function provisionPersonal(index,subject,mst,verifyMst){
 const eligibility=now=>[subject,mst,now,now];
 const pending=await index.prepare(eligible).bind(...eligibility(Date.now())).first();
 if(!pending||!await verifyMst())return false;

 // A D1 batch is atomic. Recheck the operator's eligibility in both statements
 // and never revive an existing grant, even when it is inactive or expired.
 const now=Date.now(),vaultId='auto-xml-'+crypto.randomUUID();
 await index.batch([
  index.prepare(`INSERT INTO vaults(vault_id,mst,enabled,cap_bytes)
   SELECT ?,e.mst,1,e.cap_bytes FROM (${eligible}) e`).bind(vaultId,...eligibility(now)),
  index.prepare(`INSERT INTO cloud_grants(subject,mst,vault_id,active,can_read,can_write,expires_at)
   SELECT e.subject,e.mst,v.vault_id,1,1,1,e.expires_at
   FROM (${eligible}) e JOIN vaults v ON v.vault_id=? AND v.mst=e.mst`)
   .bind(...eligibility(now),vaultId)
 ]);
 // Another request may have won before this batch. The caller reads the
 // authorized grant again instead of using the generated ID.
 return true;
}
