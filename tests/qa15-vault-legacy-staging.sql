-- QA15 legacy import test: staging ONLY, synthetic data and schema rolled back.
-- The fixture matches the observed production column types, FK and length
-- checks; owner policies consolidated for testing. No real data copied.
do $qa$
declare u uuid:=gen_random_uuid(); m text:='9999999921'; m2 text:='9999999922'; s jsonb; r jsonb; denied boolean;
begin
 begin
  if to_regclass('public.autotax_tendoo_identity_v1') is not null then raise exception 'qa_expected_legacy_absent'; end if;
  create table public.autotax_tendoo_identity_v1(user_id uuid not null references auth.users(id) on delete cascade,mst text not null check(mst ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'),iv text not null check(length(iv)=16),ciphertext text not null check(length(ciphertext) between 24 and 8192),key_version smallint not null default 1 check(key_version=1),updated_at timestamptz not null default now(),primary key(user_id,mst));
  alter table public.autotax_tendoo_identity_v1 enable row level security;
  create policy qa_legacy_owner on public.autotax_tendoo_identity_v1 for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
  grant select,insert,update,delete on public.autotax_tendoo_identity_v1 to authenticated;
  create trigger autotax_vault_write_guard_v2 before insert or update or delete on public.autotax_tendoo_identity_v1 for each row execute function public.autotax_vault_write_guard_v2();
  insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data) values(u,'qa-legacy-'||u||'@example.invalid','authenticated','authenticated','{}','{}');
  insert into public.addon_mst_assignments(user_id,mst) values(u,m),(u,m2);
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  insert into public.addon_mst_password_v118(user_id,mst,iv,ciphertext) values(u,m,repeat('A',16),repeat('B',32));
  insert into public.autotax_tendoo_identity_v1(user_id,mst,iv,ciphertext) values(u,m,repeat('C',16),repeat('D',32)),(u,m2,repeat('E',16),repeat('F',32));
  s:=public.autotax_vault_snapshot_v2();
  if (s->>'epoch')::int<>1 or jsonb_array_length(s->'rows')<>1 or jsonb_array_length(s->'legacy')<>2 then raise exception 'qa_snapshot'; end if;
  denied:=false;
  begin perform public.autotax_vault_replace_v2(s,s->'rows',false); exception when others then if sqlerrm='legacy_identity_not_preserved' then denied:=true; else raise; end if; end;
  if not denied then raise exception 'qa_incomplete_import_allowed'; end if;
  r:=public.autotax_vault_replace_v2(s,jsonb_build_array((s->'rows'->0)||jsonb_build_object('identity_iv',repeat('C',16),'identity_ciphertext',repeat('D',32)),jsonb_build_object('mst',m2,'identity_iv',repeat('E',16),'identity_ciphertext',repeat('F',32))),false);
  if (r->>'epoch')::int<>2 or jsonb_array_length(r->'rows')<>2 or jsonb_array_length(r->'legacy')<>0 then raise exception 'qa_import'; end if;
  if r->'rows'->0->>'ciphertext'<>repeat('B',32) or r->'rows'->1->>'ciphertext' is not null then raise exception 'qa_password_corruption'; end if;
  denied:=false;
  begin update public.autotax_tendoo_identity_v1 set ciphertext=repeat('Z',32) where user_id=u and mst=m; exception when others then if sqlerrm='vault_client_upgrade_required' then denied:=true; else raise; end if; end;
  if not denied then raise exception 'qa_legacy_write_allowed'; end if;
  execute 'reset role';
  if (select count(*) from public.autotax_tendoo_identity_v1 where user_id=u)<>2 then raise exception 'qa_legacy_deleted'; end if;
  raise exception using errcode='ZX001',message='qa_success_rollback';
 exception when sqlstate 'ZX001' then null;
 end;
end $qa$;
