-- One Cloud XML package covers every personal MST the account has granted for use.
-- paid_entitlements rows stay as recorded by checkout (bought from one MST);
-- the effective entitlement is the account's best active, unexpired row.
-- Worker contract unchanged: snapshot {mst,version,expiresAt,capBytes} per requested MST.
-- version = sum of all row versions for the account (monotonic: renewals and new purchases only raise it).
-- Rollback: re-apply the previous definitions from cloud-checkout.production.sql / 20261127150000.
create or replace function autotax_cloud_private.paid_snapshot(p_mst text)
returns jsonb
language sql
stable security definer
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
    and p_mst ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
 ), owned as (
  select e.* from autotax_cloud_private.paid_entitlements e join actor a on e.user_id=a.id
 ), best as (
  select o.expires_at from owned o where o.active and o.expires_at>now() order by o.expires_at desc limit 1
 )
 select coalesce((
  select case
   when not exists(select 1 from owned) then pg_catalog.jsonb_build_object('state','never_enrolled','mst',p_mst)
   when exists(select 1 from best) and public.autotax_cloud_personal_allowed_v1(p_mst) is true then
    pg_catalog.jsonb_build_object('mst',p_mst,
      'version',(select sum(o.version) from owned o)::int,
      'expiresAt',floor(extract(epoch from (select b.expires_at from best b))*1000)::bigint,
      'capBytes',1000000000)
   else 'null'::jsonb end
  from actor
 ),'null'::jsonb)
$function$;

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
 ), owned as (
  select e.* from autotax_cloud_private.paid_entitlements e join actor a on e.user_id=a.id
 ), account as (
  select
   (select max(o.expires_at) from owned o where o.active and o.expires_at>now()) as active_until,
   (select max(o.expires_at) from owned o) as last_until,
   exists(select 1 from owned) as enrolled,
   exists(select 1 from owned o where not o.active and o.expires_at>now()) as revoked
 ), wanted as (
  select distinct m from unnest(coalesce(p_msts,array[]::text[])) as t(m)
  where m ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
 )
 select case
  when p_msts is null or cardinality(p_msts)>20 or not exists(select 1 from actor) then 'null'::jsonb
  else coalesce((
   select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
     'mst', w.m,
     'state', case
       when not c.enrolled then 'never_enrolled'
       when c.active_until is not null then
        case when public.autotax_cloud_personal_allowed_v1(w.m) is true then 'active' else 'ineligible' end
       when c.revoked then 'revoked'
       else 'expired' end,
     'expiresAt', case when c.active_until is not null then floor(extract(epoch from c.active_until)*1000)::bigint
       when c.last_until is not null then floor(extract(epoch from c.last_until)*1000)::bigint end
    ) order by w.m)
   from wanted w cross join account c
  ),'[]'::jsonb) end
$function$;

revoke all on function public.autotax_cloud_status_v1(text[]) from public, anon;
grant execute on function public.autotax_cloud_status_v1(text[]) to authenticated;
