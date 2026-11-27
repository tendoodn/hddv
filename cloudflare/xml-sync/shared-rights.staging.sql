-- Candidate for Supabase staging only; do not apply to production.
-- Exposes only a boolean to the signed-in member, never owner credentials or data.
CREATE OR REPLACE FUNCTION public.autotax_cloud_share_allowed_v1(p_mst text,p_owner uuid,p_group uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 SELECT auth.uid() IS NOT NULL AND p_owner<>auth.uid() AND p_mst ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
 AND EXISTS(SELECT 1 FROM auth.sessions s WHERE s.user_id=auth.uid() AND s.id=CASE WHEN (auth.jwt()->>'session_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN (auth.jwt()->>'session_id')::uuid ELSE NULL END AND (s.not_after IS NULL OR s.not_after>now()))
 AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.email_confirmed_at IS NOT NULL AND coalesce(u.raw_app_meta_data->>'autotax_force_password_change','false')<>'true')
 AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_owner AND u.email_confirmed_at IS NOT NULL AND coalesce(u.raw_app_meta_data->>'autotax_force_password_change','false')<>'true')
 AND EXISTS(
 SELECT 1 FROM public.autotax_share_members_v1 m JOIN public.autotax_share_groups_v1 g ON g.id=m.group_id
 JOIN public.addon_mst_assignments a ON a.user_id=g.owner_id AND a.mst=p_mst AND a.mst_allowed=true
 WHERE m.user_id=auth.uid() AND m.status='active' AND g.id=p_group AND g.owner_id=p_owner AND p_mst=ANY(m.shared_msts)
 AND (SELECT count(*) FROM public.addon_mst_assignments a2 WHERE a2.user_id=p_owner AND a2.mst_allowed=true AND a2.id<=a.id)
 <= (SELECT coalesce(sum(l.quantity),0) FROM public.addon_package_lots l WHERE l.user_id=p_owner AND l.family='mst' AND l.quantity>0 AND (l.expires_at IS NULL OR l.expires_at>now()))
 );
$$;
REVOKE ALL ON FUNCTION public.autotax_cloud_share_allowed_v1(text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.autotax_cloud_share_allowed_v1(text,uuid,uuid) TO authenticated;
