-- CLOUD-WEB-BEFORE-R138: read-only Cloud XML entitlement status for the
-- signed-in owner's MST profile list. Never creates a vault, never reads XML,
-- never changes entitlements. Returns NULL when the Auth session is not valid.
-- Rollback: drop function if exists public.autotax_cloud_status_v1(text[]);
create or replace function public.autotax_cloud_status_v1(p_msts text[])
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
 with actor as (
  select u.id
  from auth.users u join auth.sessions s on s.user_id=u.id
  where u.id=auth.uid() and u.email_confirmed_at is not null
    and coalesce(u.raw_app_meta_data->>'autotax_force_password_change','false')<>'true'
    and (s.not_after is null or s.not_after>now())
    and s.id=case when (auth.jwt()->>'session_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (auth.jwt()->>'session_id')::uuid end
 ), wanted as (
  select distinct m
  from unnest(coalesce(p_msts,array[]::text[])) as t(m)
  where m ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
 )
 select case
  when p_msts is null or cardinality(p_msts)>20 or not exists(select 1 from actor) then 'null'::jsonb
  else coalesce((
   select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
     'mst', w.m,
     'state', case
       when e.user_id is null then 'never_enrolled'
       when e.expires_at<=now() then 'expired'
       when not e.active then 'revoked'
       when public.autotax_cloud_personal_allowed_v1(w.m) is not true then 'ineligible'
       else 'active' end,
     'expiresAt', case when e.user_id is null then null
       else floor(extract(epoch from e.expires_at)*1000)::bigint end
    ) order by w.m)
   from wanted w
   left join autotax_cloud_private.paid_entitlements e
     on e.user_id=(select id from actor) and e.mst=w.m
  ),'[]'::jsonb) end
$function$;

revoke all on function public.autotax_cloud_status_v1(text[]) from public, anon;
grant execute on function public.autotax_cloud_status_v1(text[]) to authenticated;
comment on function public.autotax_cloud_status_v1(text[]) is
 'CLOUD-WEB-BEFORE-R138: read-only Cloud XML entitlement state per MST (max 20) for the current session owner.';
