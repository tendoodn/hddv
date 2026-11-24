-- Drop retired Team Mode tables first so their own RLS policies and FKs
-- disappear before their former authorization helpers are dropped.
-- Personal user accounts, MST profiles, invoices and license lots remain intact.
DROP TABLE IF EXISTS autotax_private.member_personal_mst_grants_v120;
DROP TABLE IF EXISTS autotax_private.team_member_usage_reset_v122;
DROP TABLE IF EXISTS autotax_private.team_mst_credentials_v119;
DROP TABLE IF EXISTS public.autotax_team_invoice_usage_v118;
DROP TABLE IF EXISTS public.autotax_team_mst_usage_v118;
DROP TABLE IF EXISTS public.autotax_team_members_v118;
DROP TABLE IF EXISTS public.autotax_teams_v118;
DROP TABLE IF EXISTS autotax_private.team_vault_key_v119;
DO $$
declare r record;
begin
 for r in
  select p.oid::regprocedure signature
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public'
   and (p.proname like 'autotax_team_%'
     or p.proname in ('autotax_member_authorize_shared_mst_v120',
       'autotax_member_personal_shared_mst_valid_v120',
       'autotax_member_revoke_shared_mst_v120'))
 loop execute format('drop function %s',r.signature); end loop;
end $$;
