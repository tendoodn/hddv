-- TEST PROTOTYPE ONLY. Not a migration; do not apply to shared staging/production.
-- Existing checkout RPC must invoke this private function inside its own transaction,
-- after producing the authoritative snapshot and before commit. No public endpoint.
begin;
create schema autotax_legal_private;
revoke all on schema autotax_legal_private from public, anon, authenticated, service_role;
create table autotax_legal_private.policy_versions (
 version text primary key check (length(version) between 1 and 64),
 terms_sha256 text not null check (terms_sha256 ~ '^[0-9a-f]{64}$'),
 privacy_sha256 text not null check (privacy_sha256 ~ '^[0-9a-f]{64}$'),
 enabled boolean not null default false,
 created_at timestamptz not null default clock_timestamp()
);
create unique index legal_one_active_policy on autotax_legal_private.policy_versions ((enabled)) where enabled;
create table autotax_legal_private.receipts (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 policy_version text not null references autotax_legal_private.policy_versions(version),
 terms_sha256 text not null check (terms_sha256 ~ '^[0-9a-f]{64}$'),
 privacy_sha256 text not null check (privacy_sha256 ~ '^[0-9a-f]{64}$'),
 accepted_at timestamptz not null default clock_timestamp(),
 purpose text not null check (purpose in ('signup','checkout')),
 transaction_kind text not null check (transaction_kind in ('signup','package','cloud','tendoo_order','tendoo_grant')),
 transaction_id uuid not null,
 amount_vnd bigint,
 offer jsonb,
 constraint legal_receipt_shape check (
  (purpose='signup' and transaction_kind='signup' and transaction_id=owner_id and amount_vnd is null and offer is null)
  or
  (purpose='checkout' and transaction_kind<>'signup' and amount_vnd is not null and amount_vnd>=0 and offer is not null and jsonb_typeof(offer)='object')
 ),
 unique(transaction_kind,transaction_id)
);
alter table autotax_legal_private.policy_versions enable row level security;
alter table autotax_legal_private.receipts enable row level security;
revoke all on all tables in schema autotax_legal_private from public, anon, authenticated, service_role;
-- No policy enabled by default: draft pages must never become effective silently.
-- Immutable version registry: insert a new version for revised content.
create function autotax_legal_private.protect_policy() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.version is distinct from old.version or new.terms_sha256 is distinct from old.terms_sha256
 or new.privacy_sha256 is distinct from old.privacy_sha256 then
  raise exception 'legal_version_immutable';
 end if;
 return new;
end;
$$;
create trigger legal_policy_immutable before update on autotax_legal_private.policy_versions
for each row execute function autotax_legal_private.protect_policy();

-- Optional AFTER INSERT auth.users trigger, activation deliberately excluded.
-- Records only the signup-time client assertion; never authorizes using metadata.
-- Legacy signup without assertion is not retroactively recorded or blocked.
create function autotax_legal_private.capture_signup() returns trigger
language plpgsql security definer set search_path='' as $$
declare v autotax_legal_private.policy_versions%rowtype;
begin
 if new.raw_user_meta_data->'terms_accepted' is distinct from 'true'::jsonb then return new; end if;
 select * into v from autotax_legal_private.policy_versions
 where enabled and version=new.raw_user_meta_data->>'terms_version' for share;
 if not found then return new; end if;
 insert into autotax_legal_private.receipts(owner_id,policy_version,terms_sha256,privacy_sha256,
  purpose,transaction_kind,transaction_id)
 values(new.id,v.version,v.terms_sha256,v.privacy_sha256,'signup','signup',new.id)
 on conflict(transaction_kind,transaction_id) do nothing;
 return new;
end;
$$;

