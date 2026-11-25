-- HSTP qzqpsnbdyyginlplhacd only.
begin;

-- Check authoritative metadata and the session's original creation time.
-- Refreshing a session opened with a temporary password must never unlock it.
create function tp_private.password_ready()
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select case
      when u.raw_app_meta_data->>'tp_password_reset_required' = 'true' then false
      when u.raw_app_meta_data->>'tp_password_changed_after' is null then true
      else exists (
        select 1 from auth.sessions s
        where s.id::text = (select auth.jwt()->>'session_id') and s.user_id = u.id
          and s.created_at >= (u.raw_app_meta_data->>'tp_password_changed_after')::timestamptz
      )
    end
    from auth.users u where u.id = (select auth.uid())
  ), false);
$$;
revoke all on function tp_private.password_ready() from public, anon;
grant execute on function tp_private.password_ready() to authenticated;

do $$
declare relation text;
begin
  foreach relation in array array[
    'tp_groups', 'tp_members', 'tp_invites', 'tp_records',
    'tp_mysign_schools', 'tp_mysign_teachers'
  ] loop
    execute format(
      'create policy tp_require_rotated_password on public.%I as restrictive for all to authenticated using ((select tp_private.password_ready())) with check ((select tp_private.password_ready()))',
      relation
    );
  end loop;
end;
$$;

create policy tp_require_rotated_password on storage.objects as restrictive
for all to authenticated
using (bucket_id <> 'tp-private-files' or (select tp_private.password_ready()))
with check (bucket_id <> 'tp-private-files' or (select tp_private.password_ready()));

-- Existing privileged RPCs move to the non-exposed schema and retain their own
-- group checks. The original public signatures now check the password gate.
alter function public.tp_accept_invite(uuid) set schema tp_private;
alter function public.tp_revoke_invite(uuid) set schema tp_private;
alter function public.tp_remove_member(uuid) set schema tp_private;

create function public.tp_accept_invite(p_invite_id uuid)
returns uuid language plpgsql security invoker set search_path = ''
as $$
begin
  if not tp_private.password_ready() then
    raise exception 'A new password is required' using errcode = '42501';
  end if;
  return tp_private.tp_accept_invite(p_invite_id);
end;
$$;

create function public.tp_revoke_invite(p_invite_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if not tp_private.password_ready() then
    raise exception 'A new password is required' using errcode = '42501';
  end if;
  perform tp_private.tp_revoke_invite(p_invite_id);
end;
$$;

create function public.tp_remove_member(p_user_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if not tp_private.password_ready() then
    raise exception 'A new password is required' using errcode = '42501';
  end if;
  perform tp_private.tp_remove_member(p_user_id);
end;
$$;

create or replace function public.tp_collection_summary()
returns table (collector_id uuid, collector_email text, remaining_to_collect text,
  collected text, handed text, remaining_to_hand text)
language sql stable security invoker set search_path = ''
as $$
  select * from tp_private.collection_summary()
  where (select tp_private.password_ready());
$$;

-- The Pages API refuses to issue temporary passwords until this migration exists.
create function public.tp_password_gate_installed()
returns boolean language sql stable security invoker set search_path = ''
as 'select true';

revoke all on function public.tp_accept_invite(uuid), public.tp_revoke_invite(uuid),
  public.tp_remove_member(uuid), public.tp_password_gate_installed() from public, anon;
grant execute on function public.tp_accept_invite(uuid), public.tp_revoke_invite(uuid),
  public.tp_remove_member(uuid), public.tp_password_gate_installed() to authenticated;

commit;
