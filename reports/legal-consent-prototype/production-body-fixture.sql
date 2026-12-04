-- Synthetic checkout adapters: these are NOT production RPC definitions.
-- Run after setup.sql in an empty disposable database. No real identities/orders.
create table auth.sessions(id uuid primary key,user_id uuid not null);
create function auth.jwt() returns jsonb language sql stable as $$
 select jsonb_build_object('session_id',nullif(current_setting('test.sid',true),''))
$$;
alter table public.addon_orders add column created_at timestamptz not null default clock_timestamp(),
 add column qr_expires_at timestamptz default (clock_timestamp()+interval '10 minutes');
alter table autotax_cloud_private.checkout_scope add column mst text;
alter table public.autotax_tendoo_orders_v125 add column mst text;
create table public.addon_package_catalog(code text primary key,family text,price_vnd bigint,quantity int,validity_days int,active boolean,archived_at timestamptz);
create table public.autotax_tendoo_plans_v125(code text primary key,price_vnd int,validity_days int,feature text,active boolean);
create table public.autotax_discount_coupons_v119(code text primary key,active boolean,valid_from timestamptz,valid_until timestamptz,discount_type text,discount_value bigint,max_redemptions integer);
create table public.addon_usage_modes(user_id uuid,mode text);
create table public.addon_mst_assignments(user_id uuid,mst text);
create function public.autotax_cloud_personal_allowed_v1(p_mst text) returns boolean language sql stable as $$
 select exists(select 1 from public.addon_mst_assignments where user_id=auth.uid() and mst=p_mst)
$$;

-- Fixture-only synthetic tables/columns. No copied production records, ACLs or triggers.
create schema autotax_private;
alter table public.addon_orders alter column id set default gen_random_uuid(), alter column mst_purchase_mode set default 'capacity',
 add column payment_reference text unique, add column payment_provider text, add column paid_at timestamptz,
 add column original_amount_vnd bigint, add column discount_amount_vnd bigint, add column sepay_bank_sha256 text;
alter table public.autotax_tendoo_orders_v125 alter column id set default gen_random_uuid(),
 add column payment_reference text unique, add column provider text, add column expected_bank_sha256 text,
 add column qr_expires_at timestamptz, add column original_amount_vnd int, add column discount_amount_vnd int;
alter table public.autotax_tendoo_entitlements_v125 alter column id set default gen_random_uuid(),
 add column starts_at timestamptz, add column ends_at timestamptz, add column paid_order_id uuid;
alter table public.autotax_tendoo_coupon_redemptions_v127 drop constraint autotax_tendoo_coupon_redemptions_v127_pkey,
 alter column entitlement_id drop not null, alter column package_code set default 'TENDOO365',
 add column id uuid primary key default gen_random_uuid(), add unique(user_id,mst,coupon_code);
create table public.addon_package_lots(id uuid primary key default gen_random_uuid(),user_id uuid,package_code text,family text,quantity int,remaining int,price_snapshot bigint,starts_at timestamptz,expires_at timestamptz,order_id uuid,grant_kind text);
create table public.autotax_combo_catalog_v118(package_code text);
create table public.autotax_combo_lot_links_v118(primary_lot_id uuid);
create table public.addon_audit_logs(actor_id uuid,target_user_id uuid,action text,details jsonb);
create table autotax_private.sepay_channel_v200(id int primary key,enabled boolean,bank_code text,account_number text,account_name text);
create table autotax_private.sepay_activation_gate_v201(id int primary key,edge_hmac_config_verified boolean,sepay_provider_webhook_verified boolean,end_to_end_review_complete boolean);
create table autotax_cloud_private.checkout_config(id int primary key,enabled boolean);
create table autotax_cloud_private.paid_entitlements(user_id uuid,mst text,active boolean);
insert into autotax_private.sepay_channel_v200 values(1,true,'TEST','0000000000','SYNTHETIC ONLY');
insert into autotax_private.sepay_activation_gate_v201 values(1,true,true,true);
insert into autotax_cloud_private.checkout_config values(1,true);
