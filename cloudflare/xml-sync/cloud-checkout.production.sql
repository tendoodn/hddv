-- AutoTax Web Cloud XML commerce. Install after the private entitlement schema.
-- Keep server-side checkout disabled until the live provider path is verified.
-- The existing SePay bank channel, ADDON references and receipt ledger are reused.
DO $guard$
BEGIN
 IF pg_catalog.md5(pg_catalog.pg_get_functiondef(
    'public.autotax_sepay_credit_v200(text,text,bigint,text,text)'::pg_catalog.regprocedure
 )) IS DISTINCT FROM '229256c013d27cc9aec9c752e9400c60' THEN
  RAISE EXCEPTION 'unsupported_sepay_credit_baseline';
 END IF;
END
$guard$;

CREATE TABLE autotax_cloud_private.checkout_config (
 id integer PRIMARY KEY CHECK(id=1),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO autotax_cloud_private.checkout_config(id) VALUES(1);

-- Keep these rows inactive in the general catalog. The Cloud checkout switch
-- and scoped entry point own this product. No generic package lot is issued.
INSERT INTO public.addon_package_catalog(code,family,name,quantity,price_vnd,description,active,validity_days)
VALUES
 ('CLOUDXML30','storage','Cloud XML 30 ngày',1,10000,'1 GB XML gốc theo MST',false,30),
 ('CLOUDXML365','storage','Cloud XML 365 ngày',1,79000,'1 GB XML gốc theo MST',false,365);

CREATE TABLE autotax_cloud_private.checkout_scope (
 order_id uuid PRIMARY KEY REFERENCES public.addon_orders(id) ON DELETE CASCADE,
 mst text NOT NULL CHECK(mst ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$')
);
ALTER TABLE autotax_cloud_private.checkout_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE autotax_cloud_private.checkout_scope ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE autotax_cloud_private.checkout_config,autotax_cloud_private.checkout_scope FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.autotax_create_cloud_order_v1(p_package_code text,p_mst text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $order$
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
$order$;
REVOKE ALL ON FUNCTION public.autotax_create_cloud_order_v1(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.autotax_create_cloud_order_v1(text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.autotax_cloud_checkout_catalog_v1(p_mst text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $catalog$
 SELECT CASE WHEN EXISTS(SELECT 1 FROM autotax_cloud_private.checkout_config WHERE id=1 AND enabled)
  AND EXISTS(SELECT FROM autotax_private.sepay_activation_gate_v201
   WHERE id=1 AND edge_hmac_config_verified AND sepay_provider_webhook_verified AND end_to_end_review_complete)
  AND EXISTS(SELECT 1 FROM autotax_private.sepay_channel_v200 WHERE id=1 AND enabled)
  AND NOT EXISTS(SELECT FROM autotax_cloud_private.paid_entitlements
    WHERE user_id=auth.uid() AND mst=p_mst AND NOT active)
  AND public.autotax_cloud_personal_allowed_v1(p_mst) IS TRUE THEN coalesce((
   SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'code',p.code,'priceVnd',p.price_vnd,'days',p.validity_days) ORDER BY p.validity_days)
   FROM public.addon_package_catalog p
   WHERE p.code IN('CLOUDXML30','CLOUDXML365') AND p.family='storage' AND NOT p.active AND p.archived_at IS NULL
    AND p.quantity=1 AND p.price_vnd BETWEEN 1000 AND 100000000
    AND p.validity_days=CASE p.code WHEN 'CLOUDXML30' THEN 30 ELSE 365 END
  ),'[]'::jsonb) ELSE '[]'::jsonb END
$catalog$;
REVOKE ALL ON FUNCTION public.autotax_cloud_checkout_catalog_v1(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.autotax_cloud_checkout_catalog_v1(text) TO authenticated;

-- Keep the existing account, order, QR, amount, receipt and replay checks.
-- Route only the exact scoped Cloud SKUs to the MST entitlement table.
CREATE OR REPLACE FUNCTION public.autotax_sepay_credit_v200(p_payment_reference text, p_provider_event_id text, p_amount_vnd bigint, p_bank_account text, p_payload_sha256 text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_ref text:=pg_catalog.upper(pg_catalog.btrim(coalesce(p_payment_reference,'')));
 v_event_id text:=pg_catalog.btrim(coalesce(p_provider_event_id,''));
 v_bank text:=pg_catalog.btrim(coalesce(p_bank_account,''));
 v_channel autotax_private.sepay_channel_v200%rowtype;
 v_order public.addon_orders%rowtype;
 v_package public.addon_package_catalog%rowtype;
 v_existing public.autotax_sepay_receipts_v200%rowtype;
 v_bank_hash text;
 v_receipt_id uuid;
 v_state text:='credited';
 v_reason text:=NULL;
 v_qty integer;
 v_until timestamptz;
 v_cloud_mst text;
BEGIN
 IF v_ref !~ '^ADDON[0-9A-F]{10}$'
    OR v_event_id !~ '^[A-Za-z0-9._:-]{1,128}$'
    OR p_amount_vnd IS NULL OR p_amount_vnd<=0 OR p_amount_vnd>1000000000000
    OR v_bank !~ '^[0-9]{6,25}$'
    OR p_payload_sha256 IS NULL OR p_payload_sha256 !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'invalid_payment_scope'; END IF;

 SELECT * INTO v_existing FROM public.autotax_sepay_receipts_v200
 WHERE provider_event_id=v_event_id FOR UPDATE;
 IF FOUND THEN
  IF v_existing.payment_reference IS DISTINCT FROM v_ref OR
     v_existing.amount_vnd IS DISTINCT FROM p_amount_vnd OR
     v_existing.payload_sha256 IS DISTINCT FROM p_payload_sha256
  THEN RAISE EXCEPTION 'event_id_payload_collision'; END IF;
  RETURN pg_catalog.jsonb_build_object('success',true,'duplicate',true,
   'status',v_existing.state,'review_required',v_existing.state='needs_review');
 END IF;

 SELECT * INTO v_channel FROM autotax_private.sepay_channel_v200
 WHERE id=1 AND enabled IS TRUE FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'sepay_channel_disabled'; END IF;
 IF v_bank<>v_channel.account_number THEN
  RAISE EXCEPTION 'bank_account_mismatch'; END IF;
 v_bank_hash:=pg_catalog.encode(extensions.digest(v_bank,'sha256'),'hex');

 SELECT * INTO v_order FROM public.addon_orders
 WHERE payment_reference=v_ref FOR UPDATE;
 IF FOUND THEN
  SELECT mst INTO v_cloud_mst FROM autotax_cloud_private.checkout_scope WHERE order_id=v_order.id;
 END IF;
 IF v_order.id IS NULL THEN
  v_state:='needs_review';v_reason:='unknown_payment_reference';
 ELSIF v_order.status<>'pending' THEN
  v_state:='needs_review';v_reason:='order_not_pending';
 ELSIF v_order.payment_provider<>'sepay' THEN
  v_state:='needs_review';v_reason:='wrong_payment_provider';
 ELSIF v_order.amount_vnd<>p_amount_vnd THEN
  v_state:='needs_review';v_reason:='amount_mismatch';
 ELSIF v_order.sepay_bank_sha256 IS DISTINCT FROM v_bank_hash THEN
  v_state:='needs_review';v_reason:='order_bank_snapshot_mismatch';
 ELSIF v_order.qr_expires_at IS NULL OR v_order.qr_expires_at<pg_catalog.now() THEN
  v_state:='needs_review';v_reason:='qr_expired';
 ELSIF v_order.package_code IS NULL THEN
  v_state:='needs_review';v_reason:='package_not_set';
 ELSE
  SELECT * INTO v_package FROM public.addon_package_catalog
  WHERE code=v_order.package_code FOR SHARE;
  IF NOT FOUND THEN
   v_state:='needs_review';v_reason:='catalog_package_missing';
  ELSIF v_package.family='storage' AND v_package.code IN ('CLOUDXML30','CLOUDXML365') THEN
   IF v_cloud_mst IS NULL OR v_order.package_quantity_snapshot IS DISTINCT FROM 1 OR
    v_order.package_validity_days_snapshot IS DISTINCT FROM
     (CASE v_package.code WHEN 'CLOUDXML30' THEN 30 ELSE 365 END) THEN
     v_state:='needs_review';v_reason:='invalid_cloud_order_scope';
   ELSIF EXISTS(SELECT FROM autotax_cloud_private.paid_entitlements
     WHERE user_id=v_order.user_id AND mst=v_cloud_mst AND NOT active) THEN
     v_state:='needs_review';v_reason:='cloud_entitlement_disabled';
   ELSIF NOT EXISTS(SELECT 1 FROM public.addon_mst_assignments m
    WHERE m.user_id=v_order.user_id AND m.mst=v_cloud_mst AND m.mst_allowed) THEN
     v_state:='needs_review';v_reason:='cloud_mst_no_longer_assigned';
   END IF;
  ELSIF v_package.family NOT IN ('mst','invoice') OR v_cloud_mst IS NOT NULL THEN
   v_state:='needs_review';v_reason:='unsupported_package_family';
  ELSIF v_order.package_quantity_snapshot IS NULL OR
      v_order.package_quantity_snapshot<=0 THEN
   v_state:='needs_review';v_reason:='invalid_quantity_snapshot';
  ELSIF v_package.family='mst' AND
      coalesce(v_order.package_validity_days_snapshot,0) NOT BETWEEN 1 AND 3650 THEN
   v_state:='needs_review';v_reason:='invalid_validity_snapshot';
  END IF;
 END IF;

 INSERT INTO public.autotax_sepay_receipts_v200(
  provider_event_id,payment_reference,amount_vnd,order_id,
  bank_account_sha256,payload_sha256,state,review_reason)
 VALUES(v_event_id,v_ref,p_amount_vnd,v_order.id,
  v_bank_hash,p_payload_sha256,v_state,v_reason)
 ON CONFLICT(provider_event_id) DO NOTHING RETURNING id INTO v_receipt_id;
 IF v_receipt_id IS NULL THEN
  SELECT * INTO v_existing FROM public.autotax_sepay_receipts_v200
   WHERE provider_event_id=v_event_id FOR UPDATE;
  IF v_existing.payment_reference IS DISTINCT FROM v_ref OR
     v_existing.amount_vnd IS DISTINCT FROM p_amount_vnd OR
     v_existing.payload_sha256 IS DISTINCT FROM p_payload_sha256
  THEN RAISE EXCEPTION 'event_id_payload_collision'; END IF;
  RETURN pg_catalog.jsonb_build_object('success',true,'duplicate',true,
    'status',v_existing.state,'review_required',v_existing.state='needs_review');
 END IF;

 IF v_state='needs_review' THEN
  INSERT INTO public.addon_audit_logs(actor_id,target_user_id,action,details)
  VALUES(NULL,v_order.user_id,'sepay_payment_needs_review_v200',
   pg_catalog.jsonb_build_object('receipt_id',v_receipt_id,
    'order_id',v_order.id,'reason',v_reason,'amount_vnd',p_amount_vnd));
  RETURN pg_catalog.jsonb_build_object('success',true,'duplicate',false,
   'status','needs_review','review_required',true,'reason',v_reason);
 END IF;

 UPDATE public.addon_orders SET status='paid',paid_at=pg_catalog.now()
 WHERE id=v_order.id AND status='pending';
 IF NOT FOUND THEN RAISE EXCEPTION 'order_state_changed'; END IF;
 v_qty:=v_order.package_quantity_snapshot;
 IF v_package.family='mst' THEN
  v_until:=pg_catalog.now()+pg_catalog.make_interval(days=>v_order.package_validity_days_snapshot);
 ELSIF v_order.package_validity_days_snapshot BETWEEN 1 AND 3650 THEN
  v_until:=pg_catalog.now()+pg_catalog.make_interval(days=>v_order.package_validity_days_snapshot);
 ELSE v_until:=NULL;
 END IF;
 IF v_cloud_mst IS NOT NULL THEN
  INSERT INTO autotax_cloud_private.paid_entitlements(user_id,mst,expires_at,version)
  VALUES(v_order.user_id,v_cloud_mst,v_until,1)
  ON CONFLICT (user_id,mst) DO UPDATE SET
   expires_at=greatest(now(),autotax_cloud_private.paid_entitlements.expires_at)
      +pg_catalog.make_interval(days=>v_order.package_validity_days_snapshot),
   version=autotax_cloud_private.paid_entitlements.version+1;
  UPDATE auth.users AS u SET raw_app_meta_data=pg_catalog.jsonb_set(
   coalesce(u.raw_app_meta_data,'{}'::jsonb),'{autotax_cloud_xml_msts}',
   CASE WHEN pg_catalog.jsonb_typeof(u.raw_app_meta_data->'autotax_cloud_xml_msts')='array'
    THEN u.raw_app_meta_data->'autotax_cloud_xml_msts' ELSE '[]'::jsonb END
    ||pg_catalog.jsonb_build_array(v_cloud_mst)),updated_at=pg_catalog.now()
  WHERE u.id=v_order.user_id AND
   NOT coalesce((u.raw_app_meta_data->'autotax_cloud_xml_msts') ? v_cloud_mst,false);

 ELSE
  INSERT INTO public.addon_package_lots(
   user_id,package_code,family,quantity,remaining,price_snapshot,
   starts_at,expires_at,order_id,grant_kind)
  VALUES(v_order.user_id,v_order.package_code,v_package.family,v_qty,v_qty,
   v_order.amount_vnd,pg_catalog.now(),v_until,v_order.id,'paid');
 END IF;
 INSERT INTO public.addon_payment_events(
  provider,provider_event_id,order_id,payload,processed_at)
 VALUES('sepay',v_event_id,v_order.id,
  pg_catalog.jsonb_build_object('receipt_id',v_receipt_id,
    'bank_last4',pg_catalog.right(v_bank,4)),pg_catalog.now())
 ON CONFLICT(provider,provider_event_id) DO NOTHING;
 INSERT INTO public.addon_audit_logs(actor_id,target_user_id,action,details)
 VALUES(NULL,v_order.user_id,'sepay_package_paid_v200',
  pg_catalog.jsonb_build_object('receipt_id',v_receipt_id,
   'order_id',v_order.id,'package_code',v_order.package_code,
   'quantity',v_qty,'amount_vnd',p_amount_vnd));
 RETURN pg_catalog.jsonb_build_object('success',true,'duplicate',false,
  'status','credited','review_required',false,'order_id',v_order.id);
END;
$function$;
