-- Staging only, dedicated operator-managed Cloud entitlement ledger.
-- No INSERT seed; existing paid MSTs do not acquire Cloud rights automatically.
CREATE TABLE cloud_grants(
 subject TEXT NOT NULL CHECK(length(subject)=36),
 mst TEXT NOT NULL,
 vault_id TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 0 CHECK(active IN(0,1)),
 can_read INTEGER NOT NULL DEFAULT 0 CHECK(can_read IN(0,1)),
 can_write INTEGER NOT NULL DEFAULT 0 CHECK(can_write IN(0,1)),
 expires_at INTEGER NOT NULL CHECK(expires_at>0),
 PRIMARY KEY(subject,mst),
 UNIQUE(vault_id,mst),
 FOREIGN KEY(vault_id,mst) REFERENCES vaults(vault_id,mst)
);
-- One explicit owner per vault and one vault per owner/MST. Shared grants not implemented.
