-- Independent daily ceiling for production enrollment lookups.
CREATE TABLE cloud_eligibility_budget (
 id INTEGER PRIMARY KEY CHECK(id=1),
 max_checks INTEGER NOT NULL CHECK(max_checks>=0),
 utc_day TEXT NOT NULL,
 checks INTEGER NOT NULL CHECK(checks>=0)
);
INSERT INTO cloud_eligibility_budget VALUES(1,0,'1970-01-01',0);
