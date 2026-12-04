-- Read-only pg_get_functiondef snapshots; never deploy as migration. Adapt to disposable namespace before execution.
-- autotax_create_cloud_order_v1 md5=7e0d1c52927341f05f82cd55df30e091
CREATE OR REPLACE FUNCTION public.autotax_create_cloud_order_v1(p_package_code text, p_mst text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 subject uuid:=auth.uid();
 channel autotax_private.sepay_channel_v200%rowtype;
 plan public.addon_package_catalog%rowtype;
 checkout public.addon_orders%rowtype;
 reference text;
 bank_hash text;
BEGIN
 IF subject IS NULL OR p_mst IS NULL OR p_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
  OR p_package_code IS NULL OR p_package_code NOT IN('CLOUDXML30','CLOUDXML365') THEN
  RAISE EXCEPTION 'invalid_cloud_checkout_scope';
 END IF;
 PERFORM 1 FROM autotax_cloud_private.checkout_config WHERE id=1 AND enabled FOR SHARE;
 IF NOT FOUND OR NOT EXISTS (
  SELECT FROM autotax_private.sepay_activation_gate_v201
  WHERE id=1 AND edge_hmac_config_verified AND sepay_provider_webhook_verified AND end_to_end_review_complete
 ) THEN RAISE EXCEPTION 'cloud_sale_disabled'; END IF;
 IF EXISTS (SELECT FROM autotax_cloud_private.paid_entitlements
  WHERE user_id=subject AND mst=p_mst AND NOT active) THEN
  RAISE EXCEPTION 'cloud_entitlement_disabled';
 END IF;
 IF public.autotax_cloud_personal_allowed_v1(p_mst) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'cloud_mst_not_authorized';
 END IF;

 SELECT * INTO plan FROM public.addon_package_catalog
 WHERE code=p_package_code AND family='storage' AND active=false AND archived_at IS NULL
  AND quantity=1 AND price_vnd BETWEEN 1000 AND 100000000
  AND validity_days=CASE p_package_code WHEN 'CLOUDXML30' THEN 30 ELSE 365 END FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'cloud_plan_unavailable'; END IF;
 SELECT * INTO channel FROM autotax_private.sepay_channel_v200
 WHERE id=1 AND enabled AND account_number ~ '^[0-9]{6,25}$'
  AND bank_code ~ '^[A-Z0-9]{2,16}$' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'sepay_not_configured'; END IF;
 bank_hash:=pg_catalog.encode(extensions.digest(channel.account_number,'sha256'),'hex');

 -- One open QR per account and MST. Retrying the same checkout reuses it.
 PERFORM pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('AUTOTAX_CLOUD_CHECKOUT:'||subject::text||':'||p_mst,0));
 SELECT o.* INTO checkout FROM public.addon_orders o
 JOIN autotax_cloud_private.checkout_scope s ON s.order_id=o.id
 WHERE o.user_id=subject AND s.mst=p_mst AND o.status='pending' AND o.qr_expires_at>now()
 ORDER BY o.created_at DESC LIMIT 1 FOR UPDATE OF o;
 IF FOUND THEN
  IF checkout.package_code IS DISTINCT FROM plan.code OR checkout.sepay_bank_sha256 IS DISTINCT FROM bank_hash THEN
   RAISE EXCEPTION 'cloud_checkout_already_pending';
  END IF;
 ELSE
  LOOP
   reference:='ADDON'||pg_catalog.upper(pg_catalog.encode(extensions.gen_random_bytes(5),'hex'));
   INSERT INTO public.addon_orders(user_id,package_code,amount_vnd,currency,status,payment_reference,
    payment_provider,package_quantity_snapshot,package_validity_days_snapshot,qr_expires_at,sepay_bank_sha256)
   VALUES(subject,plan.code,plan.price_vnd,'VND','pending',reference,'sepay',1,plan.validity_days,
    now()+interval '10 minutes',bank_hash)
   ON CONFLICT (payment_reference) DO NOTHING RETURNING * INTO checkout;
   EXIT WHEN FOUND;
  END LOOP;
  INSERT INTO autotax_cloud_private.checkout_scope(order_id,mst) VALUES(checkout.id,p_mst);
 END IF;
 RETURN pg_catalog.jsonb_build_object('success',true,'order_id',checkout.id,'mst',p_mst,
  'package_code',checkout.package_code,'validity_days',checkout.package_validity_days_snapshot,
  'payment',pg_catalog.jsonb_build_object('bank_code',channel.bank_code,'bank_account',channel.account_number,
   'account_name',channel.account_name,'amount_vnd',checkout.amount_vnd,
   'transfer_content',checkout.payment_reference,'expires_at',checkout.qr_expires_at));
