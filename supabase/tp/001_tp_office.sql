-- TP Office · schema v1 · 2026-11-23
-- Apply ONLY to Supabase project qzqpsnbdyyginlplhacd.
-- Do NOT apply to any AutoTax project.
-- Public tables are restricted with RLS; no anonymous access is granted.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists tp_private;
revoke all on schema tp_private from public, anon;
grant usage on schema tp_private to authenticated;

create table public.tp_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 100),
  owner_id uuid not null unique references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.tp_members (
  user_id uuid primary key references auth.users(id),
  group_id uuid not null references public.tp_groups(id) on delete cascade,
  email text not null,
  role text not null check (role in ('leader','collaborator')),
  created_at timestamptz not null default now()
);
create index tp_members_group_idx on public.tp_members(group_id);

create table public.tp_invites (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.tp_groups(id) on delete cascade,
  email text not null check (char_length(email) between 5 and 254 and email = lower(btrim(email)) and position('@' in email) > 1),
  created_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending','accepted','revoked')),
  accepted_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  constraint tp_invite_status_consistent check (
    (status='accepted' and accepted_by is not null and accepted_at is not null)
    or (status in ('pending','revoked') and accepted_by is null and accepted_at is null)
  )
);
create unique index tp_invite_pending_unique on public.tp_invites(group_id,email) where status='pending';
create index tp_invite_email_status_idx on public.tp_invites(email,status);

