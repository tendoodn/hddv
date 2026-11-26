-- Paid Cloud snapshots are separate from operator-provisioned staging rights.
ALTER TABLE cloud_personal_entitlements ADD COLUMN payment_version INTEGER
 CHECK(payment_version IS NULL OR payment_version>0);

-- Renewal extends only the specific paid grant. An operator revocation of
-- the grant (active=0) or vault (enabled=0) remains in effect.
CREATE TRIGGER cloud_paid_entitlement_renewal
 AFTER UPDATE OF payment_version ON cloud_personal_entitlements
 WHEN NEW.payment_version>OLD.payment_version
 BEGIN
 UPDATE cloud_grants SET expires_at=NEW.expires_at
 WHERE subject=NEW.subject AND mst=NEW.mst AND vault_id GLOB 'auto-xml-paid-*';
END;
