-- Synthetic disposable PostgreSQL database only. NOT a staging/production script.
-- Run setup.sql, core.sql, then tests.sql via psql -X -v ON_ERROR_STOP=1.
begin;
insert into autotax_legal_private.policy_versions(version,terms_sha256,privacy_sha256,enabled)
values('TEST',repeat('a',64),repeat('b',64),true);
create trigger legal_signup_fixture after insert on auth.users for each row
execute function autotax_legal_private.capture_signup();
insert into auth.users(id,raw_user_meta_data) values
('00000000-0000-4000-8000-000000000001','{"terms_accepted":true,"terms_version":"TEST","terms_accepted_at":"1900-01-01"}'),
('00000000-0000-4000-8000-000000000002','{}'),
('00000000-0000-4000-8000-000000000003','{"terms_accepted":true,"terms_version":"wrong"}');
do $$ begin
 if (select count(*) from autotax_legal_private.receipts)<>1 then raise exception 'signup count'; end if;
 if not exists(select 1 from autotax_legal_private.receipts where purpose='signup' and accepted_at>now()-interval '1 minute') then raise exception 'server time'; end if;
 update auth.users set raw_user_meta_data='{"terms_accepted":false}' where id='00000000-0000-4000-8000-000000000001';
 if (select count(*) from autotax_legal_private.receipts)<>1 then raise exception 'mutable metadata'; end if;
end $$;
select set_config('test.uid','00000000-0000-4000-8000-000000000001',true);
insert into public.addon_orders values
('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','MST30',15000,'VND',1,30,'capacity',null,'pending'),
('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000002','MST30',15000,'VND',1,30,'capacity',null,'pending'),
('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000001','CLOUDXML30',20000,'VND',1,30,null,null,'pending');
insert into autotax_cloud_private.checkout_scope values('00000000-0000-4000-8000-000000000013');
insert into public.autotax_tendoo_orders_v125 values('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000001','TENDOO365',90000,'VND',null,'pending');
insert into public.autotax_tendoo_entitlements_v125 values('00000000-0000-4000-8000-000000000015','00000000-0000-4000-8000-000000000001','0000000000','TENDOO365','active','coupon');
insert into public.autotax_tendoo_coupon_redemptions_v127 values('00000000-0000-4000-8000-000000000015','00000000-0000-4000-8000-000000000001','0000000000','TENDOO365','TEST100',90000,90000);
do $$
declare q jsonb:='{"package_code":"MST30","amount_vnd":15000,"currency":"VND","quantity":1,"validity_days":30,"purchase_mode":"capacity","coupon_code":null}'; a uuid;b uuid;
begin
 a:=autotax_legal_private.record_checkout('TEST','package','00000000-0000-4000-8000-000000000011',q,true);
 b:=autotax_legal_private.record_checkout('TEST','package','00000000-0000-4000-8000-000000000011',q,true);
 if a is distinct from b then raise exception 'idempotency'; end if;
 begin perform autotax_legal_private.record_checkout('TEST','package','00000000-0000-4000-8000-000000000012',q,true);raise exception 'unexpected success';
 exception when others then if sqlerrm<>'legal_transaction_missing' then raise; end if;end;
 begin perform autotax_legal_private.record_checkout('TEST','package','00000000-0000-4000-8000-000000000011',q||'{"amount_vnd":1}',true);raise exception 'unexpected success';
 exception when others then if sqlerrm<>'legal_offer_changed' then raise; end if;end;
 begin perform autotax_legal_private.record_checkout('TEST','package','00000000-0000-4000-8000-000000000011',q,false);raise exception 'unexpected success';
 exception when others then if sqlerrm<>'legal_invalid_confirmation' then raise; end if;end;
 begin perform autotax_legal_private.record_checkout('wrong','package','00000000-0000-4000-8000-000000000011',q,true);raise exception 'unexpected success';
 exception when others then if sqlerrm<>'legal_policy_not_current' then raise; end if;end;
 begin perform autotax_legal_private.record_checkout('TEST','package','00000000-0000-4000-8000-000000000013',q,true);raise exception 'unexpected success';
 exception when others then if sqlerrm<>'legal_transaction_missing' then raise; end if;end;
 perform autotax_legal_private.record_checkout('TEST','cloud','00000000-0000-4000-8000-000000000013','{"package_code":"CLOUDXML30","amount_vnd":20000,"currency":"VND","quantity":1,"validity_days":30,"purchase_mode":null,"coupon_code":null}',true);
 perform autotax_legal_private.record_checkout('TEST','tendoo_order','00000000-0000-4000-8000-000000000014','{"package_code":"TENDOO365","amount_vnd":90000,"currency":"VND","validity_days":365,"coupon_code":null}',true);
 perform autotax_legal_private.record_checkout('TEST','tendoo_grant','00000000-0000-4000-8000-000000000015','{"package_code":"TENDOO365","amount_vnd":0,"currency":"VND","validity_days":365,"coupon_code":"TEST100"}',true);
 if (select count(*) from autotax_legal_private.receipts)<>5 then raise exception 'receipt count'; end if;
 begin update autotax_legal_private.policy_versions set terms_sha256=repeat('c',64) where version='TEST';raise exception 'unexpected success';
 exception when others then if sqlerrm<>'legal_version_immutable' then raise;end if;end;
 if has_schema_privilege('anon','autotax_legal_private','USAGE') or has_schema_privilege('authenticated','autotax_legal_private','USAGE') or has_table_privilege('authenticated','autotax_legal_private.receipts','INSERT') or has_function_privilege('authenticated','autotax_legal_private.record_checkout(text,text,uuid,jsonb,boolean)','EXECUTE') then raise exception 'unexpected client grants';end if;
end $$;
select 'fixture assertions passed' as result;
rollback;