END
$function$
;

-- autotax_create_package_order_v123a md5=b41b57407855c819f65475a66feecec7
CREATE OR REPLACE FUNCTION public.autotax_create_package_order_v123a(p_package_code text, p_coupon_code text DEFAULT NULL::text, p_replace_order_id uuid DEFAULT NULL::uuid, p_mst_purchase_mode text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_user uuid:=auth.uid();v_pkg public.addon_package_catalog%rowtype;
 v_coupon public.autotax_discount_coupons_v119%rowtype;
 v_code text:=nullif(pg_catalog.upper(pg_catalog.btrim(coalesce(p_coupon_code,''))),'');
 v_mode text:=coalesce(nullif(pg_catalog.btrim(coalesce(p_mst_purchase_mode,'')),''),'capacity');
 v_discount bigint:=0;v_original bigint;v_amount bigint;v_used bigint;
 v_ref text;v_order public.addon_orders%rowtype;v_old public.addon_orders%rowtype;v_end timestamptz;
 v_existing int;
begin
 if v_user is null then raise exception 'authentication_required'; end if;
 select * into v_pkg from public.addon_package_catalog p where p.code=p_package_code and p.active for share;
 if not found or v_pkg.price_vnd<=0 then raise exception 'package_unavailable';end if;
 if v_pkg.family in ('mst','storage') and coalesce(v_pkg.validity_days,0)<1 then raise exception 'mst_validity_not_configured';end if;
 if v_pkg.family='mst' then
  if v_mode not in ('capacity','duration') then raise exception 'invalid_purchase_mode';end if;
  if v_mode='duration' then
   if exists(select 1 from public.autotax_combo_catalog_v118 where package_code=v_pkg.code)
    then raise exception 'combo_duration_not_supported';end if;
   select coalesce(sum(l.quantity),0)::int into v_existing
   from public.addon_package_lots l
   where l.user_id=v_user and l.family='mst' and l.expires_at>pg_catalog.now() and l.starts_at<=pg_catalog.now()
    and not exists(select 1 from public.autotax_combo_catalog_v118 c where c.package_code=l.package_code)
    and not exists(select 1 from public.autotax_combo_lot_links_v118 link where link.primary_lot_id=l.id);
   if v_existing<1 then raise exception 'no_active_mst_to_extend';end if;
  end if;
 else
  v_mode:='capacity';
 end if;
 if v_pkg.code='DATA365' and v_code is not null then raise exception 'coupon_not_supported_for_data365';end if;

 v_original:=v_pkg.price_vnd;v_amount:=v_original;
 if v_code is not null then
  select * into v_coupon from public.autotax_discount_coupons_v119 c where c.code=v_code for update;
  if not found or not v_coupon.active or v_coupon.valid_from>pg_catalog.now() or
   (v_coupon.valid_until is not null and v_coupon.valid_until<=pg_catalog.now()) then raise exception 'coupon_invalid_or_expired';end if;
  select
   (select count(*) from public.addon_orders o where o.coupon_code=v_code
    and o.id is distinct from p_replace_order_id
    and (o.status='paid' or (o.status='pending' and o.qr_expires_at>pg_catalog.now())))
   +(select count(*) from public.autotax_tendoo_orders_v125 t where t.coupon_code=v_code
    and (t.status='paid' or (t.status='pending' and t.qr_expires_at>pg_catalog.now())))
   +(select count(*) from public.autotax_tendoo_coupon_redemptions_v127 c where c.coupon_code=v_code)
   into v_used;
  if v_coupon.max_redemptions is not null and v_used>=v_coupon.max_redemptions then raise exception 'coupon_limit_reached';end if;
  v_discount:=case when v_coupon.discount_type='percent'
   then pg_catalog.floor(v_original::numeric*v_coupon.discount_value/100)::bigint else v_coupon.discount_value end;
  if v_discount<=0 then raise exception 'coupon_amount_not_eligible';end if;
  v_amount:=v_original-v_discount;
  if v_amount<=0 then v_amount:=0; elsif v_amount<1000 then raise exception 'coupon_amount_not_eligible';end if;
 end if;

 if p_replace_order_id is not null then
  select * into v_old from public.addon_orders o where o.id=p_replace_order_id and o.user_id=v_user for update;
  if not found or v_old.status<>'pending' or v_old.qr_expires_at<=pg_catalog.now() or
   v_old.package_code is distinct from p_package_code then raise exception 'old_order_not_replaceable';end if;
  update public.addon_orders set status='cancelled' where id=p_replace_order_id;
 end if;

 loop
  v_ref:='ADDON'||pg_catalog.upper(pg_catalog.encode(extensions.gen_random_bytes(5),'hex'));
  exit when not exists(select 1 from public.addon_orders o where o.payment_reference=v_ref);
 end loop;

 insert into public.addon_orders(user_id,package_code,package_quantity_snapshot,package_validity_days_snapshot,
  amount_vnd,currency,status,payment_reference,payment_provider,qr_expires_at,paid_at,
  coupon_code,original_amount_vnd,discount_amount_vnd,mst_purchase_mode)
 values(v_user,v_pkg.code,v_pkg.quantity,v_pkg.validity_days,v_amount,'VND',
  case when v_amount=0 then 'paid' else 'pending' end,v_ref,
  case when v_amount=0 then 'coupon' else 'sepay' end,
  case when v_amount=0 then null else pg_catalog.now()+interval '10 minutes' end,
  case when v_amount=0 then pg_catalog.now() else null end,
  v_code,v_original,v_discount,v_mode) returning * into v_order;

 if v_amount=0 then
  if v_pkg.family in ('mst','storage') then v_end:=pg_catalog.now()+pg_catalog.make_interval(days=>v_pkg.validity_days); else v_end:=null;end if;
  insert into public.addon_package_lots(user_id,package_code,family,quantity,remaining,price_snapshot,starts_at,expires_at,order_id,grant_kind)
  values(v_user,v_pkg.code,v_pkg.family,v_pkg.quantity,v_pkg.quantity,0,pg_catalog.now(),v_end,v_order.id,'paid');
  insert into public.addon_audit_logs(actor_id,target_user_id,action,details)
  values(v_user,v_user,'package_coupon_auto_activated',
   pg_catalog.jsonb_build_object('order_id',v_order.id,'package_code',v_pkg.code,'coupon_code',v_code,
    'original_amount_vnd',v_original,'discount_amount_vnd',v_discount,'amount_vnd',0,
    'quantity',v_pkg.quantity,'validity_days',v_pkg.validity_days,'mst_purchase_mode',v_mode,'expires_at',v_end));
 end if;

 return pg_catalog.jsonb_build_object('success',true,'order_id',v_order.id,'package_code',v_order.package_code,
  'amount_vnd',v_order.amount_vnd,'original_amount_vnd',v_original,'discount_amount_vnd',v_discount,
  'coupon_code',v_code,'payment_reference',v_ref,'qr_expires_at',v_order.qr_expires_at,
  'mst_purchase_mode',v_mode,'auto_activated',v_amount=0);
end
$function$
;

-- autotax_create_package_order_v200 md5=3c66f78544396cf323cafeb93d0cd9ef
CREATE OR REPLACE FUNCTION public.autotax_create_package_order_v200(p_package_code text, p_coupon_code text DEFAULT NULL::text, p_replace_order_id uuid DEFAULT NULL::uuid, p_mst_purchase_mode text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_user uuid:=auth.uid();
 v_channel autotax_private.sepay_channel_v200%rowtype;
 v_order jsonb; v_total bigint; v_id uuid;
 v_bank_sha text;
BEGIN
 IF v_user IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
 IF p_package_code IS NULL OR p_package_code !~ '^[A-Z0-9_]{2,24}$' THEN
  RAISE EXCEPTION 'invalid_package'; END IF;
 -- All prices, coupon values and MST validity are snapshotted on the server.
 v_order:=public.autotax_create_package_order_v123a(
   p_package_code,p_coupon_code,p_replace_order_id,p_mst_purchase_mode);
 v_total:=(v_order->>'amount_vnd')::bigint;
 IF v_total=0 THEN
  RETURN v_order || pg_catalog.jsonb_build_object('payment',NULL);
 END IF;
 SELECT * INTO v_channel FROM autotax_private.sepay_channel_v200
  WHERE id=1 AND enabled IS TRUE FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'sepay_not_configured'; END IF;
 v_bank_sha:=pg_catalog.encode(
  extensions.digest(v_channel.account_number,'sha256'),'hex');
 v_id:=(v_order->>'order_id')::uuid;
 UPDATE public.addon_orders SET sepay_bank_sha256=v_bank_sha
 WHERE id=v_id AND user_id=v_user AND status='pending';
 IF NOT FOUND THEN RAISE EXCEPTION 'order_snapshot_missing'; END IF;
 RETURN v_order || pg_catalog.jsonb_build_object(
  'payment',pg_catalog.jsonb_build_object(
   'bank_code',v_channel.bank_code,
   'bank_account',v_channel.account_number,
   'account_name',v_channel.account_name,
   'transfer_content',v_order->>'payment_reference',
   'amount_vnd',v_total,
   'expires_at',v_order->>'qr_expires_at'));
END;
$function$
;

-- autotax_tendoo_checkout_v126 md5=13281401312c9d972ad2fc7185c9a966
CREATE OR REPLACE FUNCTION public.autotax_tendoo_checkout_v126(p_mst text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_autotax_headers jsonb;v_autotax_coupon text;v_autotax_replace text;v_uid uuid:=auth.uid();v_mode text;
 v_amount integer;v_code text;v_acct text;v_holder text;
 v_order uuid;v_ref text;v_bankhash text;v_expires timestamptz;
BEGIN
 -- Compatibility dispatcher for cached v126 RPC route; authorization stays
 -- inside v127 based on auth.uid(), account/MST and server-side coupons.
 IF pg_catalog.current_setting('request.headers',true) IS NOT NULL THEN
  BEGIN
   v_autotax_headers := pg_catalog.current_setting('request.headers',true)::jsonb;
  EXCEPTION WHEN others THEN
   v_autotax_headers := '{}'::jsonb;
  END;
  IF v_autotax_headers->>'x-autotax-checkout-fallback'='v127' THEN
   v_autotax_coupon:=NULLIF(pg_catalog.btrim(v_autotax_headers->>'x-autotax-coupon-code'),'');
   v_autotax_replace:=NULLIF(pg_catalog.btrim(v_autotax_headers->>'x-autotax-replace-order-id'),'');
   IF v_autotax_replace IS NOT NULL AND v_autotax_replace !~ '^[0-9a-fA-F-]{36}$' THEN
    RAISE EXCEPTION 'old_order_not_replaceable';
   END IF;
   RETURN public.autotax_tendoo_checkout_v127(p_mst,v_autotax_coupon,v_autotax_replace::uuid);
  END IF;
 END IF;
 IF v_uid IS NULL OR p_mst IS NULL OR
  p_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
 THEN RAISE EXCEPTION 'invalid_checkout_scope'; END IF;
 SELECT mode INTO v_mode FROM public.addon_usage_modes WHERE user_id=v_uid;
 IF v_mode IS DISTINCT FROM 'mst' THEN RAISE EXCEPTION 'mst_mode_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.addon_mst_assignments m
  WHERE m.user_id=v_uid AND m.mst=p_mst)
 THEN RAISE EXCEPTION 'mst_not_authorized'; END IF;
 -- Snapshot the current allowed price; later admin edits cannot change it.
 SELECT price_vnd INTO v_amount FROM public.autotax_tendoo_plans_v125
  WHERE code='TENDOO365' AND active IS TRUE
    AND validity_days=365 AND feature='tendoo_import_stock'
    AND price_vnd BETWEEN 1000 AND 100000000 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'tendoo_sale_not_ready'; END IF;
 -- Only NEW v200 bank schema is supported, never old bank credentials.
 -- A missing private table/key will fail closed; no empty/fake QR.
 SELECT bank_code,account_number,account_name
  INTO v_code,v_acct,v_holder
 FROM autotax_private.sepay_channel_v200
 WHERE id=1 AND enabled IS TRUE FOR SHARE;
 IF NOT FOUND OR v_acct IS NULL OR v_code IS NULL OR v_holder IS NULL
 THEN RAISE EXCEPTION 'sepay_channel_disabled'; END IF;
 -- Multiple QR requests are permitted; each reference is uniquely bound to its own order.
 -- Historical pending orders remain available to payment reconciliation.
 v_bankhash:=pg_catalog.encode(extensions.digest(v_acct,'sha256'),'hex');
 v_expires:=pg_catalog.now()+interval '10 minutes';
 LOOP
  v_ref:='TDO'||pg_catalog.upper(pg_catalog.encode(extensions.gen_random_bytes(7),'hex'));
  EXIT WHEN NOT EXISTS(SELECT 1 FROM public.autotax_tendoo_orders_v125
   WHERE payment_reference=v_ref);
 END LOOP;
 INSERT INTO public.autotax_tendoo_orders_v125(
  user_id,mst,package_code,amount_vnd,currency,status,payment_reference,
  provider,expected_bank_sha256,qr_expires_at
 ) VALUES(v_uid,p_mst,'TENDOO365',v_amount,'VND','pending',v_ref,
   'sepay',v_bankhash,v_expires) RETURNING id INTO v_order;
 RETURN pg_catalog.jsonb_build_object('success',true,
  'order_id',v_order,'mst',p_mst,'package_code','TENDOO365',
  'amount_vnd',v_amount,'validity_days',365,
  'payment',pg_catalog.jsonb_build_object(
   'bank_code',v_code,'bank_account',v_acct,'account_name',v_holder,
   'transfer_content',v_ref,'amount_vnd',v_amount,'expires_at',v_expires));
END;
$function$
;

-- autotax_tendoo_checkout_v127 md5=cd1849f2a98acde5fe8c8f5edbf4c517
CREATE OR REPLACE FUNCTION public.autotax_tendoo_checkout_v127(p_mst text, p_coupon_code text DEFAULT NULL::text, p_replace_order_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_uid uuid:=auth.uid();v_mode text;
 v_original integer;v_amount integer;v_discount bigint:=0;
 v_code text:=NULLIF(pg_catalog.upper(pg_catalog.btrim(COALESCE(p_coupon_code,''))),'');
 v_coupon public.autotax_discount_coupons_v119%rowtype;
 v_used bigint;v_bank_code text;v_account text;v_holder text;v_bankhash text;
 v_order uuid;v_reference text;v_exp timestamptz;
 v_old public.autotax_tendoo_orders_v125%rowtype;
 v_last timestamptz;v_start timestamptz;v_end timestamptz;
 v_redemption uuid;v_grant uuid;
BEGIN
 IF v_uid IS NULL OR p_mst IS NULL OR p_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
 THEN RAISE EXCEPTION 'invalid_checkout_scope'; END IF;
 SELECT mode INTO v_mode FROM public.addon_usage_modes WHERE user_id=v_uid;
 IF v_mode IS DISTINCT FROM 'mst' THEN RAISE EXCEPTION 'mst_mode_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.addon_mst_assignments m
   WHERE m.user_id=v_uid AND m.mst=p_mst) THEN RAISE EXCEPTION 'mst_not_authorized'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text||':'||p_mst,0));
 SELECT price_vnd INTO v_original FROM public.autotax_tendoo_plans_v125
  WHERE code='TENDOO365' AND active IS TRUE AND validity_days=365
   AND feature='tendoo_import_stock' AND price_vnd BETWEEN 1000 AND 100000000
  FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'tendoo_sale_not_ready'; END IF;
 v_amount:=v_original;
 IF v_code IS NOT NULL THEN
  IF v_code !~ '^[A-Z0-9_-]{3,32}$' THEN RAISE EXCEPTION 'coupon_invalid_or_expired'; END IF;
  SELECT * INTO v_coupon FROM public.autotax_discount_coupons_v119
   WHERE code=v_code FOR UPDATE;
  IF NOT FOUND OR v_coupon.active IS NOT TRUE OR
    v_coupon.valid_from>pg_catalog.now() OR
    (v_coupon.valid_until IS NOT NULL AND v_coupon.valid_until<=pg_catalog.now())
   THEN RAISE EXCEPTION 'coupon_invalid_or_expired'; END IF;
  v_used:=(SELECT pg_catalog.count(*) FROM public.addon_orders a
    WHERE a.coupon_code=v_code AND (a.status='paid' OR
       (a.status='pending' AND a.qr_expires_at>pg_catalog.now())))+
   (SELECT pg_catalog.count(*) FROM public.autotax_tendoo_orders_v125 t
    WHERE t.coupon_code=v_code AND t.id IS DISTINCT FROM p_replace_order_id AND
       (t.status='paid' OR (t.status='pending' AND t.qr_expires_at>pg_catalog.now())))+
   (SELECT pg_catalog.count(*) FROM public.autotax_tendoo_coupon_redemptions_v127 c
    WHERE c.coupon_code=v_code);
  IF v_coupon.max_redemptions IS NOT NULL AND v_used>=v_coupon.max_redemptions
   THEN RAISE EXCEPTION 'coupon_limit_reached'; END IF;
  v_discount:=CASE WHEN v_coupon.discount_type='percent'
   THEN pg_catalog.floor(v_original::numeric*v_coupon.discount_value/100)::bigint
   ELSE v_coupon.discount_value END;
  IF v_discount<=0 THEN RAISE EXCEPTION 'coupon_amount_not_eligible'; END IF;
  v_amount:=GREATEST(0,v_original-v_discount);
  IF v_amount>0 AND v_amount<1000 THEN RAISE EXCEPTION 'coupon_amount_not_eligible'; END IF;
 END IF;
 IF p_replace_order_id IS NOT NULL THEN
  SELECT * INTO v_old FROM public.autotax_tendoo_orders_v125
   WHERE id=p_replace_order_id AND user_id=v_uid AND mst=p_mst FOR UPDATE;
  IF NOT FOUND OR v_old.status<>'pending' OR v_old.qr_expires_at<=pg_catalog.now()
   THEN RAISE EXCEPTION 'old_order_not_replaceable'; END IF;
  UPDATE public.autotax_tendoo_orders_v125 SET status='cancelled' WHERE id=v_old.id;
 END IF;
 IF v_amount=0 THEN
  INSERT INTO public.autotax_tendoo_coupon_redemptions_v127(
    user_id,mst,coupon_code,original_amount_vnd,discount_amount_vnd)
   VALUES(v_uid,p_mst,v_code,v_original,v_original)
   ON CONFLICT (user_id,mst,coupon_code) DO NOTHING RETURNING id INTO v_redemption;
  IF v_redemption IS NULL THEN RAISE EXCEPTION 'coupon_already_redeemed_for_mst'; END IF;
  SELECT pg_catalog.max(ends_at) INTO v_last FROM public.autotax_tendoo_entitlements_v125
   WHERE user_id=v_uid AND mst=p_mst AND package_code='TENDOO365'
    AND status='active' AND ends_at>pg_catalog.now();
  v_start:=GREATEST(pg_catalog.now(),COALESCE(v_last,pg_catalog.now()));
  v_end:=v_start+INTERVAL '365 days';
  INSERT INTO public.autotax_tendoo_entitlements_v125(
   user_id,mst,package_code,starts_at,ends_at,status,issued_by,paid_order_id)
   VALUES(v_uid,p_mst,'TENDOO365',v_start,v_end,'active','coupon',NULL)
   RETURNING id INTO v_grant;
  UPDATE public.autotax_tendoo_coupon_redemptions_v127 SET entitlement_id=v_grant
   WHERE id=v_redemption;
  INSERT INTO public.addon_audit_logs(actor_id,target_user_id,action,details)
   VALUES(v_uid,v_uid,'tendoo365_coupon_auto_activated_v127',
    pg_catalog.jsonb_build_object('redemption_id',v_redemption,'mst',p_mst,
      'coupon_code',v_code,'original_amount_vnd',v_original,
      'discount_amount_vnd',v_original,'entitlement_id',v_grant,'expires_at',v_end));
  RETURN pg_catalog.jsonb_build_object('success',true,'mst',p_mst,'package_code','TENDOO365',
   'auto_activated',true,'amount_vnd',0,'original_amount_vnd',v_original,
   'discount_amount_vnd',v_original,'coupon_code',v_code,
   'entitlement_id',v_grant,'expires_at',v_end,'validity_days',365);
 END IF;
 SELECT bank_code,account_number,account_name
  INTO v_bank_code,v_account,v_holder FROM autotax_private.sepay_channel_v200
  WHERE id=1 AND enabled IS TRUE FOR SHARE;
 IF NOT FOUND OR v_account IS NULL OR v_bank_code IS NULL OR v_holder IS NULL
  THEN RAISE EXCEPTION 'sepay_channel_disabled'; END IF;
 -- Pending QR count does not block a new order. Existing payment references
 -- remain available to reconcile delayed/late bank transfers.
 v_bankhash:=pg_catalog.encode(extensions.digest(v_account,'sha256'),'hex');
 v_exp:=pg_catalog.now()+INTERVAL '10 minutes';
 LOOP
  v_reference:='TDO'||pg_catalog.upper(pg_catalog.encode(extensions.gen_random_bytes(7),'hex'));
  EXIT WHEN NOT EXISTS(SELECT 1 FROM public.autotax_tendoo_orders_v125
   WHERE payment_reference=v_reference);
 END LOOP;
 INSERT INTO public.autotax_tendoo_orders_v125(
  user_id,mst,package_code,amount_vnd,currency,status,payment_reference,
  provider,expected_bank_sha256,qr_expires_at,coupon_code,
  original_amount_vnd,discount_amount_vnd)
 VALUES(v_uid,p_mst,'TENDOO365',v_amount,'VND','pending',v_reference,
  'sepay',v_bankhash,v_exp,v_code,v_original,
  LEAST(v_original,v_discount)::integer)
 RETURNING id INTO v_order;
 RETURN pg_catalog.jsonb_build_object('success',true,
  'order_id',v_order,'mst',p_mst,'package_code','TENDOO365','amount_vnd',v_amount,
  'original_amount_vnd',v_original,'discount_amount_vnd',v_original-v_amount,
  'coupon_code',v_code,'validity_days',365,
  'payment',pg_catalog.jsonb_build_object(
   'bank_code',v_bank_code,'bank_account',v_account,'account_name',v_holder,
   'transfer_content',v_reference,'amount_vnd',v_amount,'expires_at',v_exp));
END;
$function$
;
