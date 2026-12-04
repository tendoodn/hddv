-- Isolated review candidate; not an applied migration.
-- Requires core.sql, exact reviewed legacy RPCs and final approved policy hashes.
-- No legacy grant changes, no active policy and no auth trigger activation here.
begin;
create schema autotax_legal_api_private;
revoke all on schema autotax_legal_api_private from public, anon, authenticated, service_role;
create table autotax_legal_private.quotes (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null,
 policy_version text not null references autotax_legal_private.policy_versions(version),
 kind text not null check(kind in ('package','cloud','tendoo')),
 scope jsonb not null,
 offer jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 receipt_id uuid references autotax_legal_private.receipts(id) on delete cascade
);
create index legal_quotes_owner_expiry on autotax_legal_private.quotes(owner_id,expires_at);
alter table autotax_legal_private.quotes enable row level security;
revoke all on autotax_legal_private.quotes from public,anon,authenticated,service_role;

create function autotax_legal_api_private.session_owner() returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); sid text:=auth.jwt()->>'session_id';
begin
 if u is null or sid is null or sid !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
 then raise exception 'legal_session_required'; end if;
 if not exists(select 1 from auth.sessions s where s.id=sid::uuid and s.user_id=u)
 then raise exception 'legal_session_required'; end if;
 return u;
end $$;

