-- AutoTax: replace legacy team consumption in three public API contracts.
-- MST sharing does not debit a group quota and does not provide invoice-package grants.
create or replace function public.autotax_my_entitlements_v118() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 v_base jsonb; v_shared jsonb; v_numbers jsonb;
 v_mode text; v_mst boolean; v_invoice boolean; v_own_mst bigint; v_invoice_left bigint;
 v_options jsonb;
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 v_base:=public.autotax_personal_entitlements_v119();
 v_shared:=coalesce(public.autotax_share_profiles_v1(),'[]'::jsonb);
 select coalesce(jsonb_agg(distinct item->>'mst'),'[]'::jsonb) into v_numbers
  from jsonb_array_elements(v_shared) item where item->>'mst' is not null;
 v_own_mst:=coalesce((v_base#>>'{packages,mst,active_quantity}')::bigint,0);
 v_invoice_left:=coalesce((v_base#>>'{packages,invoice,remaining}')::bigint,0);
 v_mst:=v_own_mst>0 or jsonb_array_length(v_shared)>0;
 v_invoice:=v_invoice_left>0;
 v_mode:=coalesce((select mode from public.addon_usage_modes where user_id=auth.uid()),v_base->>'mode','mst');
 if v_mode='mst' and not v_mst and v_invoice then v_mode:='invoice'; end if;
 if v_mode='invoice' and not v_invoice and v_mst then v_mode:='mst'; end if;
 v_options:=case when v_mst and v_invoice then '["mst","invoice"]'::jsonb
     when v_mst then '["mst"]'::jsonb
     when v_invoice then '["invoice"]'::jsonb
     else jsonb_build_array(v_mode) end;
 return v_base||jsonb_build_object(
  'mode',v_mode,'mode_options',v_options,
  'available_mst',v_mst,'available_invoice',v_invoice,
  'share_profiles',v_shared,'share_mst_allowed',v_numbers,
  'allowed',case when v_mode='mst' then v_mst
    else coalesce((v_base->>'allowed')::boolean,false) end,
  'can_download_new_invoices',
    (coalesce((v_base->>'can_download_new_invoices')::boolean,false)
      or (v_mode='mst' and v_mst))
 );
end $$;

create or replace function public.autotax_verify_session_mst_v118(p_mst text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_mst text:=regexp_replace(coalesce(p_mst,''),'[^0-9]','','g');
 v_personal jsonb;
begin
 if auth.uid() is null then raise exception 'authentication_required';end if;
 v_personal:=public.autotax_personal_verify_mst_v119(v_mst);
 if v_personal->>'reason'='password_change_required' then return v_personal;end if;
 if v_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' then return v_personal;end if;
 if coalesce((v_personal->>'allowed')::boolean,false) then return v_personal;end if;
 if public.autotax_share_authorized_v1(v_mst) then
  return jsonb_build_object('allowed',true,'mode','mst','mst',v_mst,
   'source','mst_share','reason','ok','shared_readonly',true);
 end if;
 return v_personal;
end $$;

create or replace function public.autotax_claim_invoice_quota_v118(p_items jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); item jsonb; v_mst text; v_form text; v_series text; v_number text;
 personal_items jsonb:='[]'::jsonb; shared_items jsonb:='[]'::jsonb;
 personal_result jsonb:='{}'::jsonb; denied_items jsonb:='[]'::jsonb;
 can_use_personal boolean; v_shared_new integer:=0; v_shared_seen integer:=0;
 v_personal_denied integer:=0;
begin
 if u is null then raise exception 'authentication_required';end if;
 if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'invalid_items';end if;
 if jsonb_array_length(p_items)>250 then raise exception 'too_many_invoice_items';end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,774219));
 for item in select value from jsonb_array_elements(p_items) loop
  v_mst:=regexp_replace(coalesce(item->>'mst',''),'[^0-9]','','g');
  v_form:=left(trim(coalesce(item->>'form_code','')),100);
  v_series:=left(trim(coalesce(item->>'series','')),100);
  v_number:=left(trim(coalesce(item->>'invoice_number','')),100);
  if v_mst~'^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
     and v_form<>'' and v_number<>''
     and public.autotax_share_authorized_v1(v_mst) then
   if exists(select 1 from public.addon_invoice_seen_v117 si
     where si.user_id=u and si.mst=v_mst and si.form_code=v_form
       and si.series=v_series and si.invoice_number=v_number) then
     v_shared_seen:=v_shared_seen+1;
   else
     v_shared_new:=v_shared_new+1;
   end if;
   insert into public.addon_invoice_seen_v117(user_id,mst,form_code,series,invoice_number,first_mode)
   values(u,v_mst,v_form,v_series,v_number,'mst') on conflict do nothing;
   shared_items:=shared_items||jsonb_build_array(item);
  else
   personal_items:=personal_items||jsonb_build_array(item);
  end if;
 end loop;
 if jsonb_array_length(personal_items)>0 then
  select exists(select 1 from public.addon_package_lots l
    where l.user_id=u and l.family in ('mst','invoice')
    and (l.expires_at is null or l.expires_at>now()))
   into can_use_personal;
  if can_use_personal then
    personal_result:=public.autotax_personal_claim_invoice_quota_v119(personal_items);
  else
    denied_items:=personal_items;
    v_personal_denied:=jsonb_array_length(personal_items);
  end if;
 end if;
 return jsonb_build_object(
  'deducted',coalesce((personal_result->>'deducted')::integer,0),
  'personal_deducted',coalesce((personal_result->>'deducted')::integer,0),
  'shared_reads',v_shared_new,
  'previously_deducted',coalesce((personal_result->>'previously_deducted')::integer,0)+v_shared_seen,
  'recorded_without_charge',coalesce((personal_result->>'recorded_without_charge')::integer,0)+v_shared_new,
  'denied',coalesce((personal_result->>'denied')::integer,0)+v_personal_denied,
  'allowed_items',coalesce(personal_result->'allowed_items','[]'::jsonb)||shared_items,
  'denied_items',coalesce(personal_result->'denied_items','[]'::jsonb)||denied_items,
  'mode',coalesce(personal_result->>'mode','mst')
 );
end $$;
