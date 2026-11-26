-- Staging-first. Existing revisions retain an unknown issue date until an authorized exact replay.
ALTER TABLE revisions ADD COLUMN issue_day TEXT
 CHECK(issue_day IS NULL OR issue_day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');

CREATE INDEX vault_issue_dates
 ON revisions(vault_id,mst,issue_day,seq) WHERE issue_day IS NOT NULL;
