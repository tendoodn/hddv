-- TP Office only. Preserve existing records and group isolation.
create table tp_private.tp_money_ops (
 id uuid primary key,
 group_id uuid not null references public.tp_groups(id),
 record_id uuid,
 collector_id uuid,
 requested_by uuid not null,
 applied_by uuid,
 kind text not null check(kind in ('payment','handover')),
 amount bigint not null check(amount between 1 and 9007199254740991),
 status text not null check(status in ('pending','posted','rejected')),
 created_at timestamptz not null default now(),
 applied_at timestamptz
);
create index tp_money_ops_group_idx on tp_private.tp_money_ops(group_id,created_at desc);
alter table tp_private.tp_money_ops enable row level security;
revoke all on tp_private.tp_money_ops from public,anon,authenticated;
-- Exact per-row, transaction-bound permit, inaccessible to clients. Removed after each update.
create table tp_private.tp_money_permits (
 tx bigint not null, record_id uuid not null, actor uuid not null,
 old_paid bigint not null,new_paid bigint not null,old_handed bigint not null,new_handed bigint not null,
 primary key(tx,record_id)
);
alter table tp_private.tp_money_permits enable row level security;
revoke all on tp_private.tp_money_permits from public,anon,authenticated;
create function tp_private.money_write_allowed(p_old public.tp_records,p_new public.tp_records)
returns boolean language sql volatile security definer set search_path=''
as $$
 select (to_jsonb(p_old)-array['paid_amount','handed_amount','updated_at']) =
        (to_jsonb(p_new)-array['paid_amount','handed_amount','updated_at'])
 and exists(select 1 from tp_private.tp_money_permits p where p.tx=pg_catalog.txid_current()
  and p.actor=auth.uid() and p.record_id=p_old.id and p.old_paid=p_old.paid_amount
  and p.new_paid=p_new.paid_amount and p.old_handed=p_old.handed_amount and p.new_handed=p_new.handed_amount)
$$;
revoke all on function tp_private.money_write_allowed(public.tp_records,public.tp_records) from public,anon,authenticated;
create or replace function tp_private.record_guard()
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
    if old.paid_amount>0 then raise exception 'Hồ sơ đã thu tiền; không thể xóa để bảo toàn công nợ.' using errcode='23514'; end if;
    if not v_is_leader and not (old.created_by=v_uid and old.status='pending') then
      raise exception 'Record is locked after connection';
    end if;
    return old;
  end if;

  if tg_op='UPDATE' then
    if tp_private.money_write_allowed(old,new) then
      new.updated_at:=now(); return new;
    end if;
    if new.paid_amount is distinct from old.paid_amount or new.handed_amount is distinct from old.handed_amount then
      raise exception 'Use the payment or handover function' using errcode='42501';
    end if;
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
create or replace function tp_private.guard_collection_fields()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
  if tg_op='UPDATE' then
    if tp_private.money_write_allowed(old,new) then return new; end if;
  end if;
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
    if old.paid_amount > 0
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
create function tp_private.write_money(p_record public.tp_records,p_paid bigint,p_handed bigint)
returns void language plpgsql security definer set search_path=''
as $$
begin
 insert into tp_private.tp_money_permits values(pg_catalog.txid_current(),p_record.id,auth.uid(),p_record.paid_amount,p_paid,p_record.handed_amount,p_handed);
 update public.tp_records set paid_amount=p_paid,handed_amount=p_handed where id=p_record.id;
 delete from tp_private.tp_money_permits where tx=pg_catalog.txid_current() and record_id=p_record.id;
end $$;
revoke all on function tp_private.write_money(public.tp_records,bigint,bigint) from public,anon,authenticated;
create function public.tp_record_payment(p_operation uuid,p_record uuid,p_amount bigint)
returns void language plpgsql security definer set search_path=''
as $$
declare actor public.tp_members%rowtype; r public.tp_records%rowtype; prior tp_private.tp_money_ops%rowtype;
begin
 select * into actor from public.tp_members where user_id=auth.uid() for key share;
 if not found then raise exception 'Member only' using errcode='42501'; end if;
 if p_operation is null or p_amount is null or p_amount not between 1 and 9007199254740991 then raise exception 'Invalid payment amount'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor.group_id::text,7281));
 select * into prior from tp_private.tp_money_ops where id=p_operation;
 if found then
  if prior.group_id=actor.group_id and prior.requested_by=actor.user_id and prior.kind='payment' and prior.record_id=p_record and prior.amount=p_amount then return; end if;
  raise exception 'Operation identifier already used';
 end if;
 select * into r from public.tp_records where id=p_record and group_id=actor.group_id for update;
 if not found or (actor.role<>'leader' and (r.collector_id is distinct from actor.user_id or r.created_by is distinct from actor.user_id)) then raise exception 'Payment not permitted' using errcode='42501'; end if;
 if p_amount>r.amount-r.paid_amount then raise exception 'Số tiền vượt công nợ còn lại'; end if;
 insert into tp_private.tp_money_ops(id,group_id,record_id,collector_id,requested_by,applied_by,kind,amount,status,applied_at)
 values(p_operation,actor.group_id,r.id,r.collector_id,actor.user_id,actor.user_id,'payment',p_amount,'posted',now());
 perform tp_private.write_money(r,r.paid_amount+p_amount,r.handed_amount);
