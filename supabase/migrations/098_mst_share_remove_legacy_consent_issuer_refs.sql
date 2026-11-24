CREATE OR REPLACE FUNCTION public.autotax_issuer_footer_capture_v3(p_records jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_user uuid := auth.uid();
 rec jsonb;
 v_received integer := 0; v_registered integer := 0;
 v_skipped integer := 0; v_rejected integer := 0;
 v_mst text; v_form text; v_series text; v_number text;
 v_provider text; v_provider_mst text; v_url text; v_code text;
 v_buyer text; v_seller text; v_secret text;
 v_provider_key text; v_matching_key text; v_changed integer;
begin
 if v_user is null then raise exception 'authentication_required'; end if;
 if jsonb_typeof(p_records) is distinct from 'array'
    or jsonb_array_length(p_records)>100 then
   raise exception 'invalid_sample_batch';
 end if;
 select secret into v_secret from autotax_private.issuer_reference_key_v1 where slot=1;
 if v_secret is null then raise exception 'registry_key_missing'; end if;
 for rec in select value from jsonb_array_elements(p_records) loop
  v_mst := btrim(coalesce(rec->>'session_mst',''));
  v_form := btrim(coalesce(rec->>'form_code',''));
  v_series := left(btrim(coalesce(rec->>'series','')),100);
  v_number := left(btrim(coalesce(rec->>'invoice_number','')),80);
  if v_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
      or v_form !~ '^(hddt|mtt):[A-Za-z0-9]+$' or v_number='' then
    v_rejected := v_rejected+1; continue;
  end if;
  -- A stored sample must correspond to an actually authorized invoice read.
  if not (
    exists (select 1 from public.addon_invoice_seen_v117 x
      where x.user_id=v_user and x.mst=v_mst and x.form_code=v_form
        and x.series=v_series and x.invoice_number=v_number)
  ) then
    v_rejected := v_rejected+1; continue;
  end if;

  v_provider := nullif(left(btrim(coalesce(rec->>'provider_name','')),180),'');
  v_provider_mst := nullif(btrim(coalesce(rec->>'provider_mst','')),'');
  if v_provider_mst is not null and
      v_provider_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' then
    v_provider_mst := null;
  end if;
  v_url := nullif(btrim(coalesce(rec->>'lookup_url','')),'');
  if v_url is not null and
     (length(v_url)>2048 or
      v_url !~* '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/|[?#]|$)' or
      position('@' in split_part(v_url,'/',3))>0) then
    v_url := null;
  end if;
  v_code := nullif(left(btrim(coalesce(rec->>'lookup_code','')),200),'');
  if v_provider is null and v_provider_mst is null and
      v_url is null and v_code is null then
    v_skipped := v_skipped+1; continue;
  end if;
  v_buyer := nullif(btrim(coalesce(rec->>'buyer_mst','')),'');
  v_seller := nullif(btrim(coalesce(rec->>'seller_mst','')),'');
  if v_buyer is not null and v_buyer !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' then
    v_buyer := null;
  end if;
  if v_seller is not null and v_seller !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' then
    v_seller := null;
  end if;
  v_received := v_received+1;

  v_provider_key := case when v_provider_mst is not null
     then 'mst:' || v_provider_mst
    when v_provider is not null
     then 'name:' || lower(regexp_replace(btrim(v_provider),'[[:space:]]+',' ','g'))
    when v_url is not null
     then 'host:' || lower(split_part(split_part(v_url,'/',3),':',1))
    else 'invoice:' || v_mst || ':' || v_form || ':' ||
      v_series || ':' || v_number end;

  -- If the first scan had a name but no provider MST, reuse its row when
  -- a later scan discovers the MST, instead of creating a duplicate supplier.
  v_matching_key := null;
  select p.provider_key into v_matching_key
  from autotax_private.issuer_provider_best_v4 p
  where p.provider_key=v_provider_key
     or (v_provider_mst is not null and p.provider_mst=v_provider_mst)
     or (v_provider is not null and p.provider_name is not null and
         lower(btrim(p.provider_name))=lower(btrim(v_provider)))
  order by (p.provider_key=v_provider_key) desc, p.updated_at desc
  limit 1;
  v_provider_key := coalesce(v_matching_key,v_provider_key);

  -- Replace the full five-field sample in place; never append history.
  -- Quality dominance: lookup link cannot disappear and 2/3 -> 1/3
  -- is rejected. 2/3 -> 2/3 can use the newest values while incomplete.
  insert into autotax_private.issuer_provider_best_v4 as saved
   (provider_key,session_mst,form_code,series,invoice_number,
    provider_name,provider_mst,lookup_url,lookup_code_cipher,buyer_mst,
    seller_mst,source_kind,captured_by)
  values
   (v_provider_key,v_mst,v_form,v_series,v_number,
    v_provider,v_provider_mst,v_url,
    case when v_code is null then null
     else extensions.pgp_sym_encrypt(v_code,v_secret,'cipher-algo=aes256') end,
    v_buyer,v_seller,'pdf_footer',v_user)
  on conflict (provider_key) do update set
    session_mst=excluded.session_mst,
    form_code=excluded.form_code,
    series=excluded.series,
    invoice_number=excluded.invoice_number,
    provider_name=excluded.provider_name,
    provider_mst=coalesce(excluded.provider_mst,saved.provider_mst),
    lookup_url=excluded.lookup_url,
    lookup_code_cipher=excluded.lookup_code_cipher,
    buyer_mst=excluded.buyer_mst,
    seller_mst=excluded.seller_mst,
    source_kind='pdf_footer',
    captured_by=excluded.captured_by,
    updated_at=now()
  where
    -- Once the five fields are complete, NEVER change them automatically.
    (saved.provider_name is null or saved.lookup_url is null or
     saved.lookup_code_cipher is null or saved.buyer_mst is null or
     saved.seller_mst is null)
    -- Never discard an existing name or lookup URL.
    and (saved.provider_name is null or excluded.provider_name is not null)
    and (saved.lookup_url is null or excluded.lookup_url is not null)
    -- The PDF triple must be at least as complete as the stored one.
    and (
     (excluded.lookup_code_cipher is not null)::int +
     (excluded.buyer_mst is not null)::int +
     (excluded.seller_mst is not null)::int
    ) >= (
     (saved.lookup_code_cipher is not null)::int +
     (saved.buyer_mst is not null)::int +
     (saved.seller_mst is not null)::int
    )
    and (
      saved.provider_name is distinct from excluded.provider_name
      or saved.lookup_url is distinct from excluded.lookup_url
      or saved.buyer_mst is distinct from excluded.buyer_mst
      or saved.seller_mst is distinct from excluded.seller_mst
      or coalesce(case when saved.lookup_code_cipher is null then null
        else extensions.pgp_sym_decrypt(saved.lookup_code_cipher,v_secret) end,'')
        is distinct from coalesce(v_code,'')
      or saved.source_kind='legacy_reference'
      or saved.provider_mst is null and excluded.provider_mst is not null
    );
  get diagnostics v_changed = row_count;
  if v_changed>0 then
    v_registered := v_registered+1;
  else
    v_skipped := v_skipped+1;
  end if;
 end loop;
 return jsonb_build_object('received',v_received,'registered',v_registered,
   'skipped',v_skipped,'rejected',v_rejected,'pending',0);
end
$function$;

CREATE OR REPLACE FUNCTION public.autotax_issuer_reference_capture_v1(p_records jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid:=auth.uid();
 rec jsonb; received int:=0; changed int:=0; registered int:=0;
 pending int:=0; rejected int:=0; affected int;
 issuer text; v_session_mst text; v_form text; v_series text; v_number text;
 seller text; buyer text; link text; code text; v_source_type text; v_key text;
begin
 if u is null then raise exception 'authentication_required'; end if;
 if jsonb_typeof(p_records) is distinct from 'array'
   or jsonb_array_length(p_records)>100 then
  raise exception 'invalid_sample_batch';
 end if;
 select secret into v_key from autotax_private.issuer_reference_key_v1 where slot=1;
 if v_key is null then raise exception 'registry_key_missing'; end if;

 for rec in select value from jsonb_array_elements(p_records) loop
  v_session_mst:=regexp_replace(coalesce(rec->>'session_mst',''),'[^0-9]','','g');
  issuer:=regexp_replace(coalesce(rec->>'issuer_mst',''),'[^0-9]','','g');
  v_form:=left(btrim(coalesce(rec->>'form_code','')),100);
  v_series:=left(btrim(coalesce(rec->>'series','')),100);
  v_number:=left(btrim(coalesce(rec->>'invoice_number','')),80);

  if v_session_mst !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$'
    or v_form !~ '^(hddt|mtt):[A-Za-z0-9]+$'
    or v_number = '' then
    rejected:=rejected+1;continue;
  end if;
  -- No client-reported invoice may be stored without this authenticated user's
  -- prior server-verified read. This is identical to the quota claim tuple.
  if not (
    exists(select 1 from public.addon_invoice_seen_v117 x
     where x.user_id=u and x.mst=v_session_mst and x.form_code=v_form
       and x.series=v_series and x.invoice_number=v_number)
  ) then rejected:=rejected+1;continue;end if;
  received:=received+1;
  seller:=nullif(regexp_replace(coalesce(rec->>'seller_mst',''),'[^0-9]','','g'),'');
  buyer:=nullif(regexp_replace(coalesce(rec->>'buyer_mst',''),'[^0-9]','','g'),'');
  if seller is not null and seller !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' then seller:=null;end if;
  if buyer is not null and buyer !~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' then buyer:=null;end if;
  link:=nullif(btrim(coalesce(rec->>'lookup_url','')),'');
  if link is not null and (length(link)>2048
    or link !~* '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/|[?#]|$)'
    or position('@' in split_part(link,'/',3))>0) then link:=null;end if;
  code:=nullif(btrim(coalesce(rec->>'secret_code','')),'');
  if code is not null and length(code)>200 then code:=null;end if;
  v_source_type:=lower(btrim(coalesce(rec->>'source_type','ledger')));
  if v_source_type not in ('xml','json','ledger') then v_source_type:='ledger'; end if;

  if issuer ~ '^([0-9]{10}|[0-9]{12}|[0-9]{13})$' then
    insert into autotax_private.issuer_reference_v1
      (issuer_mst,lookup_url,seller_mst,buyer_mst,secret_cipher,first_invoice,captured_by)
    values(issuer,link,seller,buyer,
      case when code is null then null else extensions.pgp_sym_encrypt(code,v_key,'cipher-algo=aes256') end,
      v_form||' / '||v_series||' / '||v_number,u)
    on conflict(issuer_mst) do update set
      lookup_url=coalesce(autotax_private.issuer_reference_v1.lookup_url,excluded.lookup_url),
      seller_mst=coalesce(autotax_private.issuer_reference_v1.seller_mst,excluded.seller_mst),
      buyer_mst=coalesce(autotax_private.issuer_reference_v1.buyer_mst,excluded.buyer_mst),
      secret_cipher=coalesce(autotax_private.issuer_reference_v1.secret_cipher,excluded.secret_cipher),
      updated_at=now()
    where
      (autotax_private.issuer_reference_v1.lookup_url is null and excluded.lookup_url is not null)
      or (autotax_private.issuer_reference_v1.seller_mst is null and excluded.seller_mst is not null)
      or (autotax_private.issuer_reference_v1.buyer_mst is null and excluded.buyer_mst is not null)
      or (autotax_private.issuer_reference_v1.secret_cipher is null and excluded.secret_cipher is not null);
    get diagnostics affected=row_count;
    changed:=changed+affected;registered:=registered+1;
    delete from autotax_private.issuer_reference_pending_v2 p
      where p.session_mst=v_session_mst and p.form_code=v_form
        and p.series=v_series and p.invoice_number=v_number;
  else
    insert into autotax_private.issuer_reference_pending_v2
      (session_mst,form_code,series,invoice_number,lookup_url,seller_mst,buyer_mst,
        secret_cipher,captured_by,source_type)
    values(v_session_mst,v_form,v_series,v_number,link,seller,buyer,
      case when code is null then null else extensions.pgp_sym_encrypt(code,v_key,'cipher-algo=aes256') end,
      u,v_source_type)
    on conflict on constraint issuer_reference_pending_v2_pkey do update set
      lookup_url=coalesce(autotax_private.issuer_reference_pending_v2.lookup_url,excluded.lookup_url),
      seller_mst=coalesce(autotax_private.issuer_reference_pending_v2.seller_mst,excluded.seller_mst),
      buyer_mst=coalesce(autotax_private.issuer_reference_pending_v2.buyer_mst,excluded.buyer_mst),
      secret_cipher=coalesce(autotax_private.issuer_reference_pending_v2.secret_cipher,excluded.secret_cipher),
      source_type=case
       when autotax_private.issuer_reference_pending_v2.source_type='ledger' then excluded.source_type
       else autotax_private.issuer_reference_pending_v2.source_type end,
      updated_at=now();
    get diagnostics affected=row_count;
    changed:=changed+affected;pending:=pending+1;
  end if;
 end loop;
 return jsonb_build_object('received',received,'registered',registered,
   'pending',pending,'rejected',rejected,'inserted_or_completed',changed);
end
$function$;

CREATE OR REPLACE FUNCTION public.autotax_mst_consent_decide_v128(p_mst text, p_grant boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid:=auth.uid(); m text:=regexp_replace(coalesce(p_mst,''),'[^0-9]','','g');
 v_grant jsonb;v_allowed boolean;v_existing boolean;v_current text[];
begin
 if u is null then raise exception 'authentication_required';end if;
 if m !~ '^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$' or p_grant is null
 then raise exception 'invalid_mst_or_choice';end if;
 perform pg_advisory_xact_lock(hashtextextended('consent-mst:'||u::text||':'||m,0));
 select exists(select 1 from public.addon_mst_assignments
   where user_id=u and mst=m and mst_allowed=true)
    or public.autotax_share_authorized_v1(m)
 into v_allowed;
 if v_allowed then return jsonb_build_object('mst',m,'allowed',true,'already_allowed',true);end if;
 select exists(select 1 from public.autotax_mst_consent_v128 where user_id=u and mst=m) into v_existing;
 if v_existing then return public.autotax_mst_consent_status_v128(m);end if;
 if p_grant then
   -- Do not consume the consent forever before the actual MST grant has
   -- succeeded. This RPC respects per-account capacity and trial registry,
   -- independent of the user's current invoice/MST mode.
   insert into public.addon_mst_assignments(user_id,mst,mst_allowed)
   values(u,m,false) on conflict(user_id,mst) do nothing;
   select coalesce(array_agg(a.mst order by a.mst),array[]::text[])
   into v_current from public.addon_mst_assignments a
   where a.user_id=u and a.mst_allowed;
   v_grant:=public.addon_set_allowed_msts_v115(v_current||array[m]);
   if (v_grant->>'success')::boolean is distinct from true then
     raise exception 'mst_grant_failed';
   end if;
 end if;
 insert into public.autotax_mst_consent_v128(user_id,mst,choice) values(u,m,p_grant);
 return jsonb_build_object('mst',m,'allowed',p_grant,'asked',true,'choice',p_grant);
end $function$;

CREATE OR REPLACE FUNCTION public.autotax_mst_consent_status_v128(p_mst text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();m text:=regexp_replace(coalesce(p_mst,''),'[^0-9]','','g');v_allowed boolean:=false;v_asked boolean:=false;v_choice boolean;
begin
 if u is null then raise exception 'authentication_required'; end if;
 if m !~ '^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$' then raise exception 'invalid_mst';end if;
 select exists(select 1 from public.addon_mst_assignments a
   where a.user_id=u and a.mst=m and a.mst_allowed=true)
    or public.autotax_share_authorized_v1(m)
 into v_allowed;
 select true,choice into v_asked,v_choice from public.autotax_mst_consent_v128
 where user_id=u and mst=m;
 return jsonb_build_object('mst',m,'allowed',v_allowed,
  'asked',coalesce(v_asked,false),'choice',v_choice,
  'should_ask',not v_allowed and not coalesce(v_asked,false));
end;
$function$;
