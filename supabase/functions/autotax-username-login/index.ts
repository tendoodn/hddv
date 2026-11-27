import "jsr:@supabase/functions-js/edge-runtime.d.ts";
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const base=Deno.env.get('SUPABASE_URL')||'';
 const stagingOrigin=base==='https://vzunqerkttcctnxzmfot.supabase.co'&&
  origin==='https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev';
 const allowed=stagingOrigin||new Set(['https://tracuuhoadon.top','https://www.tracuuhoadon.top','https://tracuuhoadon.pages.dev','chrome-extension://mkiaplokedmdchiblhfgjgopbfnibhij','chrome-extension://ghcdlcpicifnmhlheopchbnjmkmlhhmg']).has(origin);
 const headers:Record<string,string>={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Headers':'apikey,content-type,authorization','Access-Control-Allow-Methods':'POST,OPTIONS'};
 if(allowed)headers['Access-Control-Allow-Origin']=origin;
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
 if(!allowed)return reply({error:'Nguồn yêu cầu không được phép.'},403);
 if(req.method==='OPTIONS')return reply({});
 if(req.method!=='POST')return reply({error:'Không hợp lệ.'},405);
 if(Number(req.headers.get('content-length')||0)>2048)return reply({error:'Yêu cầu quá lớn.'},413);
 const raw=await req.text();if(raw.length>2048)return reply({error:'Yêu cầu quá lớn.'},413);
 const {identifier,password}=(()=>{try{return JSON.parse(raw)}catch{return {}}})();
 const key=String(identifier||'').toLowerCase().trim(),pass=String(password||'');
 if(pass.length<1||pass.length>128||key.length>254)return reply({error:'Sai tên đăng nhập hoặc mật khẩu.'},401);
 const pub=Deno.env.get('SUPABASE_ANON_KEY')||'';
 const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
 if(base!=='https://vzunqerkttcctnxzmfot.supabase.co'||!pub||!secret)return reply({error:'Dịch vụ chưa sẵn sàng.'},503);
 let email=key;
 if(!key.includes('@')){
  if(!/^[a-z][a-z0-9._]{3,31}$/.test(key))return reply({error:'Sai tên đăng nhập hoặc mật khẩu.'},401);
  const result=await fetch(base+'/rest/v1/rpc/autotax_private_username_email_v130',{method:'POST',
   headers:{'apikey':secret,'Authorization':'Bearer '+secret,'Content-Type':'application/json'},
   body:JSON.stringify({p_username:key})});
  if(!result.ok)return reply({error:'Dịch vụ chưa sẵn sàng.'},503);
  email=await result.json();
 }
 if(!email)return reply({error:'Sai tên đăng nhập hoặc mật khẩu.'},401);
 const result=await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',
  headers:{'apikey':pub,'Content-Type':'application/json'},body:JSON.stringify({email,password:pass})});
 if(!result.ok)return reply({error:'Sai tên đăng nhập hoặc mật khẩu.'},result.status===429?429:401);
 return reply(await result.json());
});
