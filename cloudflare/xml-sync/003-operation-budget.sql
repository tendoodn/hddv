-- Staging-only operation admission budget. All limits default to zero.
CREATE TABLE cloud_operation_limits(
 id INTEGER PRIMARY KEY CHECK(id=1),
 max_reads INTEGER NOT NULL CHECK(max_reads BETWEEN 0 AND 1000000000),
 max_writes INTEGER NOT NULL CHECK(max_writes BETWEEN 0 AND 1000000000),
 max_r2_reads INTEGER NOT NULL CHECK(max_r2_reads BETWEEN 0 AND 1000000000),
 max_r2_writes INTEGER NOT NULL CHECK(max_r2_writes BETWEEN 0 AND 1000000000)
);
INSERT INTO cloud_operation_limits VALUES(1,0,0,0,0);
CREATE TABLE cloud_operation_usage(
 utc_day TEXT PRIMARY KEY CHECK(length(utc_day)=10),
 reads INTEGER NOT NULL CHECK(reads>=0),
 writes INTEGER NOT NULL CHECK(writes>=0),
 r2_reads INTEGER NOT NULL CHECK(r2_reads>=0),
 r2_writes INTEGER NOT NULL CHECK(r2_writes>=0)
);
