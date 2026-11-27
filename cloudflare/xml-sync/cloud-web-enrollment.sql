-- Release candidate. Apply after personal-rights and the paid entitlement schema.
-- A verified actor can receive an explicit never-enrolled state for their own MST.
CREATE OR REPLACE FUNCTION autotax_cloud_private.paid_snapshot(p_mst text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $snapshot$
 WITH actor AS (
  SELECT u.id
  FROM auth.users u JOIN auth.sessions s ON s.user_id=u.id
  WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL
    AND coalesce(u.raw_app_meta_data->>'autotax_force_password_change','false')<>'true'
    AND (s.not_after IS NULL OR s.not_after>now())
    AND s.id=CASE WHEN (auth.jwt()->>'session_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (auth.jwt()->>'session_id')::uuid END
    AND p_mst ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
 )
 SELECT coalesce((
  SELECT CASE
   WHEN e.user_id IS NULL THEN pg_catalog.jsonb_build_object('state','never_enrolled','mst',p_mst)
   WHEN e.active AND e.expires_at>now() AND public.autotax_cloud_personal_allowed_v1(p_mst) IS TRUE THEN
    pg_catalog.jsonb_build_object('mst',e.mst,'version',e.version,
      'expiresAt',floor(extract(epoch FROM e.expires_at)*1000)::bigint,'capBytes',1000000000)
   ELSE 'null'::jsonb END
  FROM actor a LEFT JOIN autotax_cloud_private.paid_entitlements e ON e.user_id=a.id AND e.mst=p_mst
 ),'null'::jsonb)
$snapshot$;
REVOKE ALL ON FUNCTION autotax_cloud_private.paid_snapshot(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION autotax_cloud_private.paid_snapshot(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.autotax_cloud_paid_snapshot_v1(p_mst text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $snapshot$
 SELECT autotax_cloud_private.paid_snapshot(p_mst)
$snapshot$;
REVOKE ALL ON FUNCTION public.autotax_cloud_paid_snapshot_v1(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.autotax_cloud_paid_snapshot_v1(text) TO authenticated;
