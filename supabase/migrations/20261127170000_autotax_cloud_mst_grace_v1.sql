-- Cloud is per account (unlimited MSTs). An MST granted for use gets Cloud.
-- When an MST that may hold Cloud data loses its grant (mst_allowed true->false)
-- or is deleted from the profile list, its Cloud data is scheduled for deletion
-- 7 days after that moment. Re-granting / re-adding within 7 days cancels it.
-- This migration only RECORDS the schedule; physical deletion is a separate,
-- server-side purge job. Rollback: drop trigger + function + table below.
create table if not exists autotax_cloud_private.mst_grace (
 user_id uuid not null references auth.users(id) on delete cascade,
 mst text not null check (mst ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'),
 revoked_at timestamptz not null default now(),
 delete_at timestamptz not null,
 reason text not null check (reason in ('grant_revoked','profile_deleted')),
 purged_at timestamptz,
 primary key (user_id, mst)
);
alter table autotax_cloud_private.mst_grace enable row level security;
revoke all on autotax_cloud_private.mst_grace from public, anon, authenticated;
create index if not exists mst_grace_due on autotax_cloud_private.mst_grace(delete_at) where purged_at is null;

create or replace function autotax_cloud_private.track_mst_grace()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
 u uuid := coalesce(new.user_id, old.user_id);
 m text := coalesce(new.mst, old.mst);
 enrolled boolean;
begin
 select exists(select 1 from autotax_cloud_private.paid_entitlements e where e.user_id=u) into enrolled;
 if tg_op in ('INSERT','UPDATE') and new.mst_allowed is true then
  -- Granted again (or re-added granted): cancel a pending deletion.
  delete from autotax_cloud_private.mst_grace g where g.user_id=new.user_id and g.mst=new.mst and g.purged_at is null;
 elsif enrolled and ((tg_op='UPDATE' and old.mst_allowed is true and new.mst_allowed is not true)
       or (tg_op='DELETE' and old.mst_allowed is true)) then
  insert into autotax_cloud_private.mst_grace(user_id,mst,revoked_at,delete_at,reason)
  values (u, m, now(), now()+interval '7 days', case when tg_op='DELETE' then 'profile_deleted' else 'grant_revoked' end)
  on conflict (user_id,mst) do update
   set revoked_at=excluded.revoked_at, delete_at=excluded.delete_at, reason=excluded.reason, purged_at=null
   where autotax_cloud_private.mst_grace.purged_at is not null;
 end if;
 return null;
end
$function$;

drop trigger if exists autotax_cloud_mst_grace on public.addon_mst_assignments;
create trigger autotax_cloud_mst_grace
 after insert or update of mst_allowed or delete on public.addon_mst_assignments
 for each row execute function autotax_cloud_private.track_mst_grace();

-- Status shows the pending deletion for a revoked MST.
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
 ), grace as (
  select g.mst, g.delete_at from autotax_cloud_private.mst_grace g join actor a on g.user_id=a.id
  where g.purged_at is null
 )
 select case
  when p_msts is null or cardinality(p_msts)>20 or not exists(select 1 from actor) then 'null'::jsonb
  else coalesce((
   select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
     'mst', w.m,
     'state', case
       when not c.enrolled then 'never_enrolled'
       when g.delete_at is not null and public.autotax_cloud_personal_allowed_v1(w.m) is not true then 'grace'
       when c.active_until is not null then
        case when public.autotax_cloud_personal_allowed_v1(w.m) is true then 'active' else 'ineligible' end
       when c.revoked then 'revoked'
       else 'expired' end,
     'deleteAt', case when g.delete_at is not null then floor(extract(epoch from g.delete_at)*1000)::bigint end,
     'expiresAt', case when c.active_until is not null then floor(extract(epoch from c.active_until)*1000)::bigint
       when c.last_until is not null then floor(extract(epoch from c.last_until)*1000)::bigint end
    ) order by w.m)
   from wanted w cross join account c left join grace g on g.mst=w.m
  ),'[]'::jsonb) end
$function$;

revoke all on function public.autotax_cloud_status_v1(text[]) from public, anon;
grant execute on function public.autotax_cloud_status_v1(text[]) to authenticated;
