-- Staging Cloud eligibility, written by an authorized operator or a future
-- verified payment integration. There are deliberately no seeded accounts.
CREATE TABLE cloud_personal_entitlements (
 subject TEXT NOT NULL CHECK(length(subject)=36),
 mst TEXT NOT NULL CHECK(length(mst) IN(10,12,13) AND mst NOT GLOB '*[^0-9]*'),
 active INTEGER NOT NULL DEFAULT 0 CHECK(active IN(0,1)),
 starts_at INTEGER NOT NULL CHECK(starts_at>=0),
 expires_at INTEGER NOT NULL CHECK(expires_at>starts_at),
 cap_bytes INTEGER NOT NULL CHECK(cap_bytes BETWEEN 1 AND 1000000000),
 PRIMARY KEY(subject,mst)
);
