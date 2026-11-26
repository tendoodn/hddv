-- Cloud XML staging candidate. The existing MST contract is unchanged.
CREATE SCHEMA IF NOT EXISTS autotax_cloud_private;
REVOKE ALL ON SCHEMA autotax_cloud_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA autotax_cloud_private TO authenticated;

CREATE OR REPLACE FUNCTION autotax_cloud_private.personal_allowed(p_mst text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
 subject uuid := auth.uid();
 session_claim text := auth.jwt()->>'session_id';
 rights jsonb;
BEGIN
 IF subject IS NULL OR p_mst IS NULL OR p_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
    OR session_claim IS NULL OR session_claim !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 THEN RETURN false;
 END IF;

 IF NOT EXISTS (
  SELECT 1 FROM auth.sessions s
  JOIN auth.users u ON u.id=s.user_id
  WHERE s.id=session_claim::uuid AND s.user_id=subject
    AND (s.not_after IS NULL OR s.not_after>now())
    AND u.email_confirmed_at IS NOT NULL
    AND coalesce(u.raw_app_meta_data->>'autotax_force_password_change','false')<>'true'
 ) THEN RETURN false;
 END IF;

 rights := public.autotax_verify_session_mst_v118(p_mst);
 RETURN coalesce(
  rights->'allowed' = 'true'::jsonb
  AND rights->>'mst' = p_mst
  AND rights->>'mode' = 'mst'
  AND rights->'shared_readonly' IS DISTINCT FROM 'true'::jsonb
  AND rights->>'source' IS DISTINCT FROM 'mst_share'
  AND rights->>'reason' = 'ok',
  false
 ) AND CASE
  WHEN rights->>'assigned_rank' ~ '^[1-9][0-9]{0,18}$' THEN
   (rights->>'assigned_rank')::numeric <= (
    SELECT coalesce(sum(l.quantity),0)
    FROM public.addon_package_lots l
    WHERE l.user_id=subject AND l.family='mst' AND l.grant_kind='paid'
      AND l.starts_at<=now() AND (l.expires_at IS NULL OR l.expires_at>now())
   )
  ELSE false
 END;
END;
$$;
REVOKE ALL ON FUNCTION autotax_cloud_private.personal_allowed(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION autotax_cloud_private.personal_allowed(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.autotax_cloud_personal_allowed_v1(p_mst text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT autotax_cloud_private.personal_allowed(p_mst);
$$;
REVOKE ALL ON FUNCTION public.autotax_cloud_personal_allowed_v1(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.autotax_cloud_personal_allowed_v1(text) TO authenticated;