create table public.tp_records (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.tp_groups(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  product text not null check (product in ('tendoo','sinvoice','cks')),
  phone text not null check (char_length(btrim(phone)) between 9 and 18),
  cccd text not null check (cccd ~ '^[0-9]{12}$'),
  buyer_name text not null check (char_length(btrim(buyer_name)) between 2 and 160),
  duration_years smallint,
  invoice_quantity int,
  amount bigint not null check (amount >= 0),
  paid_amount bigint not null default 0 check (paid_amount >= 0),
  status text not null default 'pending' check (status in ('pending','connected')),
  connected_at date,
  connected_by uuid references auth.users(id),
  notes text check (notes is null or char_length(notes)<=1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tp_amount_paid_check check (paid_amount<=amount),
  constraint tp_package_check check (
    (product in ('tendoo','cks') and duration_years in (1,2,3) and invoice_quantity is null)
    or
    (product='sinvoice' and duration_years is null and invoice_quantity in (300,500,1000,2000,3000,5000,10000,20000))
  ),
  constraint tp_connected_check check (
    (status='pending' and connected_at is null and connected_by is null)
    or (status='connected' and connected_at is not null and connected_by is not null)
  )
);
create index tp_records_group_created_idx on public.tp_records(group_id,created_at desc);
create index tp_records_creator_idx on public.tp_records(created_by,created_at desc);
create index tp_records_group_status_idx on public.tp_records(group_id,status);
create index tp_records_expiry_idx on public.tp_records(group_id,connected_at) where status='connected';

-- Lookup functions in a non-exposed schema; never trust user_metadata for roles.
create function tp_private.my_group_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select m.group_id from public.tp_members m
  where m.user_id = (select auth.uid()) limit 1
$$;

create function tp_private.is_leader()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(
    select 1 from public.tp_members m
    where m.user_id = (select auth.uid()) and m.role='leader'
  )
$$;

-- Only a group owner may create a team; the server inserts the first leader.
create function tp_private.group_create_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_email text;
begin
  if auth.uid() is null or new.owner_id is distinct from auth.uid() then
    raise exception 'Not authorized to create this group';
  end if;
  if exists(select 1 from public.tp_members where user_id=auth.uid()) then
    raise exception 'You are already a member of a group';
  end if;
  select lower(u.email) into v_email from auth.users u
  where u.id=auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'Verify your email before creating a group'; end if;
  new.name := btrim(new.name);
  return new;
end;
$$;
create trigger tp_group_guard_before_insert
before insert on public.tp_groups
for each row execute function tp_private.group_create_guard();

create function tp_private.group_add_leader()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.tp_members(user_id,group_id,email,role)
  select u.id,new.id,lower(u.email),'leader'
  from auth.users u where u.id=new.owner_id;
  return new;
end;
$$;
create trigger tp_group_add_leader_after_insert
after insert on public.tp_groups
for each row execute function tp_private.group_add_leader();

-- These trigger protections apply even when a client sends forged JSON.
create function tp_private.record_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid; v_group uuid; v_is_leader boolean;
begin
  v_uid := auth.uid();
  select m.group_id,(m.role='leader') into v_group,v_is_leader
  from public.tp_members m where m.user_id=v_uid;
  if v_uid is null or v_group is null then
    raise exception 'Not a member of a TP group';
  end if;

  if tg_op='INSERT' then
    if new.group_id is distinct from v_group or new.created_by is distinct from v_uid
       or new.status is distinct from 'pending'
       or new.connected_at is not null or new.connected_by is not null then
      raise exception 'Invalid new record';
    end if;
    if not v_is_leader and new.paid_amount<>0 then
      raise exception 'Only a team leader can record payments';
    end if;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if old.group_id is distinct from v_group then raise exception 'Another group record'; end if;

  if tg_op='DELETE' then
    if not v_is_leader and not (old.created_by=v_uid and old.status='pending') then
      raise exception 'Record is locked after connection';
    end if;
    return old;
  end if;

  if tg_op='UPDATE' then
    if new.group_id is distinct from old.group_id
      or new.created_by is distinct from old.created_by
      or new.created_at is distinct from old.created_at
      or new.id is distinct from old.id then
      raise exception 'Record ownership and identity cannot be changed';
    end if;
    if not v_is_leader then
      if old.created_by is distinct from v_uid or old.status<>'pending'
        or new.status<>'pending' or new.paid_amount is distinct from old.paid_amount
        or new.connected_at is not null or new.connected_by is not null then
        raise exception 'CTV may modify only their unconnected record';
      end if;
    else
      if old.status='pending' and new.status='connected' then
        -- Approval day is always taken from the database in Vietnam time.
        new.connected_at := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
        new.connected_by := v_uid;
      elsif old.status='pending' then
        if new.status<>'pending' or new.connected_at is not null or new.connected_by is not null then
          raise exception 'Invalid pending record state';
        end if;
      elsif old.status='connected' then
        if new.status<>'connected' or new.connected_at is null
          or new.connected_by is distinct from old.connected_by then
          raise exception 'Connection must remain confirmed';
        end if;
      end if;
    end if;
    new.updated_at := now();
    return new;
  end if;
  raise exception 'Invalid operation';
end;
$$;
create trigger tp_record_write_guard
before insert or update or delete on public.tp_records
for each row execute function tp_private.record_guard();

-- Atomic invite acceptance. This is the only client-callable privileged RPC.
create function public.tp_accept_invite(p_invite_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_email text; v_invite public.tp_invites%rowtype;
begin
  if v_uid is null then raise exception 'Login required'; end if;
  select lower(u.email) into v_email
  from auth.users u where u.id=v_uid and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'Verified email required'; end if;
  if exists(select 1 from public.tp_members m where m.user_id=v_uid) then
    raise exception 'You already belong to a team';
  end if;
  select * into v_invite from public.tp_invites
  where id=p_invite_id and email=v_email and status='pending'
  for update;
  if not found then raise exception 'Invite unavailable or addressed to another account'; end if;
  insert into public.tp_members(user_id,group_id,email,role)
  values(v_uid,v_invite.group_id,v_email,'collaborator');
  update public.tp_invites set status='accepted',accepted_by=v_uid,accepted_at=now()
  where id=v_invite.id;
  return v_invite.group_id;
end;
$$;

-- RLS - neither public/anon nor other groups can read CCCD.
alter table public.tp_groups enable row level security;
alter table public.tp_members enable row level security;
alter table public.tp_invites enable row level security;
alter table public.tp_records enable row level security;

revoke all on public.tp_groups,public.tp_members,public.tp_invites,public.tp_records from anon;
grant select,insert on public.tp_groups to authenticated;
grant select on public.tp_members to authenticated;
grant select,insert on public.tp_invites to authenticated;
grant select,insert,update,delete on public.tp_records to authenticated;

create policy tp_groups_read on public.tp_groups
for select to authenticated using (id = (select tp_private.my_group_id()));
create policy tp_groups_create on public.tp_groups
for insert to authenticated with check (
  owner_id=(select auth.uid()) and (select tp_private.my_group_id()) is null
);

create policy tp_members_read on public.tp_members
for select to authenticated using (
  group_id=(select tp_private.my_group_id())
);

create policy tp_invites_read on public.tp_invites
for select to authenticated using (
  (group_id=(select tp_private.my_group_id()) and (select tp_private.is_leader()))
  or (email=lower(coalesce((auth.jwt()->>'email'),'')) and status='pending')
);
create policy tp_invites_create on public.tp_invites
for insert to authenticated with check (
  (select tp_private.is_leader()) and group_id=(select tp_private.my_group_id())
  and created_by=(select auth.uid()) and status='pending'
  and accepted_by is null and accepted_at is null
);

create policy tp_records_read on public.tp_records
for select to authenticated using (
  group_id=(select tp_private.my_group_id())
  and ((select tp_private.is_leader()) or created_by=(select auth.uid()))
);
create policy tp_records_create on public.tp_records
for insert to authenticated with check (
  group_id=(select tp_private.my_group_id())
  and created_by=(select auth.uid()) and status='pending'
);
create policy tp_records_update on public.tp_records
for update to authenticated
using (
  group_id=(select tp_private.my_group_id())
  and ((select tp_private.is_leader()) or (created_by=(select auth.uid()) and status='pending'))
)
with check (
  group_id=(select tp_private.my_group_id())
  and ((select tp_private.is_leader()) or (created_by=(select auth.uid()) and status='pending'))
);
create policy tp_records_delete on public.tp_records
for delete to authenticated using (
  group_id=(select tp_private.my_group_id())
  and ((select tp_private.is_leader()) or (created_by=(select auth.uid()) and status='pending'))
);

revoke all on function public.tp_accept_invite(uuid) from public,anon;
grant execute on function public.tp_accept_invite(uuid) to authenticated;
revoke all on all functions in schema tp_private from public,anon;
grant execute on function tp_private.my_group_id() to authenticated;
grant execute on function tp_private.is_leader() to authenticated;
-- No direct client writes to membership tables or connected_by.
