-- TP Office only. Existing group leaders retain their role; new groups require admin approval.
create table tp_private.tp_admins (
 user_id uuid primary key references auth.users(id) on delete cascade,
 granted_at timestamptz not null default now()
);
create table tp_private.tp_leader_grants (
 user_id uuid primary key references auth.users(id) on delete cascade,
 granted_by uuid not null references auth.users(id),
 granted_at timestamptz not null default now()
);
alter table tp_private.tp_admins enable row level security;
alter table tp_private.tp_leader_grants enable row level security;
revoke all on tp_private.tp_admins,tp_private.tp_leader_grants from public,anon,authenticated;
do $$
declare v_admin uuid;
begin
 select id into strict v_admin from auth.users where lower(email)='ptflorist68@gmail.com' and email_confirmed_at is not null;
 insert into tp_private.tp_admins(user_id) values(v_admin);
end $$;
create function tp_private.is_tp_admin()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from tp_private.tp_admins a join auth.users u on u.id=a.user_id where a.user_id=auth.uid() and u.email_confirmed_at is not null and coalesce(u.raw_app_meta_data->>'tp_password_reset_required','false')<>'true') $$;
create function tp_private.can_create_group()
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null and coalesce(u.raw_app_meta_data->>'tp_password_reset_required','false')<>'true' and (exists(select 1 from tp_private.tp_leader_grants g where g.user_id=u.id) or exists(select 1 from tp_private.tp_admins a where a.user_id=u.id)) and not exists(select 1 from public.tp_members m where m.user_id=u.id)) $$;
create function public.tp_admin_status()
returns jsonb language sql stable security definer set search_path=''
as $$ select jsonb_build_object('admin',tp_private.is_tp_admin(),'can_create_group',tp_private.can_create_group()) $$;
create function public.tp_admin_accounts()
returns table(user_id uuid,email text,verified boolean,role text,group_name text,approved boolean,is_admin boolean)
language plpgsql stable security definer set search_path=''
as $$
begin
 if not tp_private.is_tp_admin() then raise exception 'Admin only' using errcode='42501'; end if;
 return query select u.id,lower(u.email),u.email_confirmed_at is not null,m.role,g.name,
 exists(select 1 from tp_private.tp_leader_grants x where x.user_id=u.id),
 exists(select 1 from tp_private.tp_admins x where x.user_id=u.id)
 from auth.users u left join public.tp_members m on m.user_id=u.id left join public.tp_groups g on g.id=m.group_id
 where u.email is not null order by lower(u.email),u.id;
end $$;
create function public.tp_admin_grant_leader(p_user_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if not tp_private.is_tp_admin() then raise exception 'Admin only' using errcode='42501'; end if;
 if p_user_id is null or p_user_id=auth.uid() then raise exception 'Invalid target'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,7231));
 if not exists(select 1 from auth.users u where u.id=p_user_id and u.email_confirmed_at is not null and coalesce(u.raw_app_meta_data->>'tp_password_reset_required','false')<>'true') then raise exception 'Verified account required'; end if;
 if exists(select 1 from public.tp_members m where m.user_id=p_user_id) then raise exception 'Account already belongs to a group'; end if;
 insert into tp_private.tp_leader_grants(user_id,granted_by) values(p_user_id,auth.uid()) on conflict(user_id) do nothing;
end $$;
create or replace function tp_private.group_create_guard()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_email text;
begin
 if auth.uid() is null or new.owner_id is distinct from auth.uid() then raise exception 'Not authorized to create this group'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,7231));
 if not tp_private.can_create_group() then raise exception 'Admin approval required to create a group' using errcode='42501'; end if;
 select lower(u.email) into v_email from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null;
 if v_email is null then raise exception 'Verify your email before creating a group'; end if;
 new.name:=btrim(new.name);
 return new;
end $$;
revoke all on function tp_private.is_tp_admin(),tp_private.can_create_group() from public,anon,authenticated;
revoke all on function public.tp_admin_status(),public.tp_admin_accounts(),public.tp_admin_grant_leader(uuid) from public,anon,authenticated;
grant execute on function public.tp_admin_status(),public.tp_admin_accounts(),public.tp_admin_grant_leader(uuid) to authenticated;
