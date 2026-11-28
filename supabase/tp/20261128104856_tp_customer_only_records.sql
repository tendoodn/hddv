-- HSTP only. A customer root may exist before any package purchase.
-- Existing RLS and record/source guards remain in effect.
alter table public.tp_records alter column product drop not null;
alter table public.tp_records add constraint tp_customer_only_without_contract check (
 product is not null or (
 duration_years is null and invoice_quantity is null and amount=0 and paid_amount=0 and handed_amount=0
 and status='pending' and connected_at is null and connected_by is null and customer_source_id is null
 )
);
