-- A durable abandonment ledger. No customer XML is ever deleted here.
CREATE TABLE abandoned_uploads (
 id TEXT PRIMARY KEY,
 vault_id TEXT NOT NULL, mst TEXT NOT NULL, sha256 TEXT NOT NULL,
 object_key TEXT NOT NULL, released_bytes INTEGER NOT NULL CHECK(released_bytes>=0),
 abandoned_at INTEGER NOT NULL, reason TEXT NOT NULL CHECK(reason IN('fenced_empty','ready_reuse'))
);
CREATE TRIGGER abandon_pending BEFORE INSERT ON abandoned_uploads BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM uploads u JOIN objects o ON o.vault_id=u.vault_id AND o.mst=u.mst AND o.sha256=u.sha256
 WHERE u.id=NEW.id AND u.state='pending' AND u.vault_id=NEW.vault_id AND u.mst=NEW.mst AND u.sha256=NEW.sha256 AND o.object_key=NEW.object_key AND
 ((NEW.reason='fenced_empty' AND o.state='pending' AND o.reservation_id=u.id AND NEW.released_bytes=o.compressed_bytes AND NOT EXISTS(SELECT 1 FROM revisions r WHERE r.vault_id=o.vault_id AND r.mst=o.mst AND r.sha256=o.sha256))
 OR (NEW.reason='ready_reuse' AND o.state='ready' AND NEW.released_bytes=0))) THEN RAISE(ABORT,'abandon_conflict') END;
 DELETE FROM uploads WHERE id=NEW.id AND state='pending';
 DELETE FROM objects WHERE NEW.reason='fenced_empty' AND reservation_id=NEW.id AND state='pending';
 UPDATE vaults SET allocated_bytes=allocated_bytes-NEW.released_bytes WHERE vault_id=NEW.vault_id AND mst=NEW.mst;
 UPDATE cloud_budget SET allocated_bytes=allocated_bytes-NEW.released_bytes WHERE id=1;
END;
