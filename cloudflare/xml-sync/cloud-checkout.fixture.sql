-- Isolated Supabase staging only. No webhook call, transfer or committed fixture rows.
DO $fixture$
DECLARE
 actor uuid:=gen_random_uuid();
 auth_session uuid:=gen_random_uuid();
 fixture_mst constant text:='9999999999861';
 fake_bank constant text:='98000123';
 first_order jsonb;
 next_order jsonb;
 lookup_order jsonb;
 first_snapshot jsonb;
 receipt jsonb;
 first_ref text;
 next_ref text;
 first_expiry timestamptz;
 event_prefix text:='fixture-cloud-'||gen_random_uuid()::text;
 rollback_marker constant text:='cloud_checkout_fixture_complete';
BEGIN
 BEGIN
  INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
  VALUES(actor,'authenticated','authenticated','cloud-checkout-'||actor||'@example.invalid',now(),'{}','{}');
  INSERT INTO auth.sessions(id,user_id,not_after) VALUES(auth_session,actor,now()+interval '1 hour');
  INSERT INTO public.addon_package_lots(user_id,package_code,family,quantity,remaining,price_snapshot,starts_at,expires_at,grant_kind)
  VALUES(actor,'MST1','mst',1,1,0,now(),now()+interval '1 day','paid');
  INSERT INTO public.addon_mst_assignments(user_id,mst,mst_allowed) VALUES(actor,fixture_mst,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',auth_session)::text,true);
  SET LOCAL ROLE authenticated;
  IF public.autotax_cloud_checkout_catalog_v1(fixture_mst) IS DISTINCT FROM '[]'::jsonb THEN
   RAISE EXCEPTION 'default sale gate exposed Cloud offers';
  END IF;
  BEGIN
   PERFORM public.autotax_create_cloud_order_v1('CLOUDXML30',fixture_mst);
   RAISE EXCEPTION 'default sale gate admitted a checkout';
  EXCEPTION WHEN OTHERS THEN
   IF SQLERRM<>'cloud_sale_disabled' THEN RAISE; END IF;
  END;
  RESET ROLE;

  -- All fake activation and bank data below are confined to this subtransaction.
  INSERT INTO autotax_private.sepay_activation_gate_v201(id,edge_hmac_config_verified,sepay_provider_webhook_verified,end_to_end_review_complete,last_verified_at)
  VALUES(1,true,true,true,now()) ON CONFLICT(id) DO UPDATE SET
   edge_hmac_config_verified=true,sepay_provider_webhook_verified=true,end_to_end_review_complete=true,last_verified_at=now();
  INSERT INTO autotax_private.sepay_channel_v200(id,bank_code,account_number,account_name,enabled)
  VALUES(1,'TEST',fake_bank,'SYNTHETIC STAGING',true) ON CONFLICT(id) DO UPDATE SET
   bank_code='TEST',account_number=fake_bank,account_name='SYNTHETIC STAGING',enabled=true;
  UPDATE autotax_cloud_private.checkout_config SET enabled=true WHERE id=1;
  SET LOCAL ROLE authenticated;
  IF jsonb_array_length(public.autotax_cloud_checkout_catalog_v1(fixture_mst))<>2 OR
     public.autotax_cloud_checkout_catalog_v1('9999999999862') IS DISTINCT FROM '[]'::jsonb THEN
   RAISE EXCEPTION 'Cloud catalog violated MST or sale scope';
  END IF;
  BEGIN
   PERFORM public.autotax_create_cloud_order_v1('CLOUDXML30','9999999999862');
   RAISE EXCEPTION 'unassigned MST created a Cloud checkout';
  EXCEPTION WHEN OTHERS THEN
   IF SQLERRM<>'cloud_mst_not_authorized' THEN RAISE; END IF;
  END;
  first_order:=public.autotax_create_cloud_order_v1('CLOUDXML30',fixture_mst);
  IF first_order->>'mst' IS DISTINCT FROM fixture_mst OR
     first_order#>>'{payment,amount_vnd}' IS DISTINCT FROM '10000' OR
     public.autotax_create_cloud_order_v1('CLOUDXML30',fixture_mst) IS DISTINCT FROM first_order OR
     public.autotax_cloud_paid_snapshot_v1(fixture_mst) IS DISTINCT FROM 'null'::jsonb THEN
   RAISE EXCEPTION 'invalid price, scope, checkout replay or unpaid snapshot';
  END IF;
  RESET ROLE;
  first_ref:=first_order#>>'{payment,transfer_content}';
  SET LOCAL ROLE service_role;
  BEGIN
   PERFORM public.autotax_sepay_credit_dispatch_v126(first_ref,event_prefix||'-bank',10000,'98000124',repeat('1',64));
   RAISE EXCEPTION 'wrong bank credited';
  EXCEPTION WHEN OTHERS THEN
   IF SQLERRM<>'bank_account_mismatch' THEN RAISE; END IF;
  END;
  receipt:=public.autotax_sepay_credit_dispatch_v126(first_ref,event_prefix||'-wrong',9999,fake_bank,repeat('2',64));
  IF receipt->>'status' IS DISTINCT FROM 'needs_review' OR receipt->>'reason' IS DISTINCT FROM 'amount_mismatch' THEN
   RAISE EXCEPTION 'wrong amount escaped review';
  END IF;
  receipt:=public.autotax_sepay_credit_dispatch_v126(first_ref,event_prefix||'-first',10000,fake_bank,repeat('3',64));
  IF receipt->>'status' IS DISTINCT FROM 'credited' OR
     (public.autotax_sepay_credit_dispatch_v126(first_ref,event_prefix||'-first',10000,fake_bank,repeat('3',64)))->>'duplicate'
       IS DISTINCT FROM 'true' THEN
   RAISE EXCEPTION 'payment or exact event deduplication failed';
  END IF;
  BEGIN
   PERFORM public.autotax_sepay_credit_dispatch_v126(first_ref,event_prefix||'-first',9999,fake_bank,repeat('4',64));
   RAISE EXCEPTION 'reused event id accepted a different payload';
  EXCEPTION WHEN OTHERS THEN
   IF SQLERRM<>'event_id_payload_collision' THEN RAISE; END IF;
  END;
  RESET ROLE;
  SELECT expires_at INTO first_expiry FROM autotax_cloud_private.paid_entitlements WHERE user_id=actor AND mst=fixture_mst;
  SET LOCAL ROLE authenticated;
  first_snapshot:=public.autotax_cloud_paid_snapshot_v1(fixture_mst);
  IF first_snapshot->>'mst' IS DISTINCT FROM fixture_mst OR first_snapshot->>'version' IS DISTINCT FROM '1' OR
     public.autotax_cloud_paid_snapshot_v1('9999999999862') IS DISTINCT FROM 'null'::jsonb THEN
   RAISE EXCEPTION 'paid snapshot scope or version mismatch';
  END IF;
  next_order:=public.autotax_create_cloud_order_v1('CLOUDXML365',fixture_mst);
  lookup_order:=public.autotax_create_package_order_v200('T100',NULL,NULL,'capacity');
  RESET ROLE;
  next_ref:=next_order#>>'{payment,transfer_content}';
  SET LOCAL ROLE service_role;
  IF (public.autotax_sepay_credit_dispatch_v126(next_ref,event_prefix||'-renew',79000,fake_bank,repeat('5',64)))->>'status'
     IS DISTINCT FROM 'credited' THEN
   RAISE EXCEPTION 'Cloud renewal not credited';
  END IF;
  IF (public.autotax_sepay_credit_dispatch_v126(lookup_order#>>'{payment,transfer_content}',event_prefix||'-lookup',
     (lookup_order#>>'{payment,amount_vnd}')::bigint,fake_bank,repeat('6',64)))->>'status' IS DISTINCT FROM 'credited' THEN
   RAISE EXCEPTION 'ordinary lookup checkout regression';
  END IF;
  RESET ROLE;
  IF NOT EXISTS(SELECT 1 FROM autotax_cloud_private.paid_entitlements e
    WHERE e.user_id=actor AND e.mst=fixture_mst AND e.version=2 AND e.expires_at=first_expiry+interval '365 days') OR
   (SELECT count(*) FROM public.addon_package_lots WHERE user_id=actor AND family='storage')<>0 OR
   NOT EXISTS(SELECT 1 FROM public.addon_package_lots WHERE user_id=actor AND family='invoice' AND order_id=(lookup_order->>'order_id')::uuid)
  THEN RAISE EXCEPTION 'renewal or unrelated package entitlement regression'; END IF;

  RAISE EXCEPTION USING ERRCODE='ZC501',MESSAGE=rollback_marker;
 EXCEPTION WHEN SQLSTATE 'ZC501' THEN
  IF SQLERRM IS DISTINCT FROM rollback_marker THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT 1 FROM auth.users WHERE id=actor) OR
    EXISTS(SELECT 1 FROM public.autotax_sepay_receipts_v200 WHERE provider_event_id LIKE event_prefix||'%') OR
    EXISTS(SELECT 1 FROM autotax_cloud_private.checkout_config WHERE enabled)
 THEN RAISE EXCEPTION 'test fixture rollback not verified'; END IF;
END
$fixture$;
SELECT 'Cloud checkout, shared SePay credit, replay, renewal, regular lookup; rolled back' AS staging_result;