-- Trusted database integration helper; callable only by its owner/authorized
-- DB code, not directly by the browser. Verify actual persisted transaction.
-- Confirmed offer is an exact JSON object from authoritative quote path.
-- Store only commercial fields, not MST, invoice, bank account or credentials.
create function autotax_legal_private.record_checkout(
 p_version text,p_kind text,p_id uuid,p_confirmed jsonb,p_accepted boolean
) returns uuid language plpgsql set search_path='' as $$
declare v_uid uuid:=auth.uid(); v autotax_legal_private.policy_versions%rowtype;
 actual jsonb; existing autotax_legal_private.receipts%rowtype; receipt_id uuid;
begin
 if v_uid is null or p_id is null or p_accepted is distinct from true or p_kind is null
 or p_kind not in ('package','cloud','tendoo_order','tendoo_grant')
 or p_confirmed is null or jsonb_typeof(p_confirmed)<>'object'
 or pg_column_size(p_confirmed)>2048 then
  raise exception 'legal_invalid_confirmation';
 end if;
 -- Lock policy and actual transaction identity. Do not trust caller owner/time.
 select * into v from autotax_legal_private.policy_versions where version=p_version and enabled for share;
 if not found then raise exception 'legal_policy_not_current'; end if;
 if p_kind in ('package','cloud') then
  select jsonb_build_object('package_code',o.package_code,'amount_vnd',o.amount_vnd,
    'currency',o.currency,'quantity',o.package_quantity_snapshot,'validity_days',o.package_validity_days_snapshot,
    'purchase_mode',o.mst_purchase_mode,'coupon_code',o.coupon_code)
  into actual from public.addon_orders o
  where o.id=p_id and o.user_id=v_uid and o.status in ('pending','paid')
    and (exists(select 1 from autotax_cloud_private.checkout_scope s where s.order_id=o.id))=(p_kind='cloud')
  for share of o;
 elsif p_kind='tendoo_order' then
  select jsonb_build_object('package_code',o.package_code,'amount_vnd',o.amount_vnd,
   'currency',o.currency,'validity_days',365,'coupon_code',o.coupon_code)
  into actual from public.autotax_tendoo_orders_v125 o
  where o.id=p_id and o.user_id=v_uid and o.status in ('pending','paid') for share of o;
 else
  select jsonb_build_object('package_code',e.package_code,'amount_vnd',0,'currency','VND',
   'validity_days',365,'coupon_code',r.coupon_code)
  into actual from public.autotax_tendoo_entitlements_v125 e
  join public.autotax_tendoo_coupon_redemptions_v127 r on r.entitlement_id=e.id
   and r.user_id=e.user_id and r.mst=e.mst and r.package_code=e.package_code
  where e.id=p_id and e.user_id=v_uid and e.status='active'
   and e.issued_by='coupon' and r.original_amount_vnd=r.discount_amount_vnd
  for share of e,r;
 end if;
 if actual is null then raise exception 'legal_transaction_missing'; end if;
 if actual->>'currency' is distinct from 'VND' or actual is distinct from p_confirmed then
  raise exception 'legal_offer_changed';
 end if;
 insert into autotax_legal_private.receipts(owner_id,policy_version,terms_sha256,privacy_sha256,
  purpose,transaction_kind,transaction_id,amount_vnd,offer)
 values(v_uid,v.version,v.terms_sha256,v.privacy_sha256,'checkout',p_kind,p_id,
  (actual->>'amount_vnd')::bigint,actual)
 on conflict(transaction_kind,transaction_id) do nothing returning id into receipt_id;
 if receipt_id is not null then return receipt_id; end if;
 select * into existing from autotax_legal_private.receipts where transaction_kind=p_kind and transaction_id=p_id;
 if not found or existing.owner_id is distinct from v_uid or existing.policy_version is distinct from v.version
 or existing.offer is distinct from actual then raise exception 'legal_receipt_conflict'; end if;
 return existing.id;
end;
$$;
revoke all on all functions in schema autotax_legal_private from public, anon, authenticated, service_role;
commit;
-- No auth trigger, policy seed, RPC/Edge change, grant or deployment here.
