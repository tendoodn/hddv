-- TP Office migration 003 · 2026-11-25
-- Apply ONLY to the TP Supabase project qzqpsnbdyyginlplhacd (HSTP), after 001 and 002.
-- Never apply to AutoTax projects lggtdlxztweyyzdcjkbg / vzunqerkttcctnxzmfot.

-- 1) MST is mandatory (frontend already requires it). Safe on an empty table;
--    on a table with legacy NULL rows this fails loudly instead of losing data.
alter table public.tp_records alter column mst set not null;

-- 2) Leader revokes a pending invite.
create function public.tp_revoke_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_group uuid;
begin
  select m.group_id into v_group from public.tp_members m
  where m.user_id = v_uid and m.role = 'leader';
  if v_uid is null or v_group is null then raise exception 'Leader only'; end if;
  update public.tp_invites set status = 'revoked'
  where id = p_invite_id and group_id = v_group and status = 'pending';
  if not found then raise exception 'Invite unavailable'; end if;
end;
$$;

-- 3) Leader removes a collaborator from the group. Records stay with the group
--    (created_by is kept for audit); the removed user loses all access via RLS.
create function public.tp_remove_member(p_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_group uuid;
begin
  select m.group_id into v_group from public.tp_members m
  where m.user_id = v_uid and m.role = 'leader';
  if v_uid is null or v_group is null then raise exception 'Leader only'; end if;
  if p_user_id = v_uid then raise exception 'Leader cannot remove themselves'; end if;
  delete from public.tp_members
  where user_id = p_user_id and group_id = v_group and role = 'collaborator';
  if not found then raise exception 'Member not found in your group'; end if;
end;
$$;

revoke all on function public.tp_revoke_invite(uuid) from public, anon;
revoke all on function public.tp_remove_member(uuid) from public, anon;
grant execute on function public.tp_revoke_invite(uuid) to authenticated;
grant execute on function public.tp_remove_member(uuid) to authenticated;
