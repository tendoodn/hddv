-- HSTP qzqpsnbdyyginlplhacd only. Apply after 003_tp_hardening.sql.
begin;

alter table public.tp_records
  add column collector_id uuid references auth.users(id),
  add column handed_amount bigint not null default 0,
  add constraint tp_handed_amount_valid check (
    handed_amount between 0 and paid_amount and (collector_id is not null or handed_amount = 0)
  );

create index tp_records_group_collector_idx
  on public.tp_records(group_id, collector_id) where collector_id is not null;

create function tp_private.guard_collection_fields()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
  if not tp_private.is_leader() then
    if tg_op = 'INSERT' then
      if new.collector_id is not null or new.handed_amount <> 0 then
        raise exception 'Only a team leader can assign collections or enter handed amounts' using errcode = '42501';
      end if;
      new.collector_id := actor;
    elsif new.collector_id is distinct from old.collector_id
       or new.handed_amount is distinct from old.handed_amount then
      raise exception 'Only a team leader can change collection fields' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.collector_id is not null and old.paid_amount > 0
      and new.collector_id is distinct from old.collector_id then
      raise exception 'A collection with recorded payments cannot be reassigned' using errcode = '23514';
    end if;
    if new.collector_id is not distinct from old.collector_id then return new; end if;
  end if;

  if new.collector_id is not null then
    perform 1 from public.tp_members m
    where m.user_id = new.collector_id and m.group_id = new.group_id
      and m.role = 'collaborator'
    for key share;
    if not found then
      raise exception 'Select a collaborator from your team' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function tp_private.guard_collection_fields() from public, anon, authenticated;
create trigger tp_record_collection_guard before insert or update on public.tp_records
  for each row execute function tp_private.guard_collection_fields();

-- The restricted aggregate allows an assignee to see their own financial totals
-- without exposing client names, CCCD numbers or attachments from another author's records.
create function tp_private.collection_summary()
returns table (collector_id uuid, collector_email text, remaining_to_collect text,
  collected text, handed text, remaining_to_hand text)
language sql stable security definer set search_path = ''
as $$
  select r.collector_id, collector.email,
    sum(r.amount - r.paid_amount)::text,
    sum(r.paid_amount)::text,
    sum(r.handed_amount)::text,
    sum(r.paid_amount - r.handed_amount)::text
  from public.tp_members as actor
  join public.tp_records r on r.group_id = actor.group_id
  left join public.tp_members collector
    on collector.user_id = r.collector_id and collector.group_id = r.group_id
  where actor.user_id = (select auth.uid()) and r.collector_id is not null
    and (actor.role = 'leader' or r.collector_id = actor.user_id)
  group by r.collector_id, collector.email
  order by collector.email nulls last, r.collector_id;
$$;

create function public.tp_collection_summary()
returns table (collector_id uuid, collector_email text, remaining_to_collect text,
  collected text, handed text, remaining_to_hand text)
language sql stable security invoker set search_path = ''
as $$
  select * from tp_private.collection_summary();
$$;

revoke all on function tp_private.collection_summary() from public, anon;
revoke all on function public.tp_collection_summary() from public, anon;
grant execute on function tp_private.collection_summary() to authenticated;
grant execute on function public.tp_collection_summary() to authenticated;

commit;
