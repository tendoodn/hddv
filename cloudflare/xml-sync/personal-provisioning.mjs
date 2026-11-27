const eligible=`SELECT e.subject,e.mst,e.expires_at,e.cap_bytes
 FROM cloud_personal_entitlements e
 JOIN cloud_budget b ON b.id=1 AND (?=1 OR b.cap_bytes>=e.cap_bytes)
 WHERE e.subject=? AND e.mst=? AND e.active=1 AND e.starts_at<=? AND e.expires_at>?
 AND (e.payment_version IS NOT NULL)=?
 AND NOT EXISTS(SELECT 1 FROM cloud_grants g WHERE g.subject=e.subject AND g.mst=e.mst)`;

export async function syncPaidEntitlement(index,subject,mst,snapshot,now){
 if(snapshot?.mst!==mst||!Number.isSafeInteger(snapshot.version)||snapshot.version<1||
    !Number.isSafeInteger(snapshot.expiresAt)||snapshot.expiresAt<=now||
    !Number.isSafeInteger(snapshot.capBytes)||snapshot.capBytes<1||snapshot.capBytes>1000000000)return false;
 await index.prepare(`INSERT INTO cloud_personal_entitlements
  (subject,mst,active,starts_at,expires_at,cap_bytes,payment_version) VALUES(?,?,1,?,?,?,?)
  ON CONFLICT(subject,mst) DO UPDATE SET expires_at=excluded.expires_at,
   active=1,payment_version=excluded.payment_version
  WHERE cloud_personal_entitlements.payment_version<excluded.payment_version
   AND cloud_personal_entitlements.cap_bytes=excluded.cap_bytes`)
  .bind(subject,mst,now,snapshot.expiresAt,snapshot.capBytes,snapshot.version).run();
 return true;
}

export async function provisionPersonal(index,subject,mst,verifyMst,paid=false,expandCapacity=false){
 const eligibility=now=>[expandCapacity?1:0,subject,mst,now,now,paid?1:0];
 const pending=await index.prepare(eligible).bind(...eligibility(Date.now())).first();
 if(!pending||!await verifyMst())return false;

 // A D1 batch is atomic. Recheck the operator's eligibility in both statements
 // and never revive an existing grant, even when it is inactive or expired.
 const now=Date.now(),prefix=paid?'auto-xml-paid-':'auto-xml-',vaultId=prefix+crypto.randomUUID();
 const statements=[
  index.prepare(`INSERT INTO vaults(vault_id,mst,enabled,cap_bytes)
   SELECT ?,e.mst,1,e.cap_bytes FROM (${eligible}) e`).bind(vaultId,...eligibility(now)),
  index.prepare(`INSERT INTO cloud_grants(subject,mst,vault_id,active,can_read,can_write,expires_at)
   SELECT e.subject,e.mst,v.vault_id,1,1,1,e.expires_at
   FROM (${eligible}) e JOIN vaults v ON v.vault_id=? AND v.mst=e.mst`)
   .bind(...eligibility(now),vaultId)
 ];
 if(expandCapacity){
  // Extend aggregate storage only for a newly provisioned paid production vault.
  statements.unshift(index.prepare(`UPDATE cloud_budget SET cap_bytes=max(cap_bytes,
    coalesce((SELECT sum(cap_bytes) FROM vaults),0)+
    (SELECT cap_bytes FROM (${eligible})))
   WHERE id=1 AND EXISTS(SELECT 1 FROM (${eligible}))`)
   .bind(...eligibility(now),...eligibility(now)));
 }
 await index.batch(statements);
 // Another request may have won before this batch. The caller reads the
 // authorized grant again instead of using the generated ID.
 return true;
}
