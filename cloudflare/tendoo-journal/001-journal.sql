CREATE TABLE tendoo_journal (
  scope_hash TEXT NOT NULL CHECK(length(scope_hash) = 64),
  invoice_hash TEXT NOT NULL CHECK(length(invoice_hash) = 64),
  version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0),
  phase TEXT NOT NULL DEFAULT 'idle' CHECK(phase IN ('idle','claimed','sent')),
  operation TEXT,
  attempt_id TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  source_hash TEXT CHECK(source_hash IS NULL OR length(source_hash) = 64),
  object_key TEXT,
  PRIMARY KEY(scope_hash, invoice_hash),
  CHECK (
    (phase = 'idle' AND operation IS NULL AND attempt_id IS NULL AND lease_until = 0) OR
    (phase = 'claimed' AND operation IS NOT NULL AND attempt_id IS NOT NULL AND lease_until > 0) OR
    (phase = 'sent' AND operation IS NOT NULL AND attempt_id IS NOT NULL AND lease_until = 0)
  ),
  CHECK(source_hash IS NULL OR (phase = 'sent' AND operation = 'upload_ticket'))
);
