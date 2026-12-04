-- Synthetic quote/confirm integration checks; no production adapters.
begin;
insert into autotax_legal_private.policy_versions(version,terms_sha256,privacy_sha256,enabled) values('TEST',repeat('a',64),repeat('b',64),true);
insert into auth.users(id,raw_user_meta_data) values('00000000-0000-4000-8000-000000000001','{}'),('00000000-0000-4000-8000-000000000002','{}');
insert into auth.sessions values
('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001'),
('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002'),
('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001');
insert into public.addon_package_catalog values('MST30','mst',15000,1,30,true,null),('CLOUDXML30','storage',20000,1,30,false,null);
insert into public.autotax_tendoo_plans_v125 values('TENDOO365',90000,365,'tendoo_import_stock',true);
insert into public.autotax_discount_coupons_v119 values('FREE100',true,now()-interval '1 day',null,'percent',100,null),('HALF50',true,now()-interval '1 day',null,'percent',50,null);
insert into public.addon_usage_modes values('00000000-0000-4000-8000-000000000001','mst');
insert into public.addon_mst_assignments values('00000000-0000-4000-8000-000000000001','0000000000');
select set_config('test.uid','00000000-0000-4000-8000-000000000001',true);
select set_config('test.sid','10000000-0000-4000-8000-000000000001',true);
do $$
declare q jsonb; r jsonb; r2 jsonb; qid uuid; oldid uuid; n int;
begin
 -- 01: quote does not create a binding order, and normal order creates receipt.
 q:=public.autotax_legal_quote_v1('package','MST30',null,null,null,'capacity','TEST');
 qid:=(q->>'quote_id')::uuid;
 if (q->'offer'->>'amount_vnd')::bigint<>15000 or exists(select 1 from public.addon_orders) then raise exception 'quote mutated order';end if;
 -- 02: no affirmative acceptance.
 begin perform public.autotax_legal_confirm_v1(qid,'TEST',false);raise exception 'unexpected success';exception when others then if sqlerrm<>'legal_invalid_confirmation' then raise;end if;end;
 -- 03: cross-owner quote blocked.
 perform set_config('test.uid','00000000-0000-4000-8000-000000000002',true);
 perform set_config('test.sid','10000000-0000-4000-8000-000000000002',true);
 begin perform public.autotax_legal_confirm_v1(qid,'TEST',true);raise exception 'unexpected success';exception when others then if sqlerrm<>'legal_quote_missing' then raise;end if;end;
 perform set_config('test.uid','00000000-0000-4000-8000-000000000001',true);
 -- 04: same owner but different session blocked.
 perform set_config('test.sid','10000000-0000-4000-8000-000000000003',true);
 begin perform public.autotax_legal_confirm_v1(qid,'TEST',true);raise exception 'unexpected success';exception when others then if sqlerrm<>'legal_quote_missing' then raise;end if;end;
 perform set_config('test.sid','10000000-0000-4000-8000-000000000001',true);
 -- 05: wrong version blocked.
 begin perform public.autotax_legal_confirm_v1(qid,'WRONG',true);raise exception 'unexpected success';exception when others then if sqlerrm<>'legal_policy_not_current' then raise;end if;end;
 r:=public.autotax_legal_confirm_v1(qid,'TEST',true);oldid:=(r->>'transaction_id')::uuid;
 if r->'replayed' is distinct from 'false'::jsonb or (select count(*) from public.addon_orders)<>1 or (select count(*) from autotax_legal_private.receipts)<>1 then raise exception 'confirm missing';end if;
 -- 06: same quote replay never creates a second order.
 r2:=public.autotax_legal_confirm_v1(qid,'TEST',true);
 if r2->'replayed' is distinct from 'true'::jsonb or r2->>'receipt_id' is distinct from r->>'receipt_id' or (select count(*) from public.addon_orders)<>1 then raise exception 'replay duplicate';end if;
 -- 07: changed price rolls back order INSERT and replacement cancellation.
 q:=public.autotax_legal_quote_v1('package','MST30',null,null,oldid,'capacity','TEST');
 update public.addon_package_catalog set price_vnd=16000 where code='MST30';
 begin perform public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);raise exception 'unexpected success';exception when others then if sqlerrm<>'legal_offer_changed' then raise;end if;end;
 if (select count(*) from public.addon_orders)<>1 or (select status from public.addon_orders where id=oldid)<>'pending' then raise exception 'order rollback failed';end if;
 -- 08: expired quote blocked.
 update autotax_legal_private.quotes set expires_at=clock_timestamp()-interval '1 second' where id=(q->>'quote_id')::uuid;
 begin perform public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);raise exception 'unexpected success';exception when others then if sqlerrm<>'legal_quote_expired' then raise;end if;end;
 -- 09: package zero-price activation binds receipt with zero amount.
 q:=public.autotax_legal_quote_v1('package','MST30',null,'FREE100',null,'capacity','TEST');
 r:=public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);
 if (select amount_vnd from autotax_legal_private.receipts where id=(r->>'receipt_id')::uuid)<>0 then raise exception 'zero receipt';end if;
 -- 10: Cloud order reuse preserves old snapshot and receipt.
 q:=public.autotax_legal_quote_v1('cloud','CLOUDXML30','0000000000',null,null,null,'TEST');
 r:=public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);
 update public.addon_package_catalog set price_vnd=21000 where code='CLOUDXML30';
 q:=public.autotax_legal_quote_v1('cloud','CLOUDXML30','0000000000',null,null,null,'TEST');
 if (q->'offer'->>'amount_vnd')::bigint<>20000 then raise exception 'cloud snapshot';end if;
 r2:=public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);
 if r2->>'receipt_id' is distinct from r->>'receipt_id' then raise exception 'cloud reuse';end if;
 -- 11: Tendoo positive amount coupon and zero-price coupon.
 q:=public.autotax_legal_quote_v1('tendoo','TENDOO365','0000000000','HALF50',null,null,'TEST');
 r:=public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);oldid:=(r->>'transaction_id')::uuid;
 if (select amount_vnd from autotax_legal_private.receipts where id=(r->>'receipt_id')::uuid)<>45000 then raise exception 'tendoo price';end if;
 q:=public.autotax_legal_quote_v1('tendoo','TENDOO365','0000000000','FREE100',oldid,null,'TEST');
 r:=public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);
 if r->>'transaction_kind'<>'tendoo_grant' or (select amount_vnd from autotax_legal_private.receipts where id=(r->>'receipt_id')::uuid)<>0 or (select status from public.autotax_tendoo_orders_v125 where id=oldid)<>'cancelled' then raise exception 'tendoo activation';end if;
 -- 13: actual package grant and actual bank snapshot.
 if (select count(*) from public.addon_package_lots where grant_kind='paid')<>1 then raise exception 'actual grant missing';end if;
 if not exists(select 1 from public.addon_orders where status='pending' and sepay_bank_sha256 is not null) then raise exception 'bank snapshot missing';end if;
 -- 14: real coupon quota denies additional usage before any grant.
 update public.autotax_discount_coupons_v119 set max_redemptions=2 where code='FREE100';
 q:=public.autotax_legal_quote_v1('package','MST30',null,'FREE100',null,'capacity','TEST');
 n:=(select count(*) from public.addon_orders);
 begin perform public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);raise exception 'unexpected success';exception when others then if sqlerrm<>'coupon_limit_reached' then raise;end if;end;
 if (select count(*) from public.addon_orders)<>n then raise exception 'quota mutated orders';end if;
 -- 15: external legacy dispatcher header must not cancel an unquoted previous order.
 q:=public.autotax_legal_quote_v1('tendoo','TENDOO365','0000000000',null,null,null,'TEST');
 r:=public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);oldid:=(r->>'transaction_id')::uuid;
 q:=public.autotax_legal_quote_v1('tendoo','TENDOO365','0000000000',null,null,null,'TEST');
 perform set_config('request.headers',jsonb_build_object('x-autotax-checkout-fallback','v127','x-autotax-replace-order-id',oldid::text)::text,true);
 r:=public.autotax_legal_confirm_v1((q->>'quote_id')::uuid,'TEST',true);
 perform set_config('request.headers','{}',true);
 if (select status from public.autotax_tendoo_orders_v125 where id=oldid)<>'pending' then raise exception 'unquoted replacement via legacy header';end if;
 -- 12: unauthorized MST, invalidated session and direct ledger grants.
 begin perform public.autotax_legal_quote_v1('tendoo','TENDOO365','1111111111',null,null,null,'TEST');raise exception 'unexpected success';exception when others then if sqlerrm<>'mst_not_authorized' then raise;end if;end;
 delete from auth.sessions where id='10000000-0000-4000-8000-000000000001';
 begin perform public.autotax_legal_quote_v1('package','MST30',null,null,null,null,'TEST');raise exception 'unexpected success';exception when others then if sqlerrm<>'legal_session_required' then raise;end if;end;
 if has_schema_privilege('authenticated','autotax_legal_private','USAGE') or has_table_privilege('authenticated','autotax_legal_private.quotes','INSERT')
 or has_function_privilege('anon','public.autotax_legal_confirm_v1(uuid,text,boolean)','EXECUTE')
 or not has_function_privilege('authenticated','public.autotax_legal_confirm_v1(uuid,text,boolean)','EXECUTE') then raise exception 'legal grants';end if;
end $$;
select '15 grouped production-body cases passed' as result;
rollback;
