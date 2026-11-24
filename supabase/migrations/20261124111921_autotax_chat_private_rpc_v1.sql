create schema if not exists autotax_chat_private;
revoke all on schema autotax_chat_private from public,anon,authenticated;
grant usage on schema autotax_chat_private to authenticated;
alter function public.autotax_chat_v1(text,text,text) set schema autotax_chat_private;
revoke all on function autotax_chat_private.autotax_chat_v1(text,text,text) from public,anon,authenticated;
grant execute on function autotax_chat_private.autotax_chat_v1(text,text,text) to authenticated;
create function public.autotax_chat_v1(p_action text,p_peer text default null,p_body text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select autotax_chat_private.autotax_chat_v1(p_action,p_peer,p_body);
$$;
revoke all on function public.autotax_chat_v1(text,text,text) from public,anon,authenticated;
grant execute on function public.autotax_chat_v1(text,text,text) to authenticated;