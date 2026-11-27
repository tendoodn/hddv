-- Staging-only synthetic test. Run after the candidate SQL inside the same
-- explicit transaction, then roll back both schema and fixture.
DO $fixture$
DECLARE
 actor uuid:=gen_random_uuid();
 other_actor uuid:=gen_random_uuid();
 sid uuid:=gen_random_uuid();
 mst text:='9999999999873';
 claims text;
 value jsonb;
BEGIN
 IF has_function_privilege('anon','public.autotax_cloud_paid_snapshot_v1(text)','EXECUTE') THEN RAISE EXCEPTION 'anon_execute'; END IF;
 INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data)
 VALUES(actor,'authenticated','authenticated','xml-release-'||actor||'@example.invalid',now(),'{}','{}'),
       (other_actor,'authenticated','authenticated','xml-release-'||other_actor||'@example.invalid',now(),'{}','{}');
 INSERT INTO auth.sessions(id,user_id,not_after) VALUES(sid,actor,now()+interval '1 hour');
 claims:=jsonb_build_object('sub',actor,'role','authenticated','session_id',sid)::text;
 PERFORM set_config('request.jwt.claims',claims,true);
 SET LOCAL ROLE authenticated;
 value:=public.autotax_cloud_paid_snapshot_v1(mst);
 IF value IS DISTINCT FROM jsonb_build_object('state','never_enrolled','mst',mst) THEN RAISE EXCEPTION 'new_mst'; END IF;
 IF public.autotax_cloud_paid_snapshot_v1('123') IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'malformed_mst'; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',other_actor,'role','authenticated','session_id',sid)::text,true);
 SET LOCAL ROLE authenticated;
 IF public.autotax_cloud_paid_snapshot_v1(mst) IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'wrong_session_owner'; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',claims,true);
 INSERT INTO public.addon_package_lots(user_id,package_code,family,quantity,remaining,price_snapshot,starts_at,expires_at,grant_kind)
 VALUES(actor,'MST1','mst',1,1,0,now(),now()+interval '1 day','paid');
 INSERT INTO public.addon_mst_assignments(user_id,mst,mst_allowed) VALUES(actor,mst,true);
 INSERT INTO autotax_cloud_private.paid_entitlements(user_id,mst,version,active,expires_at)
 VALUES(actor,mst,1,true,now()+interval '1 hour');
 SET LOCAL ROLE authenticated;
 value:=public.autotax_cloud_paid_snapshot_v1(mst);
 IF value->>'mst' IS DISTINCT FROM mst OR value->>'capBytes' IS DISTINCT FROM '1000000000' THEN RAISE EXCEPTION 'active_paid_mst'; END IF;
 RESET ROLE;
 UPDATE autotax_cloud_private.paid_entitlements AS e SET expires_at=now()-interval '1 second' WHERE e.user_id=actor;
 SET LOCAL ROLE authenticated;
 IF public.autotax_cloud_paid_snapshot_v1(mst) IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'expired_right'; END IF;
 RESET ROLE;
 UPDATE autotax_cloud_private.paid_entitlements AS e SET active=false,expires_at=now()+interval '1 hour' WHERE e.user_id=actor;
 SET LOCAL ROLE authenticated;
 IF public.autotax_cloud_paid_snapshot_v1(mst) IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'revoked_right'; END IF;
 RESET ROLE;
 UPDATE auth.sessions AS s SET not_after=now()-interval '1 second' WHERE s.id=sid;
 SET LOCAL ROLE authenticated;
 IF public.autotax_cloud_paid_snapshot_v1('9999999999874') IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'expired_session'; END IF;
 RESET ROLE;
END
$fixture$;
