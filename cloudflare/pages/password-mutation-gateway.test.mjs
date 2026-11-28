import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {handlePasswordMutation} from './password-mutation-gateway.mjs';
const web='https://password-test.example.pages.dev', auth='https://vzunqerkttcctnxzmfot.supabase.co', key='sb_publishable_fixture';
const env={AUTOTAX_PASSWORD_WEB_ORIGIN:web,AUTOTAX_PASSWORD_GUARD_ENABLED:'staging-approved',AUTOTAX_PASSWORD_SUPABASE_URL:auth,AUTOTAX_PASSWORD_SUPABASE_KEY:key};
const pass='password', hash=createHash('sha1').update(pass).digest('hex').toUpperCase();
const request=(op,body,options={})=>new Request((options.url||web)+'/api/account-password?op='+op,{method:op==='update'?'PUT':'POST',headers:{origin:options.origin||web,apikey:options.key||key,'content-type':'application/json',authorization:'Bearer fake.test.jwt'},body:JSON.stringify(body)});
const testFetch=(leaked, calls)=>async (url,options)=>{calls.push({url,options});return url.startsWith('https://api.pwnedpasswords.com/')?new Response(hash.slice(5)+':'+(leaked?10:0)):Response.json({ok:true});};
test('reject leaked before every auth mutation',async()=>{
  for (const [op,body] of [['signup',{email:'fixture@example.test',password:pass}],['update',{password:pass}],['complete',{action:'complete',new_password:pass}]]) {
    const calls=[];const response=await handlePasswordMutation(request(op,body),env,{fetcher:testFetch(true,calls)});
    assert.equal(response.status,422);assert.equal((await response.json()).code,'password_leaked');assert.equal(calls.length,1);
  }
});
test('only staging mutation after successful lookup',async()=>{
  for (const [op,body,path] of [['signup',{email:'fixture@example.test',password:pass},'/auth/v1/signup'],['update',{password:pass},'/auth/v1/user'],['complete',{action:'complete',new_password:pass},'/functions/v1/autotax-admin-password-reset']]) {
    const calls=[];const response=await handlePasswordMutation(request(op,body),env,{fetcher:testFetch(false,calls)});
    assert.equal(response.status,200);assert.equal(calls.length,2);assert.equal(calls[1].url,auth+path);assert.deepEqual(JSON.parse(calls[1].options.body),body);assert.equal(response.headers.get('cache-control'),'no-store');
  }
});
test('disabled, prod, foreign origin, wrong key, admin action and outage do not mutate',async()=>{
  for (const [req,config,status] of [[request('signup',{password:pass}),{},503],[request('signup',{password:pass},{url:'https://tracuuhoadon.top'}),env,503],[request('signup',{password:pass},{origin:'https://evil.example'}),env,403],[request('signup',{password:pass},{key:'wrong'}),env,403],[request('complete',{action:'reset',new_password:pass}),env,400]]) {
    const response=await handlePasswordMutation(req,config,{fetcher:()=>assert.fail('unexpected upstream')});assert.equal(response.status,status);
  }
  const calls=[];const res=await handlePasswordMutation(request('update',{password:pass}),env,{fetcher:async url=>{calls.push(url);return new Response('',{status:502})}});assert.equal(res.status,503);assert.equal(calls.length,1);
});
