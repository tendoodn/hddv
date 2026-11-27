-- TP Office only (qzqpsnbdyyginlplhacd). Apply before deploying the matching UI.
-- Existing per-record RLS, ownership and storage policies remain unchanged.
begin;
alter table public.tp_records alter column mst drop not null;
alter table public.tp_records alter column cccd drop not null;
alter table public.tp_records add constraint tp_records_customer_identifier_required
 check (mst is not null or cccd is not null);
create index if not exists tp_records_group_cccd_idx on public.tp_records(group_id,cccd) where cccd is not null;
commit;
