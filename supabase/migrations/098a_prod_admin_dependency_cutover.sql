-- Preserve admin activity, consumption and deletion without old Team Mode sources.
CREATE OR REPLACE FUNCTION public.autotax_admin_customer_activity_v209(p_user_id uuid, p_page integer DEFAULT 1, p_filter text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 actor uuid:=auth.uid();
 page_num integer:=greatest(1,least(coalesce(p_page,1),100000));
 result jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.addon_admins a WHERE a.user_id=actor)
 THEN RAISE EXCEPTION 'admin_required';END IF;
 IF p_user_id IS NULL THEN RAISE EXCEPTION 'user_required';END IF;
 IF coalesce(p_filter,'') NOT IN ('all','packages','consumption')
 THEN RAISE EXCEPTION 'invalid_activity_filter';END IF;
 WITH all_events AS (
  SELECT l.created_at AS occurred_at,l.id::text AS event_key,'package'::text AS category,
    pg_catalog.jsonb_build_object(
    'category','package','event_type','package_granted','occurred_at',l.created_at,
    'lot_id',l.id,'package_code',l.package_code,'family',l.family,'grant_kind',l.grant_kind,
    'quantity',l.quantity,'remaining',l.remaining,'expires_at',l.expires_at,
    'revoked',false,'can_restore',false,'status',
    CASE WHEN l.expires_at IS NOT NULL AND l.expires_at<=now() THEN 'expired'
      WHEN l.family='invoice' AND l.remaining<=0 THEN 'used_up'
      ELSE 'active' END,
    'order_id',l.order_id,'revoke_reason',null) AS payload
  FROM public.addon_package_lots l WHERE l.user_id=p_user_id
  UNION ALL
  SELECT r.revoked_at,r.lot_id::text,'package',
    pg_catalog.jsonb_build_object(
    'category','package','event_type','package_revoked','occurred_at',r.revoked_at,
    'lot_id',r.lot_id,'package_code',r.package_code,
    'family',r.lot_snapshot->>'family','grant_kind',r.lot_snapshot->>'grant_kind',
    'quantity',(r.lot_snapshot->>'quantity')::integer,
    'remaining',(r.lot_snapshot->>'remaining')::integer,
    'expires_at',(r.lot_snapshot->>'expires_at')::timestamptz,
    'revoked',true,'can_restore',NOT (
      r.lot_snapshot->>'family'='mst' AND
      (r.lot_snapshot->>'expires_at')::timestamptz<=now()),
    'status','revoked','order_id',r.order_id,'revoke_reason',r.revoke_reason)
  FROM public.addon_package_revocations r
  WHERE r.user_id=p_user_id AND r.restored_at IS NULL
  UNION ALL
  SELECT d.deducted_at,'debit-'||d.id::text,'consumption',
    pg_catalog.jsonb_build_object(
    'category','consumption','event_type','invoice_deducted','occurred_at',d.deducted_at,
    'mst',d.mst,'direction',d.direction,'form_code',d.form_code,
    'series',d.series,'invoice_number',d.invoice_number)
  FROM public.addon_invoice_deductions d WHERE d.user_id=p_user_id
  UNION ALL
  SELECT s.first_read_at,'seen-'||pg_catalog.md5(s.mst||':'||s.form_code||':'||s.series||':'||s.invoice_number),
   'consumption',pg_catalog.jsonb_build_object(
    'category','consumption','event_type','invoice_seen','occurred_at',s.first_read_at,
    'mst',s.mst,'form_code',s.form_code,'series',s.series,
    'invoice_number',s.invoice_number,'first_mode',s.first_mode)
  FROM public.addon_invoice_seen_v117 s WHERE s.user_id=p_user_id

 ), stats AS (
  SELECT count(*)::bigint total,
    count(*) FILTER(WHERE category='package')::bigint package_events,
    count(*) FILTER(WHERE category='consumption')::bigint consumption_events
  FROM all_events
 ), filtered AS (
  SELECT * FROM all_events
  WHERE p_filter='all' OR
    (p_filter='packages' AND category='package') OR
    (p_filter='consumption' AND category='consumption')
 ), filtered_stats AS (SELECT count(*)::bigint total FROM filtered),
 page_rows AS (
  SELECT * FROM filtered ORDER BY occurred_at DESC,event_key DESC
  LIMIT 10 OFFSET (page_num-1)*10
 )
 SELECT pg_catalog.jsonb_build_object(
  'page',page_num,'page_size',10,'total',f.total,
  'pages',greatest(1,ceil(f.total::numeric/10)::integer),
  'package_events',s.package_events,'consumption_events',s.consumption_events,
  'items',coalesce((
    SELECT pg_catalog.jsonb_agg(r.payload ORDER BY r.occurred_at DESC,r.event_key DESC)
    FROM page_rows r),'[]'::jsonb)
 ) INTO result FROM filtered_stats f CROSS JOIN stats s;
 RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.autotax_admin_customer_consumption_v206(p_user_id uuid, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor uuid:=auth.uid();
  requested_page integer:=greatest(1,least(coalesce(p_page,1),100000));
  result jsonb;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.addon_admins a WHERE a.user_id=actor)
 THEN RAISE EXCEPTION 'admin_required'; END IF;
 IF p_user_id IS NULL THEN RAISE EXCEPTION 'user_required'; END IF;
 WITH events AS (
  SELECT 'invoice_deducted'::text AS event_type,d.deducted_at AS occurred_at,
    d.mst,d.direction,d.form_code,d.series,d.invoice_number,
    null::text AS first_mode
  FROM public.addon_invoice_deductions d WHERE d.user_id=p_user_id
  UNION ALL
  SELECT 'invoice_seen',s.first_read_at,s.mst,null::text,s.form_code,
    s.series,s.invoice_number,s.first_mode
  FROM public.addon_invoice_seen_v117 s WHERE s.user_id=p_user_id

 ), meta AS (
  SELECT count(*)::bigint AS total,
    count(*) FILTER(WHERE event_type='invoice_deducted')::bigint AS personal_deductions,
    count(*) FILTER(WHERE event_type='invoice_seen')::bigint AS invoice_reads
  FROM events
 ), page_rows AS (
  SELECT * FROM events ORDER BY occurred_at DESC,event_type,mst,invoice_number
  LIMIT 10 OFFSET (requested_page-1)*10
 )
 SELECT pg_catalog.jsonb_build_object(
  'page',requested_page,
  'page_size',10,
  'total',m.total,
  'pages',greatest(1,ceil(m.total::numeric/10)::integer),
  'personal_deductions',m.personal_deductions,
  'invoice_reads',m.invoice_reads,
  'items',coalesce((SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'event_type',r.event_type,'occurred_at',r.occurred_at,
      'mst',r.mst,'direction',r.direction,'form_code',r.form_code,
      'series',r.series,'invoice_number',r.invoice_number,
      'first_mode',r.first_mode
    ) ORDER BY r.occurred_at DESC,r.event_type,r.mst,r.invoice_number)
    FROM page_rows r),'[]'::jsonb)
 ) INTO result FROM meta m;
 RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.autotax_admin_hard_delete_v211(p_actor uuid, p_target uuid, p_expected_email text, p_confirmation text DEFAULT ''::text, p_execute boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 v_auth_email text;v_email text;v_deleted_at timestamptz;
 v_pending bigint;v_paid bigint;v_tendoo_paid bigint;
 v_orders bigint;v_lots bigint;v_audit bigint;v_share_other bigint;v_storage bigint;
 v_stats jsonb;
BEGIN
 IF p_actor IS NULL OR p_target IS NULL OR p_actor=p_target
 OR NOT EXISTS(SELECT 1 FROM public.addon_admins a WHERE a.user_id=p_actor)
 OR EXISTS(SELECT 1 FROM public.addon_admins a WHERE a.user_id=p_target)
 THEN RAISE EXCEPTION 'admin_or_target_not_allowed';END IF;
 SELECT lower(btrim(email)),deleted_at INTO v_auth_email,v_deleted_at
 FROM auth.users WHERE id=p_target;
 IF NOT FOUND THEN RAISE EXCEPTION 'target_not_found';END IF;
 SELECT lower(btrim(email)) INTO v_email FROM public.addon_profiles WHERE user_id=p_target;
 v_email:=coalesce(v_email,v_auth_email);
 IF v_email IS NULL OR v_email<>lower(btrim(coalesce(p_expected_email,'')))
 THEN RAISE EXCEPTION 'email_confirmation_mismatch'; END IF;
 -- Prevent incoming transfers from crediting a deleted account.
 SELECT count(*) INTO v_pending FROM public.addon_orders
 WHERE user_id=p_target AND status='pending'
   AND qr_expires_at>now()-interval '24 hours';
 IF v_pending>0 OR EXISTS(SELECT 1 FROM public.autotax_tendoo_orders_v125
  WHERE user_id=p_target AND status='pending' AND qr_expires_at>now()-interval '24 hours')
 THEN RAISE EXCEPTION 'pending_bank_payment_must_settle_first';END IF;
 -- Prevent deletion of owner with active MST-sharing members until permissions are revoked.
 SELECT count(*) INTO v_share_other FROM public.autotax_share_members_v1 m
 JOIN public.autotax_share_groups_v1 g ON g.id=m.group_id
 WHERE g.owner_id=p_target AND m.status='active';
 IF v_share_other>0 THEN RAISE EXCEPTION 'revoke_shared_mst_access_before_delete';END IF;
 -- Supabase Storage requires using the Storage API to delete the file bytes.
 -- Never silently remove only metadata and strand storage files.
 SELECT count(*) INTO v_storage FROM storage.objects o
 WHERE o.owner=p_target OR o.owner_id=p_target::text;
 IF v_storage>0 THEN RAISE EXCEPTION 'delete_owned_storage_objects_first';END IF;
 SELECT count(*) INTO v_orders FROM public.addon_orders WHERE user_id=p_target;
 SELECT count(*) INTO v_paid FROM public.addon_orders WHERE user_id=p_target AND status='paid';
 SELECT count(*) INTO v_tendoo_paid FROM public.autotax_tendoo_orders_v125
  WHERE user_id=p_target AND status='paid';
 SELECT count(*) INTO v_lots FROM public.addon_package_lots WHERE user_id=p_target;
 SELECT count(*) INTO v_audit FROM public.addon_audit_logs
  WHERE actor_id=p_target OR target_user_id=p_target;
 v_stats:=jsonb_build_object(
  'email',v_email,'user_id',p_target,'soft_deleted',v_deleted_at IS NOT NULL,
  'auto_tax_orders',v_orders,'paid_auto_tax_orders',v_paid,
  'paid_tendoo_orders',v_tendoo_paid,
  'package_lots',v_lots,'linked_admin_audit_events',v_audit,
  'warning','Xóa không thể hoàn tác. Ngân hàng, SePay và bản sao lưu độc lập không thuộc database này.'
 );
 IF NOT p_execute THEN RETURN v_stats||'{"preview":true,"deleted":false}'::jsonb;END IF;
 IF p_confirmation IS DISTINCT FROM 'XOA VINH VIEN:'||v_email
 THEN RAISE EXCEPTION 'explicit_permanent_delete_confirmation_required';END IF;
 -- Lock the target row; all deletions below run in this ONE PostgreSQL
 -- transaction and roll back together on ANY FK/trigger error.
 PERFORM 1 FROM auth.users WHERE id=p_target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'target_changed';END IF;

 -- 1: TENDOO365 children before parent orders, keep unrelated users untouched.
 DELETE FROM public.autotax_tendoo_completed_invoices_v125
  WHERE mutation_id IN (SELECT id FROM public.autotax_tendoo_mutations_v125 WHERE user_id=p_target);
 DELETE FROM public.autotax_tendoo_resource_locks_v125
  WHERE mutation_id IN (SELECT id FROM public.autotax_tendoo_mutations_v125 WHERE user_id=p_target);
 DELETE FROM public.autotax_tendoo_payment_events_v125
  WHERE order_id IN (SELECT id FROM public.autotax_tendoo_orders_v125 WHERE user_id=p_target);
 DELETE FROM public.autotax_tendoo_entitlements_v125 WHERE user_id=p_target;
 DELETE FROM public.autotax_tendoo_mutations_v125 WHERE user_id=p_target;
 DELETE FROM public.autotax_tendoo_orders_v125 WHERE user_id=p_target;

 -- 2: AutoTax payment and package history before order deletion.
 DELETE FROM autotax_private.sepay_one_time_trial_v204 WHERE user_id=p_target;
 DELETE FROM public.autotax_sepay_receipts_v200
  WHERE order_id IN (SELECT id FROM public.addon_orders WHERE user_id=p_target);
 DELETE FROM public.addon_payment_events
  WHERE order_id IN (SELECT id FROM public.addon_orders WHERE user_id=p_target);
 DELETE FROM public.autotax_combo_suspensions_v118 WHERE user_id=p_target;
 DELETE FROM public.addon_package_revocations WHERE user_id=p_target;
 DELETE FROM public.addon_gift_redemptions WHERE user_id=p_target;
 DELETE FROM public.addon_trial_claims WHERE user_id=p_target;
 DELETE FROM public.addon_package_lots WHERE user_id=p_target;
 DELETE FROM public.addon_subscriptions WHERE user_id=p_target;
 DELETE FROM public.addon_orders WHERE user_id=p_target;

 -- 3: Personal activity, identity/username and token histories.
 DELETE FROM public.addon_package_unlock_codes
 WHERE redeemed_by=p_target OR created_by=p_target;
 DELETE FROM public.addon_gift_codes WHERE created_by=p_target;
 DELETE FROM public.addon_trial_email_registry
 WHERE email_normalized=v_email OR first_user_id=p_target;
 -- Tax number trial use remains globally restricted, without retaining a user ID.
 UPDATE public.addon_trial_mst_registry
 SET first_user_id=NULL WHERE first_user_id=p_target;
 DELETE FROM public.addon_audit_logs
 WHERE actor_id=p_target OR target_user_id=p_target;
 UPDATE public.addon_subscriptions SET created_by=NULL WHERE created_by=p_target;
 UPDATE public.autotax_tendoo_feature_grants_v125 SET granted_by=NULL WHERE granted_by=p_target;
 UPDATE public.autotax_tendoo_store_bindings_v125 SET verified_by=NULL WHERE verified_by=p_target;
 -- Auth deletion cascades user-owned rows, MST sharing groups/memberships, devices,
 -- profiles, email aliases, private vaults, invoice reads and usage counters.
 -- On a restrictive FK, the entire transaction is rolled back automatically.
 DELETE FROM auth.users WHERE id=p_target;
 IF EXISTS(SELECT 1 FROM auth.users WHERE id=p_target)
 THEN RAISE EXCEPTION 'hard_delete_not_completed';END IF;
 -- Do not retain customer email/UUID in new audit records after erasure.
 INSERT INTO public.addon_audit_logs(actor_id,action,details)
 VALUES(p_actor,'admin_permanent_account_erasure_v211',
  jsonb_build_object('deleted_customer_count',1,
   'paid_orders_removed',v_paid,'paid_tendoo_orders_removed',v_tendoo_paid));
 RETURN jsonb_build_object('deleted',true,'preview',false,
   'auto_tax_orders_removed',v_orders,'package_lots_removed',v_lots);
END;
$function$;
