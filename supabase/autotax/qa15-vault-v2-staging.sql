-- AutoTax MST vault v2, STAGING candidate. No new object bucket or new table.
-- Metadata-only rows do not contain a fabricated Tax password.
alter table public.addon_profiles add column if not exists mst_vault_epoch integer not null default 1 check (mst_vault_epoch>=1);
alter table public.addon_mst_password_v118
 add column if not exists identity_iv text,
 add column if not exists identity_ciphertext text,
 alter column iv drop not null,
 alter column ciphertext drop not null;
alter table public.addon_mst_password_v118 drop constraint addon_mst_password_v118_key_version_check;
alter table public.addon_mst_password_v118
 add constraint mst_vault_key_epoch_v2 check (key_version>=1),
 add constraint mst_vault_password_pair_v2 check ((iv is null)=(ciphertext is null)),
 add constraint mst_vault_identity_pair_v2 check ((identity_iv is null)=(identity_ciphertext is null)),
 add constraint mst_vault_identity_length_v2 check (identity_iv is null or (length(identity_iv)=16 and length(identity_ciphertext) between 24 and 8192)),
 add constraint mst_vault_nonempty_v2 check (ciphertext is not null or identity_ciphertext is not null);
-- v1 readers must not interpret a metadata-only row as a password.
alter policy v118_select_owner on public.addon_mst_password_v118 using ((select auth.uid())=user_id and ciphertext is not null);
-- Serialize legacy REST writes with snapshot/CAS. Migrated clients must use v2.
create or replace function public.autotax_vault_write_guard_v2() returns trigger
language plpgsql security invoker set search_path='' as $$
declare u uuid; e integer;
begin
 if tg_op='DELETE' then u:=old.user_id; else u:=new.user_id; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mst-vault:'||u::text,0));
 if current_user='authenticated' then
  if auth.uid() is distinct from u then raise exception 'vault_owner_required'; end if;
  select mst_vault_epoch into e from public.addon_profiles where user_id=u;
  if coalesce(e,1)>1 then raise exception 'vault_client_upgrade_required'; end if;
  if tg_table_name='addon_mst_password_v118' and tg_op<>'DELETE' then
   if new.key_version<>1 or new.identity_iv is not null or new.identity_ciphertext is not null or new.ciphertext is null then raise exception 'vault_v2_rpc_required'; end if;
  end if;
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end $$;
create trigger autotax_vault_write_guard_v2 before insert or update or delete on public.addon_mst_password_v118
 for each row execute function public.autotax_vault_write_guard_v2();
do $$ begin
 if to_regclass('public.autotax_tendoo_identity_v1') is not null then
  execute 'create trigger autotax_vault_write_guard_v2 before insert or update or delete on public.autotax_tendoo_identity_v1 for each row execute function public.autotax_vault_write_guard_v2()';
 end if;
end $$;
create or replace function public.autotax_vault_snapshot_v2() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); e integer; r jsonb; legacy jsonb:='[]'::jsonb;
begin
 if u is null then raise exception 'authentication_required'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mst-vault:'||u::text,0));
 select mst_vault_epoch into e from public.addon_profiles where user_id=u;
 if e is null then raise exception 'vault_profile_missing'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('mst',mst,'iv',iv,'ciphertext',ciphertext,'identity_iv',identity_iv,'identity_ciphertext',identity_ciphertext,'key_version',key_version,'updated_at',updated_at) order by mst),'[]'::jsonb)
 into r from public.addon_mst_password_v118 where user_id=u;
 if e=1 and to_regclass('public.autotax_tendoo_identity_v1') is not null then
  execute 'select coalesce(jsonb_agg(jsonb_build_object(''mst'',mst,''iv'',iv,''ciphertext'',ciphertext,''key_version'',key_version,''updated_at'',updated_at) order by mst),''[]''::jsonb) from public.autotax_tendoo_identity_v1 where user_id=$1' into legacy using u;
 end if;
 return jsonb_build_object('epoch',e,'rows',r,'legacy',legacy);
