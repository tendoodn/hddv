-- Install after personal-rights.staging.sql. This table is private to Cloud XML.
CREATE TABLE autotax_cloud_private.paid_entitlements (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 mst text NOT NULL CHECK(mst ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'),
 expires_at timestamptz NOT NULL,
 version integer NOT NULL CHECK(version>0),
 active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(user_id,mst)
);
ALTER TABLE autotax_cloud_private.paid_entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE autotax_cloud_private.paid_entitlements FROM PUBLIC, anon, authenticated;
