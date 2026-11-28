-- Owner rule 28/11/2026: the Cloud package (1 GB today) is per AutoTax account,
-- shared by all of its MSTs. Every vault keeps its own cap; this adds the account cap.
-- The account is the subject of the vault owner grant (cloud_grants). Checked where bytes are
-- reserved (new objects), so deduplicated uploads never count twice.
CREATE TABLE IF NOT EXISTS cloud_account_limits (
 id INTEGER PRIMARY KEY CHECK(id=1),
 account_cap_bytes INTEGER NOT NULL CHECK(account_cap_bytes>0)
);
INSERT OR IGNORE INTO cloud_account_limits(id,account_cap_bytes) VALUES(1,1000000000);
CREATE INDEX IF NOT EXISTS cloud_grants_subject ON cloud_grants(subject,vault_id);
CREATE TRIGGER IF NOT EXISTS object_account_quota BEFORE INSERT ON objects
BEGIN
 SELECT CASE WHEN
  (SELECT COALESCE(SUM(v.allocated_bytes),0) FROM vaults v
    WHERE v.vault_id IN (SELECT a.vault_id FROM cloud_grants a
     WHERE a.subject IN (SELECT o.subject FROM cloud_grants o WHERE o.vault_id=NEW.vault_id AND o.mst=NEW.mst)))
  + NEW.compressed_bytes > (SELECT account_cap_bytes FROM cloud_account_limits WHERE id=1)
 THEN RAISE(ABORT,'account_quota') END;
END;
