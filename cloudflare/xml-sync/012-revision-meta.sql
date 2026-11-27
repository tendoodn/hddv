-- Invoice metadata that is NOT inside the XML (Tax status) plus the signed day,
-- stored per invoice identity so another device can show them from Cloud.
-- Written only by the owner session that holds a Cloud write grant.
CREATE TABLE IF NOT EXISTS revision_meta (
 vault_id TEXT NOT NULL,
 mst TEXT NOT NULL,
 identity TEXT NOT NULL,
 tax_status INTEGER CHECK(tax_status IS NULL OR (tax_status BETWEEN 0 AND 99)),
 signed_day TEXT CHECK(signed_day IS NULL OR signed_day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
 updated_at INTEGER NOT NULL CHECK(updated_at>=0),
 PRIMARY KEY(vault_id,mst,identity),
 FOREIGN KEY(vault_id,mst) REFERENCES vaults(vault_id,mst)
);
