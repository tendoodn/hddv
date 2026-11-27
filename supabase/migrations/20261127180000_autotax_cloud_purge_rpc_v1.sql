-- 7-day Cloud purge: service-role RPCs used by the storage Worker cron
-- (cloudflare/xml-sync/purge.mjs). Nothing here deletes data by itself.
-- Due = schedule passed, not purged, and the MST is still NOT granted again.
create or replace function public.autotax_cloud_due_purges_v1(p_limit integer default 10)
returns table(user_id uuid, mst text, delete_at timestamptz)
language sql
stable
security definer
set search_path to ''
as $function$
 select g.user_id, g.mst, g.delete_at
 from autotax_cloud_private.mst_grace g
 where g.purged_at is null and g.delete_at <= now()
   and not exists(select 1 from public.addon_mst_assignments a
                  where a.user_id=g.user_id and a.mst=g.mst and a.mst_allowed is true)
 order by g.delete_at
 limit least(greatest(coalesce(p_limit,10),1),50);
$function$;

create or replace function public.autotax_cloud_mark_purged_v1(p_user uuid, p_mst text, p_vaults integer default 0)
returns boolean
language sql
volatile
security definer
set search_path to ''
as $function$
 update autotax_cloud_private.mst_grace g set purged_at=now()
 where g.user_id=p_user and g.mst=p_mst and g.purged_at is null and g.delete_at<=now()
 returning true;
$function$;

revoke all on function public.autotax_cloud_due_purges_v1(integer) from public, anon, authenticated;
revoke all on function public.autotax_cloud_mark_purged_v1(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.autotax_cloud_due_purges_v1(integer) to service_role;
grant execute on function public.autotax_cloud_mark_purged_v1(uuid, text, integer) to service_role;
