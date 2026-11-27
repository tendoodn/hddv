-- Read-only operator diagnostic, after pausing upload traffic for investigation.
-- Never infer safe deletion or quota release from age alone.
-- Bind ?1 = oldest allowed creation timestamp (UTC ms), ?2 = bounded page size.
SELECT u.id AS reservation_id,u.vault_id,u.mst,u.created_at,u.expected_revision,
       o.state AS object_state,o.compressed_bytes AS held_bytes,
       CASE WHEN o.reservation_id=u.id THEN 1 ELSE 0 END AS owns_object,
       EXISTS(SELECT 1 FROM revisions r
              WHERE r.vault_id=u.vault_id AND r.mst=u.mst AND r.sha256=u.sha256) AS has_published_reference
FROM uploads u LEFT JOIN objects o
 ON o.vault_id=u.vault_id AND o.mst=u.mst AND o.sha256=u.sha256
WHERE u.state='pending' AND u.created_at<=?1
ORDER BY u.created_at,u.id
LIMIT MIN(MAX(?2,1),100);
