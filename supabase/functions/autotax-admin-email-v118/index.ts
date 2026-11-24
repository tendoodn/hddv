import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.76.1";
const origins=new Set(["https://tracuuhoadon.top","https://www.tracuuhoadon.top","https://tracuuhoadon.pages.dev"]);
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")||"";
 const headers={"Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff",...(origins.has(origin)?{"Access-Control-Allow-Origin":origin}:{})};
 const reply=(data,status=200)=>Response.json(data,{status,headers});
 if(!origins.has(origin))return reply({error:"origin_not_allowed"},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{...headers,"Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS"}});
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 const base=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),role=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!base||!anon||!role)return reply({error:"service_not_configured"},503);
 const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token||token.length>16384)return reply({error:"login_required"},401);
 try{
  const signed=createClient(base,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:uerr}=await signed.auth.getUser(token);
  if(uerr||!user?.id)return reply({error:"invalid_session"},401);
  const {data:isAdmin,error:aerr}=await signed.rpc("addon_is_admin");
  if(aerr||isAdmin!==true||user.app_metadata?.autotax_force_password_change===true)return reply({error:"admin_required"},403);
  const raw=await req.text();if(raw.length>4096)return reply({error:"request_too_large"},413);
  const p=JSON.parse(raw),service=createClient(base,role,{auth:{persistSession:false,autoRefreshToken:false}});
  if(p.action==="status"){
   if(!Array.isArray(p.ids)||p.ids.length>5||p.ids.some(id=>typeof id!=="string"||!uuid.test(id)))return reply({error:"invalid_ids"},400);
   const users=await Promise.all([...new Set(p.ids)].map(async id=>{
    const {data,error}=await service.auth.admin.getUserById(id);
    return error||!data.user?null:{id,email_confirmed:!!data.user.email_confirmed_at,created_at:data.user.created_at};
   }));
   return reply({ok:true,users:users.filter(Boolean)});
  }
  if(p.action!=="activate"||typeof p.user_id!=="string"||!uuid.test(p.user_id))return reply({error:"invalid_action"},400);
  const id=p.user_id;if(id===user.id)return reply({error:"self_activation_not_allowed"},403);
  const {data:admin,error:check}=await service.from("addon_admins").select("user_id").eq("user_id",id).maybeSingle();
  if(check)return reply({error:"target_admin_check_failed"},503);
  if(admin)return reply({error:"target_admin_not_allowed"},403);
  const {data:target,error:terr}=await service.auth.admin.getUserById(id);
  if(terr||!target.user?.email)return reply({error:"target_not_found"},404);
  if(target.user.email_confirmed_at)return reply({ok:true,already_confirmed:true});
  const {error:logged}=await service.from("addon_audit_logs").insert({actor_id:user.id,target_user_id:id,action:"admin_email_confirmation_requested_v118",details:{method:"manual_admin_activation",mailbox_verified_by_user:false}});
  if(logged)return reply({error:"audit_failed"},503);
  const {data:updated,error:err}=await service.auth.admin.updateUserById(id,{email_confirm:true});
  if(err||!updated.user?.email_confirmed_at)return reply({error:"activation_failed"},503);
  const {error:auditError}=await service.from("addon_audit_logs").insert({actor_id:user.id,target_user_id:id,action:"admin_email_confirmed_v118",details:{method:"manual_admin_activation",mailbox_verified_by_user:false}});
  return reply({ok:true,audit_completed:!auditError});
 }catch{return reply({error:"request_failed"},500)}
});