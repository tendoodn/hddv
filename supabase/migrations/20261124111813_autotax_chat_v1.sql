
create table if not exists autotax_private.chat_friendships_v1(
 user_low uuid not null references auth.users(id) on delete cascade,
 user_high uuid not null references auth.users(id) on delete cascade,
 requested_by uuid not null references auth.users(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted','declined','removed')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key(user_low,user_high),
 check(user_low<user_high),check(requested_by in (user_low,user_high))
);
create index if not exists chat_friendships_high_v1 on autotax_private.chat_friendships_v1(user_high);
create index if not exists chat_friendships_requester_v1 on autotax_private.chat_friendships_v1(requested_by,created_at);
create table if not exists autotax_private.chat_messages_v1(
 id uuid primary key default gen_random_uuid(),
 sender uuid not null references auth.users(id) on delete cascade,
 recipient uuid not null references auth.users(id) on delete cascade,
 body text not null check(char_length(btrim(body)) between 1 and 4000),
 created_at timestamptz not null default now(),
 check(sender<>recipient)
);
create index if not exists chat_messages_pair_v1 on autotax_private.chat_messages_v1(sender,recipient,created_at desc);
alter table autotax_private.chat_friendships_v1 enable row level security;
alter table autotax_private.chat_messages_v1 enable row level security;
revoke all on autotax_private.chat_friendships_v1,autotax_private.chat_messages_v1 from public,anon,authenticated;
create or replace function public.autotax_chat_v1(p_action text,p_peer text default null,p_body text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); v uuid; lo uuid; hi uuid; peer_name text;
 rel autotax_private.chat_friendships_v1%rowtype; message_id uuid;
begin
 if u is null then raise exception 'authentication_required'; end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('peer',n.username,'status',f.status,'incoming',f.requested_by<>u) order by f.updated_at desc)
   from autotax_private.chat_friendships_v1 f join autotax_private.account_usernames_v130 n on n.user_id=case when f.user_low=u then f.user_high else f.user_low end
   where (f.user_low=u or f.user_high=u) and f.status in ('pending','accepted')),'[]'::jsonb);
 end if;
 if p_action is null or p_action not in ('find','request','accept','decline','remove','history','send') then raise exception 'invalid_action'; end if;
 peer_name:=lower(btrim(coalesce(p_peer,'')));
 if peer_name !~ '^[a-z][a-z0-9]{3,31}$' then raise exception 'invalid_username'; end if;
 select n.user_id into v from autotax_private.account_usernames_v130 n where n.username=peer_name;
 if v is null or v=u then raise exception 'username_not_found'; end if;
 lo:=least(u,v);hi:=greatest(u,v);
 if p_action='find' then
  select * into rel from autotax_private.chat_friendships_v1 f where f.user_low=lo and f.user_high=hi;
  return jsonb_build_object('peer',peer_name,'status',coalesce(rel.status,'none'),'incoming',coalesce(rel.requested_by<>u,false));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,42497));
 select * into rel from autotax_private.chat_friendships_v1 f where f.user_low=lo and f.user_high=hi for update;
 if p_action='request' then
  if rel.status is not null then raise exception 'friendship_already_exists'; end if;
  if (select count(*) from autotax_private.chat_friendships_v1 f where f.requested_by=u and f.created_at>now()-interval '24 hours')>=20 then raise exception 'friend_request_rate_limit'; end if;
  insert into autotax_private.chat_friendships_v1(user_low,user_high,requested_by) values(lo,hi,u);
  return jsonb_build_object('status','pending');
 elsif p_action in ('accept','decline') then
  if rel.status is distinct from 'pending' or rel.requested_by=u then raise exception 'incoming_request_required'; end if;
  update autotax_private.chat_friendships_v1 f set status=case when p_action='accept' then 'accepted' else 'declined' end,updated_at=now() where f.user_low=lo and f.user_high=hi;
  return jsonb_build_object('status',case when p_action='accept' then 'accepted' else 'declined' end);
 elsif p_action='remove' then
  if rel.status is null or rel.status not in ('pending','accepted') then raise exception 'friendship_not_found'; end if;
  update autotax_private.chat_friendships_v1 f set status='removed',updated_at=now() where f.user_low=lo and f.user_high=hi;
  return jsonb_build_object('status','removed');
 end if;
 if rel.status is distinct from 'accepted' then raise exception 'friendship_required'; end if;
 if p_action='history' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'mine',m.sender=u,'body',m.body,'created_at',m.created_at) order by m.created_at,m.id)
   from (select * from autotax_private.chat_messages_v1 x where (x.sender=u and x.recipient=v) or (x.sender=v and x.recipient=u) order by x.created_at desc,x.id desc limit 100) m),'[]'::jsonb);
 end if;
 if p_body is null or char_length(btrim(p_body)) not between 1 and 4000 then raise exception 'invalid_message'; end if;
 if (select count(*) from autotax_private.chat_messages_v1 m where m.sender=u and m.created_at>now()-interval '1 minute')>=30 then raise exception 'message_rate_limit'; end if;
 insert into autotax_private.chat_messages_v1(sender,recipient,body) values(u,v,btrim(p_body)) returning id into message_id;
 return jsonb_build_object('id',message_id);
end $$;
revoke all on function public.autotax_chat_v1(text,text,text) from public,anon,authenticated;
grant execute on function public.autotax_chat_v1(text,text,text) to authenticated;
