-- Staging only: owner-scoped lifecycle metadata; no physical XML deletion.
-- Use one row per personal Cloud grant. Borrowed MSTs never own a lifecycle.
CREATE TABLE cloud_vault_lifecycle (
 vault_id TEXT NOT NULL,
 mst TEXT NOT NULL,
 source_version INTEGER NOT NULL CHECK(source_version>=1),
 generation INTEGER NOT NULL DEFAULT 1 CHECK(generation>=1),
 phase TEXT NOT NULL CHECK(phase IN('inactive','active','grace','delete_pending','purging','purged')),
 delete_at INTEGER CHECK(delete_at IS NULL OR delete_at>=0),
 updated_at INTEGER NOT NULL CHECK(updated_at>=0),
 PRIMARY KEY(vault_id,mst),
 FOREIGN KEY(vault_id,mst) REFERENCES vaults(vault_id,mst),
 CHECK((phase IN('grace','delete_pending','purging') AND delete_at IS NOT NULL)
    OR (phase IN('inactive','active','purged') AND delete_at IS NULL))
);
CREATE INDEX cloud_vault_due ON cloud_vault_lifecycle(delete_at,vault_id,mst)
 WHERE phase IN('grace','delete_pending');
-- Do not enable a grant via this migration. Disable data access whenever
-- authoritative lifecycle state transitions away from active.
CREATE TRIGGER cloud_lifecycle_disable_insert AFTER INSERT ON cloud_vault_lifecycle
 WHEN NEW.phase<>'active'
 BEGIN
 UPDATE vaults SET enabled=0 WHERE vault_id=NEW.vault_id AND mst=NEW.mst;
 END;
CREATE TRIGGER cloud_lifecycle_disable_update AFTER UPDATE OF phase ON cloud_vault_lifecycle
 WHEN NEW.phase<>'active'
 BEGIN
 UPDATE vaults SET enabled=0 WHERE vault_id=NEW.vault_id AND mst=NEW.mst;
 END;
-- No client-write access; ingestion, version ordering and purge claims require
-- authenticated server implementation and storage-generation fencing.
