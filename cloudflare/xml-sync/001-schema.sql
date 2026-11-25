-- Staging candidate only. Never apply to AutoTax Supabase.
PRAGMA foreign_keys=ON;
CREATE TABLE cloud_budget (
 id INTEGER PRIMARY KEY CHECK(id=1),
 cap_bytes INTEGER NOT NULL CHECK(cap_bytes>=0),
 allocated_bytes INTEGER NOT NULL DEFAULT 0 CHECK(allocated_bytes>=0 AND allocated_bytes<=cap_bytes)
);
-- Closed by default; operator sets staging cap explicitly.
INSERT INTO cloud_budget(id,cap_bytes) VALUES(1,0);
CREATE TABLE vaults (
 vault_id TEXT NOT NULL, mst TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),
 cap_bytes INTEGER NOT NULL DEFAULT 1000000000 CHECK(cap_bytes BETWEEN 0 AND 1000000000),
 allocated_bytes INTEGER NOT NULL DEFAULT 0 CHECK(allocated_bytes>=0 AND allocated_bytes<=cap_bytes),
 PRIMARY KEY(vault_id,mst)
);
CREATE TABLE objects (
 vault_id TEXT NOT NULL,mst TEXT NOT NULL,sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 object_key TEXT NOT NULL UNIQUE, compressed_bytes INTEGER NOT NULL CHECK(compressed_bytes>0 AND compressed_bytes<=5308416),
 raw_bytes INTEGER NOT NULL CHECK(raw_bytes BETWEEN 1 AND 5242880),
 state TEXT NOT NULL CHECK(state IN('pending','ready')),
 reservation_id TEXT NOT NULL UNIQUE,
 PRIMARY KEY(vault_id,mst,sha256),
 FOREIGN KEY(vault_id,mst) REFERENCES vaults(vault_id,mst)
);
CREATE TABLE uploads (
 id TEXT PRIMARY KEY,vault_id TEXT NOT NULL,mst TEXT NOT NULL,identity TEXT NOT NULL,
 sha256 TEXT NOT NULL, expected_revision INTEGER NOT NULL CHECK(expected_revision>=0),
 compressed_bytes INTEGER NOT NULL CHECK(compressed_bytes>0 AND compressed_bytes<=5308416),
 raw_bytes INTEGER NOT NULL CHECK(raw_bytes BETWEEN 1 AND 5242880),
 object_key TEXT NOT NULL,created_at INTEGER NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN('pending','ready')),
 FOREIGN KEY(vault_id,mst) REFERENCES vaults(vault_id,mst)
);
CREATE UNIQUE INDEX one_pending_invoice ON uploads(vault_id,mst,identity) WHERE state='pending';
CREATE TABLE revisions (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 vault_id TEXT NOT NULL,mst TEXT NOT NULL,identity TEXT NOT NULL,revision INTEGER NOT NULL CHECK(revision>0),
 sha256 TEXT NOT NULL,created_at INTEGER NOT NULL,
 UNIQUE(vault_id,mst,identity,revision),
 FOREIGN KEY(vault_id,mst,sha256) REFERENCES objects(vault_id,mst,sha256)
);
CREATE INDEX vault_changes ON revisions(vault_id,mst,seq);
CREATE INDEX vault_latest ON revisions(vault_id,mst,identity,revision DESC);
CREATE TRIGGER reserve_object BEFORE INSERT ON objects BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM vaults WHERE vault_id=NEW.vault_id AND mst=NEW.mst AND enabled=1 AND allocated_bytes+NEW.compressed_bytes<=cap_bytes) THEN RAISE(ABORT,'vault_quota_or_disabled') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM cloud_budget WHERE id=1 AND allocated_bytes+NEW.compressed_bytes<=cap_bytes) THEN RAISE(ABORT,'global_quota') END;
 UPDATE vaults SET allocated_bytes=allocated_bytes+NEW.compressed_bytes WHERE vault_id=NEW.vault_id AND mst=NEW.mst;
 UPDATE cloud_budget SET allocated_bytes=allocated_bytes+NEW.compressed_bytes WHERE id=1;
END;
CREATE TRIGGER reserve_upload BEFORE INSERT ON uploads BEGIN
 SELECT CASE WHEN NEW.state<>'pending' OR NOT EXISTS(SELECT 1 FROM vaults WHERE vault_id=NEW.vault_id AND mst=NEW.mst AND enabled=1) THEN RAISE(ABORT,'vault_disabled') END;
 SELECT CASE WHEN NEW.expected_revision<>COALESCE((SELECT MAX(revision) FROM revisions WHERE vault_id=NEW.vault_id AND mst=NEW.mst AND identity=NEW.identity),0) THEN RAISE(ABORT,'revision_conflict') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM objects WHERE vault_id=NEW.vault_id AND mst=NEW.mst AND sha256=NEW.sha256 AND state='pending') THEN RAISE(ABORT,'object_pending') END;
 INSERT INTO objects(vault_id,mst,sha256,object_key,compressed_bytes,raw_bytes,state,reservation_id)
 SELECT NEW.vault_id,NEW.mst,NEW.sha256,NEW.object_key,NEW.compressed_bytes,NEW.raw_bytes,'pending',NEW.id
 WHERE NOT EXISTS(SELECT 1 FROM objects WHERE vault_id=NEW.vault_id AND mst=NEW.mst AND sha256=NEW.sha256);
END;
CREATE TRIGGER finalize_upload BEFORE UPDATE OF state ON uploads WHEN NEW.state='ready' BEGIN
 SELECT CASE WHEN OLD.state<>'pending' OR NOT EXISTS(SELECT 1 FROM vaults WHERE vault_id=OLD.vault_id AND mst=OLD.mst AND enabled=1) THEN RAISE(ABORT,'finalize_denied') END;
 SELECT CASE WHEN OLD.expected_revision<>COALESCE((SELECT MAX(revision) FROM revisions WHERE vault_id=OLD.vault_id AND mst=OLD.mst AND identity=OLD.identity),0) THEN RAISE(ABORT,'revision_conflict') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM objects WHERE vault_id=OLD.vault_id AND mst=OLD.mst AND sha256=OLD.sha256 AND (state='ready' OR reservation_id=OLD.id)) THEN RAISE(ABORT,'object_missing') END;
 UPDATE objects SET state='ready' WHERE reservation_id=OLD.id AND state='pending';
 INSERT INTO revisions(vault_id,mst,identity,revision,sha256,created_at) VALUES(OLD.vault_id,OLD.mst,OLD.identity,OLD.expected_revision+1,OLD.sha256,OLD.created_at);
END;
-- No automatic release/delete: orphan reconciliation must first verify R2 and all references.
