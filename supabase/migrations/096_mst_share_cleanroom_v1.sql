-- MST sharing cleanroom v1. Independent of legacy group quota, table and RPC.
-- The older team_* migrations are NOT prerequisites of this schema.
create table if not exists public.autotax_share_groups_v1(
 id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id) on delete cascade,
 name text not null check(char_length(btrim(name)) between 1 and 100),
 created_at timestamptz not null default now());
create index if not exists autotax_share_groups_v1_owner_idx on public.autotax_share_groups_v1(owner_id);
create table if not exists public.autotax_share_members_v1(
 group_id uuid not null references public.autotax_share_groups_v1(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'invited' check(status in ('invited','active')),
 shared_msts text[] not null default '{}',
 invited_at timestamptz not null default now(),joined_at timestamptz,
 primary key(group_id,user_id));
create index if not exists autotax_share_members_v1_user_idx on public.autotax_share_members_v1(user_id);
create table if not exists autotax_private.mst_share_key_v1(slot integer primary key check(slot=1),secret text not null);
insert into autotax_private.mst_share_key_v1(slot,secret)
 values(1,encode(extensions.gen_random_bytes(32),'hex')) on conflict(slot) do nothing;
create table if not exists autotax_private.mst_share_credentials_v1(
 group_id uuid not null references public.autotax_share_groups_v1(id) on delete cascade,
 mst text not null,ciphertext bytea not null,updated_at timestamptz not null default now(),
 primary key(group_id,mst));
alter table public.autotax_share_groups_v1 enable row level security;
alter table public.autotax_share_members_v1 enable row level security;
alter table autotax_private.mst_share_key_v1 enable row level security;
alter table autotax_private.mst_share_credentials_v1 enable row level security;
revoke all on public.autotax_share_groups_v1,public.autotax_share_members_v1 from public,anon,authenticated;
revoke all on autotax_private.mst_share_key_v1,autotax_private.mst_share_credentials_v1 from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.autotax_share_accept_v1(p_group uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null then raise exception 'authentication_required';end if;
 update public.autotax_share_members_v1 set status='active',joined_at=coalesce(joined_at,now())
 where group_id=p_group and user_id=auth.uid() and status='invited';
 return found;
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_authorized_v1(p_mst text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid() is not null and exists(
  select 1 from public.autotax_share_members_v1 m
  join public.autotax_share_groups_v1 g on g.id=m.group_id
  join public.addon_mst_assignments a
    on a.user_id=g.owner_id and a.mst=p_mst and a.mst_allowed=true
  where m.user_id=auth.uid() and m.status='active'
    and p_mst=any(m.shared_msts)
    and exists(select 1 from public.addon_package_lots l
      where l.user_id=g.owner_id and l.family='mst'
      and l.quantity>0 and (l.expires_at is null or l.expires_at>now()))
 );
$function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_capacity_v1()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select case when auth.uid() is null then 0 else
  coalesce((select sum(quantity)::integer from public.addon_package_lots
    where user_id=auth.uid() and family='mst'
      and (expires_at is null or expires_at>now())),0) end;
$function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_create_v1(p_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();v_id uuid;
begin
 if u is null then raise exception 'authentication_required';end if;
 if public.autotax_share_capacity_v1()<1 then raise exception 'mst_package_required';end if;
 if char_length(btrim(coalesce(p_name,''))) not between 1 and 100 then raise exception 'invalid_group_name';end if;
 perform pg_advisory_xact_lock(hashtextextended('mstshare:'||u::text,0));
 if (select count(*) from public.autotax_share_groups_v1 where owner_id=u)>=50
 then raise exception 'group_limit_reached';end if;
 insert into public.autotax_share_groups_v1(owner_id,name) values(u,btrim(p_name))
 returning id into v_id;
 return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_delete_v1(p_group uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null then raise exception 'authentication_required';end if;
 delete from public.autotax_share_groups_v1 where id=p_group and owner_id=auth.uid();
 return found;
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_groups_list_v1()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(jsonb_build_object(
    'id',g.id,'name',g.name,'owner_id',g.owner_id,
    'role',case when g.owner_id=auth.uid() then 'owner' else 'member' end,
    'status',coalesce(m.status,'active'),
    'created_at',g.created_at,
    'shared_msts',coalesce(m.shared_msts,array[]::text[])
 ) order by g.created_at,g.name),'[]'::jsonb)
 from public.autotax_share_groups_v1 g
 left join public.autotax_share_members_v1 m on m.group_id=g.id and m.user_id=auth.uid()
 where auth.uid() is not null and (g.owner_id=auth.uid() or m.user_id=auth.uid());
$function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_invite_v1(p_group uuid, p_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();target uuid;email text:=lower(btrim(coalesce(p_email,'')));
begin
 if u is null then raise exception 'authentication_required';end if;
 if not exists(select 1 from public.autotax_share_groups_v1 g where g.id=p_group and g.owner_id=u)
 then raise exception 'not_share_owner';end if;
 if public.autotax_share_capacity_v1()<1 then raise exception 'mst_package_required';end if;
 select id into target from auth.users where lower(auth.users.email)=email limit 1;
 if target is null then raise exception 'user_not_registered';end if;
 if target=u then raise exception 'owner_cannot_invite_self';end if;
 if (select count(*) from public.autotax_share_members_v1 where group_id=p_group)>=50
  and not exists(select 1 from public.autotax_share_members_v1 where group_id=p_group and user_id=target)
 then raise exception 'member_limit_reached';end if;
 insert into public.autotax_share_members_v1(group_id,user_id,status)
 values(p_group,target,'invited')
 on conflict(group_id,user_id) do update set
  status=case when public.autotax_share_members_v1.status='active' then 'active' else 'invited' end,
  invited_at=now();
 return 'invited';
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_leave_v1(p_group uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null then raise exception 'authentication_required';end if;
 delete from public.autotax_share_members_v1 where group_id=p_group and user_id=auth.uid();
 return found;
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_members_list_v1(p_group uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();v_owner boolean;
begin
 if u is null then raise exception 'authentication_required';end if;
 select exists(select 1 from public.autotax_share_groups_v1 where id=p_group and owner_id=u)
 into v_owner;
 if not v_owner and not exists(select 1 from public.autotax_share_members_v1
  where group_id=p_group and user_id=u and status='active')
 then raise exception 'not_share_member';end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'user_id',m.user_id,
   'email',case when v_owner then au.email else null end,
   'display_name',case when v_owner then split_part(au.email,'@',1) else 'Thành viên' end,
   'status',m.status,
   'shared_msts',case when v_owner or m.user_id=u then m.shared_msts else array[]::text[] end
  ) order by m.invited_at)
  from public.autotax_share_members_v1 m
  join auth.users au on au.id=m.user_id
  where m.group_id=p_group
 ),'[]'::jsonb);
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_owner_password_sync_v1(p_mst text, p_password text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare secret text;n integer;
begin
 if auth.uid() is null then raise exception 'authentication_required';end if;
 if coalesce(char_length(p_password),0) not between 1 and 256 then raise exception 'invalid_password';end if;
 select k.secret into secret from autotax_private.mst_share_key_v1 k where slot=1;
 update autotax_private.mst_share_credentials_v1 c
 set ciphertext=extensions.pgp_sym_encrypt(p_password,secret,'cipher-algo=aes256'),updated_at=now()
 from public.autotax_share_groups_v1 g
 where g.id=c.group_id and g.owner_id=auth.uid() and c.mst=p_mst;
 get diagnostics n=row_count;return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_password_read_v1(p_mst text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare secret text;cipher bytea;
begin
 if auth.uid() is null then raise exception 'authentication_required';end if;
 if p_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' then raise exception 'invalid_mst';end if;
 if not public.autotax_share_authorized_v1(p_mst)
 then return jsonb_build_object('available',false,'mst',p_mst);end if;
 select c.ciphertext into cipher
 from autotax_private.mst_share_credentials_v1 c
 join public.autotax_share_groups_v1 g on g.id=c.group_id
 join public.autotax_share_members_v1 m on m.group_id=g.id and m.user_id=auth.uid()
 where c.mst=p_mst and m.status='active' and p_mst=any(m.shared_msts)
 order by c.updated_at desc limit 1;
 if cipher is null then return jsonb_build_object('available',false,'mst',p_mst);end if;
 select k.secret into secret from autotax_private.mst_share_key_v1 k where slot=1;
 return jsonb_build_object('available',true,'mst',p_mst,
  'password',extensions.pgp_sym_decrypt(cipher,secret));
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_password_write_v1(p_group uuid, p_mst text, p_password text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare secret text;u uuid:=auth.uid();
begin
 if u is null then raise exception 'authentication_required';end if;
 if coalesce(char_length(p_password),0) not between 1 and 256 then raise exception 'invalid_password';end if;
 if p_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' then raise exception 'invalid_mst';end if;
 if not exists(
  select 1 from public.autotax_share_groups_v1 g
  join public.addon_mst_assignments a on a.user_id=g.owner_id
   and a.mst=p_mst and a.mst_allowed=true
  where g.id=p_group and g.owner_id=u
 ) then raise exception 'not_owner_or_mst_not_authorized';end if;
 select k.secret into secret from autotax_private.mst_share_key_v1 k where slot=1;
 if secret is null then raise exception 'share_vault_unavailable';end if;
 insert into autotax_private.mst_share_credentials_v1(group_id,mst,ciphertext)
 values(p_group,p_mst,extensions.pgp_sym_encrypt(p_password,secret,'cipher-algo=aes256'))
 on conflict(group_id,mst) do update set ciphertext=excluded.ciphertext,updated_at=now();
 return true;
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_passwords_pending_v1()
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(array_agg(distinct x.mst),array[]::text[])
 from (
  select unnest(m.shared_msts) mst,g.id group_id
  from public.autotax_share_groups_v1 g
  join public.autotax_share_members_v1 m on m.group_id=g.id and m.status='active'
  where g.owner_id=auth.uid()
 ) x
 where not exists(select 1 from autotax_private.mst_share_credentials_v1 c
  where c.group_id=x.group_id and c.mst=x.mst);
$function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_profiles_v1()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(distinct jsonb_build_object(
  'group_id',g.id,'owner_id',g.owner_id,'mst',a.mst,'display_name',
  coalesce(nullif(a.display_name,''),a.mst),
  'shared_readonly',true,
  'password_shared',exists(select 1 from autotax_private.mst_share_credentials_v1 c
    where c.group_id=g.id and c.mst=a.mst)
 )),'[]'::jsonb)
 from public.autotax_share_members_v1 m
 join public.autotax_share_groups_v1 g on g.id=m.group_id
 join public.addon_mst_assignments a
   on a.user_id=g.owner_id and a.mst=any(m.shared_msts) and a.mst_allowed=true
 where m.user_id=auth.uid() and m.status='active'
   and exists(select 1 from public.addon_package_lots l
    where l.user_id=g.owner_id and l.family='mst'
    and l.quantity>0 and (l.expires_at is null or l.expires_at>now()));
$function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_remove_v1(p_group uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not exists(
  select 1 from public.autotax_share_groups_v1 where id=p_group and owner_id=auth.uid())
 then raise exception 'not_share_owner';end if;
 delete from public.autotax_share_members_v1 where group_id=p_group and user_id=p_user;
 return found;
end $function$
;

CREATE OR REPLACE FUNCTION public.autotax_share_set_msts_v1(p_group uuid, p_user uuid, p_msts text[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();v_mst text;v_count integer;v_capacity integer;v_allowed text[];
begin
 if u is null then raise exception 'authentication_required';end if;
 if not exists(select 1 from public.autotax_share_groups_v1 where id=p_group and owner_id=u)
 then raise exception 'not_share_owner';end if;
 v_capacity:=public.autotax_share_capacity_v1();
 if v_capacity<1 then raise exception 'mst_package_required';end if;
 if coalesce(cardinality(p_msts),0)>200 then raise exception 'too_many_msts';end if;
 select coalesce(array_agg(distinct value),array[]::text[]) into v_allowed
 from unnest(coalesce(p_msts,array[]::text[])) value;
 foreach v_mst in array v_allowed loop
  if v_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' or not exists(
   select 1 from public.addon_mst_assignments a
   where a.user_id=u and a.mst=v_mst and a.mst_allowed=true)
  then raise exception 'mst_not_authorized_by_owner';end if;
 end loop;
 select count(*) into v_count
 from public.addon_mst_assignments a where a.user_id=u and a.mst_allowed=true;
 if v_count>v_capacity then raise exception 'mst_capacity_reached';end if;
 update public.autotax_share_members_v1
 set shared_msts=v_allowed
 where group_id=p_group and user_id=p_user;
 return found;
end $function$
;

do $$
declare fn record;
begin
 for fn in select p.oid::regprocedure as signature from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname like 'autotax_share_%_v1' loop
  execute format('revoke all on function %s from public,anon',fn.signature);
  execute format('grant execute on function %s to authenticated',fn.signature);
 end loop;
end $$;
