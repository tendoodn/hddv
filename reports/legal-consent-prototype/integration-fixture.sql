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
create table public.autotax_discount_coupons_v119(code text primary key,active boolean,valid_from timestamptz,valid_until timestamptz,discount_type text,discount_value bigint);
create table public.addon_usage_modes(user_id uuid,mode text);
create table public.addon_mst_assignments(user_id uuid,mst text);
create function public.autotax_cloud_personal_allowed_v1(p_mst text) returns boolean language sql stable as $$
 select exists(select 1 from public.addon_mst_assignments where user_id=auth.uid() and mst=p_mst)
$$;
create function public.fixture_amount(p_amount bigint,p_coupon text) returns bigint language sql as $$
 select greatest(0,p_amount-coalesce((select case when discount_type='percent' then floor(p_amount::numeric*discount_value/100)::bigint else discount_value end from public.autotax_discount_coupons_v119 where code=p_coupon),0))
$$;
create function public.autotax_create_package_order_v200(p_pkg text,p_coupon text,p_replace uuid,p_mode text) returns jsonb
language plpgsql as $$
declare p public.addon_package_catalog%rowtype; v_id uuid:=gen_random_uuid(); a bigint;
begin
 select * into p from public.addon_package_catalog where code=p_pkg;
 a:=public.fixture_amount(p.price_vnd,p_coupon);
 if p_replace is not null then
  update public.addon_orders set status='cancelled' where id=p_replace and user_id=auth.uid() and status='pending';
  if not found then raise exception 'old_order_not_replaceable';end if;
 end if;
 insert into public.addon_orders(id,user_id,package_code,amount_vnd,currency,package_quantity_snapshot,package_validity_days_snapshot,mst_purchase_mode,coupon_code,status)
 values(v_id,auth.uid(),p_pkg,a,'VND',p.quantity,p.validity_days,p_mode,p_coupon,case when a=0 then 'paid' else 'pending' end);
 return jsonb_build_object('success',true,'order_id',v_id,'amount_vnd',a,'auto_activated',a=0);
end $$;
create function public.autotax_create_cloud_order_v1(p_pkg text,p_mst text) returns jsonb language plpgsql as $$
declare v_id uuid; p public.addon_package_catalog%rowtype;
begin
 select o.id into v_id from public.addon_orders o join autotax_cloud_private.checkout_scope s on s.order_id=o.id
 where o.user_id=auth.uid() and s.mst=p_mst and o.status='pending' and o.qr_expires_at>now() limit 1;
 if not found then
  v_id:=gen_random_uuid();select * into p from public.addon_package_catalog where code=p_pkg;
  insert into public.addon_orders(id,user_id,package_code,amount_vnd,currency,package_quantity_snapshot,package_validity_days_snapshot,mst_purchase_mode,coupon_code,status)
  values(v_id,auth.uid(),p_pkg,p.price_vnd,'VND',p.quantity,p.validity_days,'capacity',null,'pending');
  insert into autotax_cloud_private.checkout_scope(order_id,mst) values(v_id,p_mst);
 end if;
 return jsonb_build_object('success',true,'order_id',v_id);
end $$;
create function public.autotax_tendoo_checkout_v127(p_mst text,p_coupon text,p_replace uuid) returns jsonb language plpgsql as $$
declare a bigint; original bigint; v_id uuid:=gen_random_uuid();
begin
 select price_vnd into original from public.autotax_tendoo_plans_v125 where code='TENDOO365';
 a:=public.fixture_amount(original,p_coupon);
 if p_replace is not null then
  update public.autotax_tendoo_orders_v125 set status='cancelled' where id=p_replace and user_id=auth.uid() and mst=p_mst and status='pending';
  if not found then raise exception 'old_order_not_replaceable';end if;
 end if;
 if a=0 then
  insert into public.autotax_tendoo_entitlements_v125 values(v_id,auth.uid(),p_mst,'TENDOO365','active','coupon');
  insert into public.autotax_tendoo_coupon_redemptions_v127 values(v_id,auth.uid(),p_mst,'TENDOO365',p_coupon,original,original);
  return jsonb_build_object('success',true,'auto_activated',true,'entitlement_id',v_id,'amount_vnd',0,'mst',p_mst);
 end if;
 insert into public.autotax_tendoo_orders_v125(id,user_id,package_code,amount_vnd,currency,coupon_code,status,mst) values(v_id,auth.uid(),'TENDOO365',a,'VND',p_coupon,'pending',p_mst);
 return jsonb_build_object('success',true,'order_id',v_id,'amount_vnd',a,'mst',p_mst);
end $$;
create function public.autotax_tendoo_checkout_v126(p_mst text) returns jsonb language sql as $$
 select public.autotax_tendoo_checkout_v127(p_mst,null,null)
$$;
