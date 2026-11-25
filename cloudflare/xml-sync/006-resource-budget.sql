-- Account-wide application admission, monthly UTC; zero until explicitly configured.
CREATE TABLE cloud_resource_limits (
 id INTEGER PRIMARY KEY CHECK(id=1),
 max_requests INTEGER NOT NULL CHECK(max_requests BETWEEN 0 AND 1000000000),
 max_auth_calls INTEGER NOT NULL CHECK(max_auth_calls BETWEEN 0 AND 1000000000),
 max_r2_reads INTEGER NOT NULL CHECK(max_r2_reads BETWEEN 0 AND 1000000000),
 max_r2_writes INTEGER NOT NULL CHECK(max_r2_writes BETWEEN 0 AND 1000000000),
 max_work_bytes INTEGER NOT NULL CHECK(max_work_bytes BETWEEN 0 AND 1000000000000000),
 max_d1_calls INTEGER NOT NULL CHECK(max_d1_calls BETWEEN 0 AND 1000000000)
);
INSERT INTO cloud_resource_limits VALUES(1,0,0,0,0,0,0);
CREATE TABLE cloud_resource_usage (
 utc_month TEXT PRIMARY KEY CHECK(length(utc_month)=7),
 requests INTEGER NOT NULL CHECK(requests>=0), auth_calls INTEGER NOT NULL CHECK(auth_calls>=0),
 r2_reads INTEGER NOT NULL CHECK(r2_reads>=0), r2_writes INTEGER NOT NULL CHECK(r2_writes>=0),
 work_bytes INTEGER NOT NULL CHECK(work_bytes>=0), d1_calls INTEGER NOT NULL CHECK(d1_calls>=0)
);
