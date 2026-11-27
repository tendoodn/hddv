-- 7-day Cloud purge, v2: durable claim + fence (review of PR #182).
-- Race rules:
--  * re-grant BEFORE the claim cancels the deletion (owner rule: re-grant within 7 days keeps data);
--  * once claimed (after delete_at), a re-grant no longer cancels it: the old vault is fenced and
--    deleted, and a fresh empty vault is provisioned later;
--  * claim and the grant trigger serialise on the same advisory lock per (user, mst).
alter table autotax_cloud_private.mst_grace
 add column if not exists claim_id uuid,
 add column if not exists claimed_at timestamptz,
 add column if not exists fenced_at timestamptz;

create or replace function autotax_cloud_private.grace_lock(p_user uuid, p_mst text)
returns void language sql volatile set search_path to '' as $function$
 select pg_advisory_xact_lock(hashtextextended('autotax_cloud_grace|'||p_user::text||'|'||p_mst, 0));
$function$;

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
 perform autotax_cloud_private.grace_lock(u, m);
 select exists(select 1 from autotax_cloud_private.paid_entitlements e where e.user_id=u) into enrolled;
 if tg_op in ('INSERT','UPDATE') and new.mst_allowed is true then
  -- Granted again before the purge was claimed: cancel the pending deletion.
  delete from autotax_cloud_private.mst_grace g
  where g.user_id=new.user_id and g.mst=new.mst and g.purged_at is null and g.claim_id is null;
 elsif enrolled and ((tg_op='UPDATE' and old.mst_allowed is true and new.mst_allowed is not true)
       or (tg_op='DELETE' and old.mst_allowed is true)) then
  insert into autotax_cloud_private.mst_grace(user_id,mst,revoked_at,delete_at,reason)
  values (u, m, now(), now()+interval '7 days', case when tg_op='DELETE' then 'profile_deleted' else 'grant_revoked' end)
  on conflict (user_id,mst) do update
   set revoked_at=excluded.revoked_at, delete_at=excluded.delete_at, reason=excluded.reason,
       purged_at=null, claim_id=null, claimed_at=null, fenced_at=null
   where autotax_cloud_private.mst_grace.purged_at is not null;
 end if;
 return null;
end
$function$;

-- Claim due rows. A claim older than 2 hours (crashed run) can be taken over;
-- it keeps fenced_at so the deletion resumes instead of restarting.
create or replace function public.autotax_cloud_claim_purges_v2(p_limit integer default 10)
returns table(user_id uuid, mst text, claim_id uuid, fenced_at timestamptz)
language plpgsql
volatile
security definer
set search_path to ''
as $function$
#variable_conflict use_column
declare r record; n integer := 0; lim integer := least(greatest(coalesce(p_limit,10),1),50);
begin
 for r in select g.user_id, g.mst from autotax_cloud_private.mst_grace g
          where g.purged_at is null and g.delete_at <= now()
            and (g.claim_id is null or g.claimed_at < now() - interval '2 hours')
          order by g.delete_at limit lim*2 loop
  exit when n >= lim;
  perform autotax_cloud_private.grace_lock(r.user_id, r.mst);
  return query
   update autotax_cloud_private.mst_grace g
   set claim_id=gen_random_uuid(), claimed_at=now()
   where g.user_id=r.user_id and g.mst=r.mst and g.purged_at is null and g.delete_at<=now()
     and (g.claim_id is null or g.claimed_at < now() - interval '2 hours')
     and (g.claim_id is not null or not exists(select 1 from public.addon_mst_assignments a
          where a.user_id=g.user_id and a.mst=g.mst and a.mst_allowed is true))
   returning g.user_id, g.mst, g.claim_id, g.fenced_at;
  if found then n := n + 1; end if;
 end loop;
end
$function$;

-- Record that D1 access for the old vault is shut (deletion may start 15 min later).
create or replace function public.autotax_cloud_fence_purge_v2(p_user uuid, p_mst text, p_claim uuid)
returns boolean language sql volatile security definer set search_path to '' as $function$
 update autotax_cloud_private.mst_grace g set fenced_at=coalesce(g.fenced_at, now()), claimed_at=now()
 where g.user_id=p_user and g.mst=p_mst and g.claim_id=p_claim and g.purged_at is null
 returning true;
$function$;

-- Finish: only the current claim holder, only after fencing.
create or replace function public.autotax_cloud_mark_purged_v2(p_user uuid, p_mst text, p_claim uuid)
returns boolean language sql volatile security definer set search_path to '' as $function$
 update autotax_cloud_private.mst_grace g set purged_at=now()
 where g.user_id=p_user and g.mst=p_mst and g.claim_id=p_claim and g.fenced_at is not null and g.purged_at is null
 returning true;
$function$;

revoke all on function autotax_cloud_private.grace_lock(uuid, text) from public, anon, authenticated;
revoke all on function public.autotax_cloud_claim_purges_v2(integer) from public, anon, authenticated;
revoke all on function public.autotax_cloud_fence_purge_v2(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.autotax_cloud_mark_purged_v2(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.autotax_cloud_claim_purges_v2(integer) to service_role;
grant execute on function public.autotax_cloud_fence_purge_v2(uuid, text, uuid) to service_role;
grant execute on function public.autotax_cloud_mark_purged_v2(uuid, text, uuid) to service_role;
-- v1 read-only list and unguarded mark are retired.
revoke execute on function public.autotax_cloud_due_purges_v1(integer) from service_role;
revoke execute on function public.autotax_cloud_mark_purged_v1(uuid, text, integer) from service_role;