end $$;
create function tp_private.post_handover(p_operation uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare o tp_private.tp_money_ops%rowtype; r public.tp_records%rowtype; left_amount bigint; portion bigint;
begin
 select * into strict o from tp_private.tp_money_ops where id=p_operation for update;
 if o.kind<>'handover' or o.status<>'pending' or not exists(select 1 from public.tp_members m where m.user_id=auth.uid() and m.group_id=o.group_id and m.role='leader') then raise exception 'Leader only' using errcode='42501'; end if;
 left_amount:=o.amount;
 for r in select * from public.tp_records where group_id=o.group_id and collector_id=o.collector_id and paid_amount>handed_amount order by created_at,id for update loop
  portion:=least(left_amount,r.paid_amount-r.handed_amount);
  perform tp_private.write_money(r,r.paid_amount,r.handed_amount+portion);
  left_amount:=left_amount-portion; exit when left_amount=0;
 end loop;
 if left_amount<>0 then raise exception 'Số tiền vượt khoản còn phải bàn giao'; end if;
 update tp_private.tp_money_ops set status='posted',applied_by=auth.uid(),applied_at=now() where id=o.id;
end $$;
revoke all on function tp_private.post_handover(uuid) from public,anon,authenticated;
create function public.tp_request_handover(p_operation uuid,p_collector uuid,p_amount bigint)
returns void language plpgsql security definer set search_path=''
as $$
declare actor public.tp_members%rowtype; prior tp_private.tp_money_ops%rowtype; available numeric; reserved numeric;
begin
 select * into actor from public.tp_members where user_id=auth.uid() for key share;
 if not found or (actor.role<>'leader' and p_collector is distinct from actor.user_id) then raise exception 'Not authorized' using errcode='42501'; end if;
 if p_operation is null or p_collector is null or p_amount is null or p_amount not between 1 and 9007199254740991 then raise exception 'Invalid handover amount'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor.group_id::text,7281));
 select * into prior from tp_private.tp_money_ops where id=p_operation;
 if found then
  if prior.group_id=actor.group_id and prior.requested_by=actor.user_id and prior.kind='handover' and prior.collector_id=p_collector and prior.amount=p_amount then return; end if;
  raise exception 'Operation identifier already used';
 end if;
 select coalesce(sum(paid_amount-handed_amount),0) into available from public.tp_records where group_id=actor.group_id and collector_id=p_collector;
 select coalesce(sum(amount),0) into reserved from tp_private.tp_money_ops where group_id=actor.group_id and collector_id=p_collector and kind='handover' and status='pending';
 if p_amount>available-reserved then raise exception 'Số tiền vượt khoản còn có thể bàn giao'; end if;
 insert into tp_private.tp_money_ops(id,group_id,collector_id,requested_by,kind,amount,status)
 values(p_operation,actor.group_id,p_collector,actor.user_id,'handover',p_amount,'pending');
 if actor.role='leader' then perform tp_private.post_handover(p_operation); end if;
end $$;
create function public.tp_decide_handover(p_operation uuid,p_accept boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare actor public.tp_members%rowtype; o tp_private.tp_money_ops%rowtype;
begin
 select * into actor from public.tp_members where user_id=auth.uid() and role='leader' for key share;
 if not found then raise exception 'Leader only' using errcode='42501'; end if;
 if p_accept is null then raise exception 'Invalid decision'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor.group_id::text,7281));
 select * into o from tp_private.tp_money_ops where id=p_operation and group_id=actor.group_id and kind='handover' for update;
 if not found then raise exception 'Handover not found' using errcode='42501'; end if;
 if o.status<>'pending' then
  if (p_accept and o.status='posted') or (not p_accept and o.status='rejected') then return; end if;
  raise exception 'Handover already processed';
 end if;
 if p_accept then perform tp_private.post_handover(o.id);
 else update tp_private.tp_money_ops set status='rejected',applied_by=actor.user_id,applied_at=now() where id=o.id; end if;
end $$;
create function public.tp_handover_history()
returns table(id uuid,collector_id uuid,collector_email text,amount text,status text,created_at timestamptz)
language sql stable security definer set search_path=''
as $$
 select o.id,o.collector_id,coalesce(m.email,'CTV đã rời nhóm'),o.amount::text,o.status,o.created_at
 from public.tp_members a join tp_private.tp_money_ops o on o.group_id=a.group_id
 left join public.tp_members m on m.user_id=o.collector_id and m.group_id=o.group_id
 where a.user_id=auth.uid() and o.kind='handover' and (a.role='leader' or o.collector_id=a.user_id)
 order by (o.status='pending') desc,o.created_at desc,o.id limit 500
$$;
create function public.tp_handover_available()
returns table(collector_id uuid,pending text,available text)
language sql stable security definer set search_path=''
as $$
 select r.collector_id,coalesce(p.amount,0)::text,greatest(0,sum(r.paid_amount-r.handed_amount)-coalesce(p.amount,0))::text
 from public.tp_members a join public.tp_records r on r.group_id=a.group_id
 left join (select o.group_id,o.collector_id,sum(o.amount) amount from tp_private.tp_money_ops o where o.kind='handover' and o.status='pending' group by o.group_id,o.collector_id) p on p.group_id=r.group_id and p.collector_id=r.collector_id
 where a.user_id=auth.uid() and r.collector_id is not null and (a.role='leader' or r.collector_id=a.user_id)
 group by r.collector_id,p.amount
$$;
revoke all on function public.tp_record_payment(uuid,uuid,bigint),public.tp_request_handover(uuid,uuid,bigint),public.tp_decide_handover(uuid,boolean),public.tp_handover_history(),public.tp_handover_available() from public,anon,authenticated;
grant execute on function public.tp_record_payment(uuid,uuid,bigint),public.tp_request_handover(uuid,uuid,bigint),public.tp_decide_handover(uuid,boolean),public.tp_handover_history(),public.tp_handover_available() to authenticated;
