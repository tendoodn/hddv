-- Disposable empty local DB ONLY. Synthetic schemas and roles, no real records.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create schema autotax_cloud_private;
create table auth.users(id uuid primary key,raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create table public.addon_orders(id uuid primary key,user_id uuid,package_code text,amount_vnd bigint,currency text,package_quantity_snapshot integer,package_validity_days_snapshot integer,mst_purchase_mode text,coupon_code text,status text);
create table autotax_cloud_private.checkout_scope(order_id uuid primary key);
create table public.autotax_tendoo_orders_v125(id uuid primary key,user_id uuid,package_code text,amount_vnd integer,currency text,coupon_code text,status text);
create table public.autotax_tendoo_entitlements_v125(id uuid primary key,user_id uuid,mst text,package_code text,status text,issued_by text);
create table public.autotax_tendoo_coupon_redemptions_v127(entitlement_id uuid primary key,user_id uuid,mst text,package_code text,coupon_code text,original_amount_vnd integer,discount_amount_vnd integer);