end $$;
-- Atomic whole-account rotation or explicit mutation. Snapshot CAS detects
-- another device's write. The client must decrypt all retained ciphertext first.
create or replace function public.autotax_vault_replace_v2(p_expected jsonb,p_rows jsonb,p_rotate boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); actual jsonb; e integer; next_e integer; item jsonb; m text; old_row jsonb;
begin
 if u is null then raise exception 'authentication_required'; end if;
 if p_expected is null or p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>200 or p_rotate is null then raise exception 'invalid_vault_snapshot'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mst-vault:'||u::text,0));
 actual:=public.autotax_vault_snapshot_v2();
 if actual is distinct from p_expected then raise exception 'vault_snapshot_conflict'; end if;
 e:=(actual->>'epoch')::integer; next_e:=case when e=1 or p_rotate then e+1 else e end;
 if (select count(distinct v->>'mst') from jsonb_array_elements(p_rows) v)<>jsonb_array_length(p_rows) then raise exception 'invalid_vault_rows'; end if;
 for item in select value from jsonb_array_elements(p_rows) loop
  m:=item->>'mst';
  if m is null or m !~ '^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$' then raise exception 'invalid_mst'; end if;
  select value into old_row from jsonb_array_elements(actual->'rows') where value->>'mst'=m;
  if old_row is null and not exists(select 1 from public.addon_mst_assignments a where a.user_id=u and a.mst=m) and not public.autotax_share_authorized_v1(m)
    and not exists(select 1 from jsonb_array_elements(actual->'legacy') v where v->>'mst'=m) then raise exception 'mst_profile_not_saved'; end if;
  -- Shared members may store their own encrypted metadata, never a new Tax password.
  if item->>'ciphertext' is not null and coalesce(old_row->>'ciphertext','')='' and not exists(select 1 from public.addon_mst_assignments a where a.user_id=u and a.mst=m) then raise exception 'shared_mst_readonly'; end if;
 end loop;
 -- Preserve legacy data on the first upgrade. Explicit deletes happen only later.
 if e=1 and exists(select 1 from jsonb_array_elements(actual->'legacy') l where not exists(select 1 from jsonb_array_elements(p_rows) n where n->>'mst'=l->>'mst' and n->>'identity_ciphertext' is not null)) then raise exception 'legacy_identity_not_preserved'; end if;
 -- Rotation never changes the set of records or the presence of credentials.
 if p_rotate and exists(select 1 from jsonb_array_elements(actual->'rows') a where not exists(select 1 from jsonb_array_elements(p_rows) n where n->>'mst'=a->>'mst' and (n->>'ciphertext' is null)=(a->>'ciphertext' is null) and (a->>'identity_ciphertext' is null or n->>'identity_ciphertext' is not null))) then raise exception 'vault_rotation_incomplete'; end if;
 update public.addon_profiles set mst_vault_epoch=next_e where user_id=u;
 delete from public.addon_mst_password_v118 a where a.user_id=u and not exists(select 1 from jsonb_array_elements(p_rows) n where n->>'mst'=a.mst);
 for item in select value from jsonb_array_elements(p_rows) loop
  insert into public.addon_mst_password_v118(user_id,mst,iv,ciphertext,identity_iv,identity_ciphertext,key_version,updated_at)
  values(u,item->>'mst',item->>'iv',item->>'ciphertext',item->>'identity_iv',item->>'identity_ciphertext',next_e,now())
  on conflict(user_id,mst) do update set iv=excluded.iv,ciphertext=excluded.ciphertext,identity_iv=excluded.identity_iv,identity_ciphertext=excluded.identity_ciphertext,key_version=excluded.key_version,updated_at=excluded.updated_at;
 end loop;
 return public.autotax_vault_snapshot_v2();
end $$;
revoke all on function public.autotax_vault_snapshot_v2() from public,anon;
revoke all on function public.autotax_vault_replace_v2(jsonb,jsonb,boolean) from public,anon;
grant execute on function public.autotax_vault_snapshot_v2() to authenticated;
grant execute on function public.autotax_vault_replace_v2(jsonb,jsonb,boolean) to authenticated;
