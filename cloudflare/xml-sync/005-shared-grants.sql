-- Explicit, operator-managed owner approval. No implicit share; default denied.
CREATE TABLE cloud_shared_grants (
 subject TEXT NOT NULL CHECK(length(subject)=36), mst TEXT NOT NULL,
 vault_id TEXT NOT NULL, owner_subject TEXT NOT NULL CHECK(length(owner_subject)=36 AND owner_subject<>subject),
 group_id TEXT NOT NULL CHECK(length(group_id)>0 AND length(group_id)<=128),
 active INTEGER NOT NULL DEFAULT 0 CHECK(active IN(0,1)),
 can_read INTEGER NOT NULL DEFAULT 0 CHECK(can_read IN(0,1)),
 can_write INTEGER NOT NULL DEFAULT 0 CHECK(can_write IN(0,1)),
 expires_at INTEGER NOT NULL CHECK(expires_at>0),
 PRIMARY KEY(subject,mst),
 FOREIGN KEY(vault_id,mst) REFERENCES cloud_grants(vault_id,mst)
);
