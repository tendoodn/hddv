CREATE OR REPLACE FUNCTION autotax_chat_private.autotax_chat_v1(p_action text, p_peer text DEFAULT NULL::text, p_body text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid:=auth.uid(); v uuid; lo uuid; hi uuid; peer_name text;
 rel autotax_private.chat_friendships_v1%rowtype; message_id uuid;
begin
 if u is null then raise exception 'authentication_required'; end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('peer',n.username,'display_name',coalesce(nullif(left(btrim(au.raw_user_meta_data->>'full_name'),100),''),nullif(left(btrim(au.raw_user_meta_data->>'display_name'),100),''),n.username),'avatar',case when length(au.raw_user_meta_data->>'avatar_data_url')<65000 and (au.raw_user_meta_data->>'avatar_data_url') ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' then au.raw_user_meta_data->>'avatar_data_url' else null end,'status',f.status,'incoming',f.requested_by<>u) order by f.updated_at desc)
   from autotax_private.chat_friendships_v1 f join autotax_private.account_usernames_v130 n on n.user_id=case when f.user_low=u then f.user_high else f.user_low end
   join auth.users au on au.id=n.user_id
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
   from (select * from autotax_private.chat_messages_v1 x where ((x.sender=u and x.recipient=v) or (x.sender=v and x.recipient=u)) and x.created_at>now()-interval '7 days' order by x.created_at desc,x.id desc limit 100) m),'[]'::jsonb);
 end if;
 if p_body is null or char_length(btrim(p_body)) not between 1 and 4000 then raise exception 'invalid_message'; end if;
 if (select count(*) from autotax_private.chat_messages_v1 m where m.sender=u and m.created_at>now()-interval '1 minute')>=30 then raise exception 'message_rate_limit'; end if;
 insert into autotax_private.chat_messages_v1(sender,recipient,body) values(u,v,btrim(p_body)) returning id into message_id;
 return jsonb_build_object('id',message_id);
end $function$;
create index if not exists chat_messages_created_at_v1 on autotax_private.chat_messages_v1(created_at);
select cron.schedule('autotax-chat-retention-v1','*/10 * * * *',$job$delete from autotax_private.chat_messages_v1 where created_at <= now()-interval '7 days'$job$);
