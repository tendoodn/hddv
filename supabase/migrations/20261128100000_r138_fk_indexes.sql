-- R138 gói 9: covering indexes for foreign keys flagged by the Supabase advisor
-- (unindexed_foreign_keys). Additive only; tables missing in an environment are skipped.
-- Rollback: drop index if exists <schema>.<name>;
do $$
declare r record;
begin
 for r in select * from (values
  ('autotax_private','chat_messages_v1','recipient'),
  ('autotax_private','sepay_one_time_trial_v204','user_id'),
  ('public','autotax_tendoo_admin_access_v126','updated_by'),
  ('public','autotax_tendoo_completed_invoices_v125','mutation_id'),
  ('public','autotax_tendoo_coupon_redemptions_v127','coupon_code'),
  ('public','autotax_tendoo_entitlements_v125','package_code'),
  ('public','autotax_tendoo_feature_grants_v125','granted_by'),
  ('public','autotax_tendoo_orders_v125','package_code'),
  ('public','autotax_tendoo_store_bindings_v125','verified_by')) v(s,t,c)
 loop
  if to_regclass(format('%I.%I',r.s,r.t)) is not null then
   execute format('create index if not exists %I on %I.%I(%I)',r.t||'_'||r.c||'_idx',r.s,r.t,r.c);
  end if;
 end loop;
end $$;
