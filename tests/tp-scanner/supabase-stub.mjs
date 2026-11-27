// Test-only stand-in for https://esm.sh/@supabase/supabase-js (served by Playwright routing):
// one signed-in leader with an empty group, so the TP Office UI renders without network.
const G='00000000-0000-4000-8000-0000000000bb';
const user={id:'00000000-0000-4000-8000-0000000000aa',email:'qa@example.test',app_metadata:{}};
const session={access_token:'local-test-session',user};
const tables={
 tp_members:[{user_id:user.id,group_id:G,role:'leader',email:user.email,created_at:'2026-11-27T00:00:00Z'}],
 tp_groups:[{id:G,name:'Nhóm thử nghiệm',created_by:user.id}],
 tp_records:[],tp_invites:[],tp_mysign_schools:[],tp_mysign_teachers:[]
};
function query(table){
 const rows=tables[table]||[];
 const done=data=>Promise.resolve({data,error:null,count:Array.isArray(data)?data.length:null});
 const builder=new Proxy({},{get(_,key){
  if(key==='then')return (ok,no)=>done(rows).then(ok,no);
  if(key==='maybeSingle')return ()=>done(rows[0]||null);
  if(key==='single')return ()=>done(rows[0]||null);
  return ()=>builder;
 }});
 return builder;
}
export function createClient(){
 return {
  auth:{
   getUser:async()=>({data:{user},error:null}),
   getSession:async()=>({data:{session},error:null}),
   onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
   signOut:async()=>({error:null}),
   updateUser:async()=>({data:{user},error:null})
  },
  from:query,
  rpc:async()=>({data:null,error:null}),
  storage:{from:()=>({download:async()=>({data:null,error:{message:'not found'}}),list:async()=>({data:[],error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})}
 };
}