-- Non-binding preview. The actual existing checkout RPC remains the only
-- authority for order/grant creation and all eligibility/discount limits.
-- A mismatch causes rollback of that entire transaction, not a second price engine.
create function autotax_legal_api_private.issue_quote(
 p_kind text,p_package_code text,p_mst text,p_coupon text,p_replace uuid,p_mode text,p_version text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=autotax_legal_api_private.session_owner();
 sid uuid:=(auth.jwt()->>'session_id')::uuid;
 v autotax_legal_private.policy_versions%rowtype;
 c public.autotax_discount_coupons_v119%rowtype;
 plan public.addon_package_catalog%rowtype;
 pending public.addon_orders%rowtype;
 tp public.autotax_tendoo_plans_v125%rowtype;
 amt bigint; original bigint; disc bigint:=0;
 v_coupon_code text:=nullif(upper(btrim(coalesce(p_coupon,''))),'');
 mode text:=coalesce(nullif(btrim(coalesce(p_mode,'')),''),'capacity');
 snapshot jsonb; request_scope jsonb; q autotax_legal_private.quotes%rowtype;
begin
 if p_kind is null or p_kind not in ('package','cloud','tendoo')
 or p_package_code is null or p_package_code !~ '^[A-Z0-9_]{2,24}$'
 or (v_coupon_code is not null and v_coupon_code !~ '^[A-Z0-9_-]{3,32}$')
 or mode not in ('capacity','duration')
 then raise exception 'legal_invalid_scope';end if;
 select * into v from autotax_legal_private.policy_versions where enabled and version=p_version for share;
 if not found then raise exception 'legal_policy_not_current';end if;
 -- All quote writes serialized per owner; at most 8 outstanding quotes.
 perform pg_advisory_xact_lock(hashtextextended('AT_LEGAL_QUOTE:'||u::text,0));
 delete from autotax_legal_private.quotes where owner_id=u and
 ((receipt_id is null and expires_at<clock_timestamp()) or (receipt_id is not null and expires_at<clock_timestamp()-interval '1 day'));
 if (select count(*) from autotax_legal_private.quotes where owner_id=u and receipt_id is null)>=8
 then raise exception 'legal_too_many_quotes';end if;
 if p_kind='package' then
  if p_mst is not null or p_package_code in ('DATA365','CLOUDXML30','CLOUDXML365','TENDOO365') then raise exception 'legal_invalid_scope';end if;
  select * into plan from public.addon_package_catalog where addon_package_catalog.code=p_package_code and active and archived_at is null;
  if not found or plan.price_vnd<=0 then raise exception 'package_unavailable';end if;
  if plan.family in ('mst','storage') and coalesce(plan.validity_days,0)<1 then raise exception 'mst_validity_not_configured';end if;
  if plan.family<>'mst' then mode:='capacity';end if;
  original:=plan.price_vnd;
 elsif p_kind='cloud' then
  if p_mst is null or p_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
  or p_package_code not in ('CLOUDXML30','CLOUDXML365') or v_coupon_code is not null or p_replace is not null or mode<>'capacity'
  then raise exception 'legal_invalid_scope';end if;
  if public.autotax_cloud_personal_allowed_v1(p_mst) is distinct from true then raise exception 'cloud_mst_not_authorized';end if;
  select * into plan from public.addon_package_catalog where addon_package_catalog.code=p_package_code and family='storage' and not active
   and archived_at is null and quantity=1 and price_vnd between 1000 and 100000000
   and validity_days=case p_package_code when 'CLOUDXML30' then 30 else 365 end;
  if not found then raise exception 'cloud_plan_unavailable';end if;
  select o.* into pending from public.addon_orders o join autotax_cloud_private.checkout_scope s on s.order_id=o.id
   where o.user_id=u and s.mst=p_mst and o.status='pending' and o.qr_expires_at>now()
   order by o.created_at desc limit 1;
  if found then
   if pending.package_code is distinct from plan.code then raise exception 'cloud_checkout_already_pending';end if;
   snapshot:=jsonb_build_object('package_code',pending.package_code,'amount_vnd',pending.amount_vnd,'currency',pending.currency,
    'quantity',pending.package_quantity_snapshot,'validity_days',pending.package_validity_days_snapshot,'purchase_mode',pending.mst_purchase_mode,'coupon_code',pending.coupon_code);
  end if;
  original:=plan.price_vnd;
 else
  if p_package_code<>'TENDOO365' or p_mst is null or p_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' or mode<>'capacity'
  then raise exception 'legal_invalid_scope';end if;
  if not exists(select 1 from public.addon_usage_modes where user_id=u and addon_usage_modes.mode='mst')
  then raise exception 'mst_mode_required';end if;
  if not exists(select 1 from public.addon_mst_assignments where user_id=u and mst=p_mst)
  then raise exception 'mst_not_authorized';end if;
  select * into tp from public.autotax_tendoo_plans_v125 where autotax_tendoo_plans_v125.code='TENDOO365' and active and validity_days=365
   and feature='tendoo_import_stock' and price_vnd between 1000 and 100000000;
  if not found then raise exception 'tendoo_sale_not_ready';end if;
  original:=tp.price_vnd;
 end if;
 amt:=original;
 if v_coupon_code is not null then
  select * into c from public.autotax_discount_coupons_v119 where autotax_discount_coupons_v119.code=v_coupon_code;
  if not found or not c.active or c.valid_from>now() or (c.valid_until is not null and c.valid_until<=now())
  then raise exception 'coupon_invalid_or_expired';end if;
  disc:=case when c.discount_type='percent' then floor(original::numeric*c.discount_value/100)::bigint else c.discount_value end;
  amt:=greatest(0,original-disc);
  if disc<=0 or (amt>0 and amt<1000) then raise exception 'coupon_amount_not_eligible';end if;
 end if;
 if snapshot is null then
  if p_kind='tendoo' then
   snapshot:=jsonb_build_object('package_code',p_package_code,'amount_vnd',amt,'currency','VND','validity_days',365,'coupon_code',v_coupon_code);
  else
   snapshot:=jsonb_build_object('package_code',p_package_code,'amount_vnd',amt,'currency','VND',
    'quantity',plan.quantity,'validity_days',plan.validity_days,'purchase_mode',mode,'coupon_code',v_coupon_code);
  end if;
 end if;
 if snapshot->>'currency' is distinct from 'VND' or (snapshot->>'amount_vnd')::bigint not between 0 and 100000000
 then raise exception 'legal_invalid_offer';end if;
 request_scope:=jsonb_build_object('package_code',p_package_code,'mst',p_mst,'coupon_code',v_coupon_code,'replace_order_id',p_replace,'purchase_mode',mode);
 -- Invalidate only identical unused scope in this session; no effect on prior orders.
 delete from autotax_legal_private.quotes where owner_id=u and session_id=sid and kind=p_kind and scope=request_scope and receipt_id is null;
 insert into autotax_legal_private.quotes(owner_id,session_id,policy_version,kind,scope,offer,expires_at)
 values(u,sid,v.version,p_kind,request_scope,snapshot,clock_timestamp()+interval '2 minutes') returning * into q;
 return jsonb_build_object('quote_id',q.id,'kind',q.kind,'scope',q.scope,'offer',q.offer,'policy_version',v.version,
 'terms_sha256',v.terms_sha256,'privacy_sha256',v.privacy_sha256,'expires_at',q.expires_at);
end $$;

create function autotax_legal_api_private.confirm_quote(p_quote_id uuid,p_version text,p_accepted boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=autotax_legal_api_private.session_owner(); sid uuid:=(auth.jwt()->>'session_id')::uuid;
 q autotax_legal_private.quotes%rowtype; result jsonb; r autotax_legal_private.receipts%rowtype;
 k text; tx uuid; rid uuid; v_mst text; pkg text; coupon text; repl uuid; mode text;
begin
 if p_quote_id is null or p_accepted is distinct from true then raise exception 'legal_invalid_confirmation';end if;
 select * into q from autotax_legal_private.quotes where id=p_quote_id and owner_id=u and session_id=sid for update;
 if not found then raise exception 'legal_quote_missing';end if;
 if q.policy_version is distinct from p_version then raise exception 'legal_policy_not_current';end if;
 if q.receipt_id is not null then
  select * into r from autotax_legal_private.receipts where id=q.receipt_id and owner_id=u;
  if not found then raise exception 'legal_receipt_conflict';end if;
  return jsonb_build_object('replayed',true,'receipt_id',r.id,'transaction_id',r.transaction_id,'transaction_kind',r.transaction_kind);
 end if;
 if q.expires_at<=clock_timestamp() then raise exception 'legal_quote_expired';end if;
 -- Hold the same active version through the order transaction.
 perform 1 from autotax_legal_private.policy_versions where version=q.policy_version and enabled for share;
 if not found then raise exception 'legal_policy_not_current';end if;
 pkg:=q.scope->>'package_code';v_mst:=q.scope->>'mst';coupon:=q.scope->>'coupon_code';
 repl:=(q.scope->>'replace_order_id')::uuid;mode:=q.scope->>'purchase_mode';
 if q.kind='package' then
  result:=public.autotax_create_package_order_v200(pkg,coupon,repl,mode);
  k:='package';tx:=(result->>'order_id')::uuid;
 elsif q.kind='cloud' then
  result:=public.autotax_create_cloud_order_v1(pkg,v_mst);
  k:='cloud';tx:=(result->>'order_id')::uuid;
  if not exists(select 1 from autotax_cloud_private.checkout_scope s where s.order_id=tx and s.mst=v_mst)
  then raise exception 'legal_scope_changed';end if;
 else
  if coupon is not null or repl is not null then result:=public.autotax_tendoo_checkout_v127(v_mst,coupon,repl);
  else result:=public.autotax_tendoo_checkout_v126(v_mst);end if;
  if result->'auto_activated'='true'::jsonb then
   k:='tendoo_grant';tx:=(result->>'entitlement_id')::uuid;
   if not exists(select 1 from public.autotax_tendoo_entitlements_v125 e where e.id=tx and e.user_id=u and e.mst=v_mst)
   then raise exception 'legal_scope_changed';end if;
  else
   k:='tendoo_order';tx:=(result->>'order_id')::uuid;
   if not exists(select 1 from public.autotax_tendoo_orders_v125 o where o.id=tx and o.user_id=u and o.mst=v_mst)
   then raise exception 'legal_scope_changed';end if;
  end if;
 end if;
 if result->'success' is distinct from 'true'::jsonb or tx is null then raise exception 'legal_transaction_missing';end if;
 if autotax_legal_api_private.session_owner() is distinct from u then raise exception 'legal_session_required';end if;
 -- All side effects above remain uncommitted until receipt verification succeeds.
 rid:=autotax_legal_private.record_checkout(q.policy_version,k,tx,q.offer,true);
 update autotax_legal_private.quotes set receipt_id=rid where id=q.id;
 return jsonb_build_object('replayed',false,'receipt_id',rid,'transaction_kind',k,'transaction_id',tx,'server_time',clock_timestamp(),'result',result);
end $$;

-- Restricted private definer functions, public invoker entry points.
revoke all on all functions in schema autotax_legal_api_private from public,anon,authenticated,service_role;
grant usage on schema autotax_legal_api_private to authenticated;
grant execute on function autotax_legal_api_private.issue_quote(text,text,text,text,uuid,text,text),
 autotax_legal_api_private.confirm_quote(uuid,text,boolean) to authenticated;
create function public.autotax_legal_quote_v1(p_kind text,p_package_code text,p_mst text,p_coupon text,p_replace uuid,p_mode text,p_version text)
returns jsonb language sql security invoker set search_path='' as $$
 select autotax_legal_api_private.issue_quote(p_kind,p_package_code,p_mst,p_coupon,p_replace,p_mode,p_version)
$$;
create function public.autotax_legal_confirm_v1(p_quote_id uuid,p_version text,p_accepted boolean)
returns jsonb language sql security invoker set search_path='' as $$
 select autotax_legal_api_private.confirm_quote(p_quote_id,p_version,p_accepted)
$$;
revoke all on function public.autotax_legal_quote_v1(text,text,text,text,uuid,text,text),
 public.autotax_legal_confirm_v1(uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.autotax_legal_quote_v1(text,text,text,text,uuid,text,text),
 public.autotax_legal_confirm_v1(uuid,text,boolean) to authenticated;
commit;
-- Existing legacy endpoints are NOT revoked by this candidate. Before release,
-- coordinated legacy/Add-on compatibility + enforcement and actual RPC QA required.
