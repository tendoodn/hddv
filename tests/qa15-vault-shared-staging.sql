-- QA15 synthetic shared MST regression. Run only in isolated staging as DB owner.
-- All test rows roll back even on success. No real customer data used.
do $qa$
declare u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); g uuid; m text:='9999999918'; code text; s jsonb; r jsonb; denied boolean;
begin
 begin
  insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data) values(u,'qa-share-'||u||'@example.invalid','authenticated','authenticated','{}','{}'),(v,'qa-share-'||v||'@example.invalid','authenticated','authenticated','{}','{}');
  select c.code into code from public.addon_package_catalog c where c.family='mst' limit 1;
  if code is null then raise exception 'qa_no_mst_catalog'; end if;
  insert into public.addon_package_lots(user_id,package_code,family,quantity,remaining,price_snapshot,expires_at) values(u,code,'mst',1,1,0,now()+interval '1 day');
  insert into public.addon_mst_assignments(user_id,mst,mst_allowed) values(u,m,true);
  insert into public.autotax_share_groups_v1(owner_id,name) values(u,'QA rollback') returning id into g;
  insert into public.autotax_share_members_v1(group_id,user_id,status,shared_msts) values(g,v,'active',array[m]);
  insert into public.addon_mst_password_v118(user_id,mst,iv,ciphertext,key_version) values(u,m,repeat('A',16),repeat('B',32),1);
  perform set_config('request.jwt.claim.sub',v::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  if not public.autotax_share_authorized_v1(m) then raise exception 'qa_share_fixture_invalid'; end if;
  s:=public.autotax_vault_snapshot_v2();
  if jsonb_array_length(s->'rows')<>0 or exists(select 1 from public.addon_mst_password_v118 where user_id=u) then raise exception 'qa_shared_read_leak'; end if;
  denied:=false;
  begin perform public.autotax_vault_replace_v2(s,jsonb_build_array(jsonb_build_object('mst',m,'iv',repeat('A',16),'ciphertext',repeat('X',32))),false);
  exception when others then if sqlerrm='shared_mst_readonly' then denied:=true; else raise; end if; end;
  if not denied then raise exception 'qa_shared_password_write_allowed'; end if;
  r:=public.autotax_vault_replace_v2(s,jsonb_build_array(jsonb_build_object('mst',m,'identity_iv',repeat('C',16),'identity_ciphertext',repeat('D',32))),false);
  if (r->>'epoch')::int<>2 or r->'rows'->0->>'ciphertext' is not null then raise exception 'qa_shared_metadata_invalid'; end if;
  if exists(select 1 from public.addon_mst_password_v118 where user_id=u) then raise exception 'qa_shared_read_leak_after_upgrade'; end if;
  execute 'reset role';
  if not exists(select 1 from public.addon_mst_password_v118 where user_id=u and mst=m and ciphertext=repeat('B',32)) then raise exception 'qa_owner_changed'; end if;
  raise exception using errcode='ZX001',message='qa_success_rollback';
 exception when sqlstate 'ZX001' then null;
 end;
end $qa$;
