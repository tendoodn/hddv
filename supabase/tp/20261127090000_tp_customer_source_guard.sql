-- TP Office only, after optional identifiers migration. No legacy records deleted or rewritten.
-- tp_records stores package registrations. A new customer cannot reuse an existing identifier.
-- Additional packages must explicitly reference a readable prior customer record.
begin;
alter table public.tp_records add column if not exists customer_source_id uuid;
-- No cascading foreign key: deleting a package must not delete subsequent registrations.
create or replace function tp_private.tp_customer_source_guard()
returns trigger language plpgsql security definer set search_path='' as $$
declare src public.tp_records%rowtype; uid uuid:=auth.uid(); leader boolean;
begin
 if tg_op='UPDATE' then
   if new.customer_source_id is distinct from old.customer_source_id then
     raise exception 'Không được đổi hồ sơ gốc' using errcode='23514';
   end if;
   if new.mst is not distinct from old.mst and new.cccd is not distinct from old.cccd then return new; end if;
 end if;
 if uid is null or new.group_id is distinct from tp_private.my_group_id() then
   raise exception 'Không có quyền' using errcode='42501';
 end if;
 leader:=tp_private.is_leader();
 -- Serialize identity writes within the group, including concurrent first registrations.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.group_id::text,0));
 if tg_op='UPDATE' then
   if old.customer_source_id is not null or exists(
     select 1 from public.tp_records r where r.group_id=old.group_id and r.id<>old.id and
       (r.customer_source_id=old.id or r.cccd in(old.cccd,old.mst) or r.mst in(old.cccd,old.mst))
   ) then raise exception 'Mã định danh đã có gói liên quan; cần trưởng nhóm đối chiếu hồ sơ' using errcode='23505'; end if;
 end if;
 if tg_op='INSERT' and new.customer_source_id is not null then
   select * into src from public.tp_records r where r.id=new.customer_source_id and r.group_id=new.group_id;
   if not found or (not leader and src.created_by is distinct from uid)
      or new.cccd is distinct from src.cccd or new.mst is distinct from src.mst then
     raise exception 'Hồ sơ gốc không hợp lệ hoặc không thuộc quyền xem' using errcode='42501';
   end if;
 elsif exists(select 1 from public.tp_records r where r.group_id=new.group_id and r.id<>new.id
     and (r.cccd in(new.cccd,new.mst) or r.mst in(new.cccd,new.mst))) then
   raise exception 'Khách hàng đã có hồ sơ. Hãy chọn hồ sơ gốc.' using errcode='23505';
 end if;
 return new;
end;
$$;
revoke all on function tp_private.tp_customer_source_guard() from public,anon,authenticated;
drop trigger if exists tp_customer_source_guard on public.tp_records;
create trigger tp_customer_source_guard before insert or update of cccd,mst,customer_source_id
 on public.tp_records for each row execute function tp_private.tp_customer_source_guard();
commit;
