import test from 'node:test';
import assert from 'node:assert/strict';
import {authorize} from './grant.mjs';
const mst='0123456789',subject='12345678-1234-1234-1234-123456789abc';
const make=()=>({vault_id:'vault-a',expires_at:Date.now()+60000,can_read:1,can_write:1});
const request=(op='read',body={mst,operation:op})=>new Request('https://internal/authorize',{method:'POST',headers:{Authorization:'Bearer fixture'},body:JSON.stringify(body)});
function env(rows=[make(),make()]){let i=0;return {CLOUD_GRANTS_ENABLED:'staging-approved',SUPABASE_PUBLISHABLE_KEY:'fixture',INDEX:{prepare(sql){assert.match(sql,/g.subject=\?/);return {bind(s,m){assert.equal(s,subject);assert.equal(m,mst);return {first:async()=>rows[i++]??null}}}}}}}
function fetcher(rights={allowed:true,mst,mode:'mst',reason:'ok'},user={id:subject,email_confirmed_at:'2026-11-25T00:00:00Z'}){return async url=>Response.json(url.endsWith('/auth/v1/user')?user:rights)}
test('owner must have independent active cloud grant and live MST rights',async()=>{const r=await authorize(request(),env(),fetcher());assert.equal(r.status,200);assert.equal((await r.json()).subject,subject)});
test('missing Cloud grant denied even when MST valid',async()=>assert.equal((await authorize(request(),env([]),fetcher())).status,403));
test('read-only grant cannot upload',async()=>assert.equal((await authorize(request('write'),env([{...make(),can_write:0}]),fetcher())).status,403));
test('shared MST, invoice mode, denied MST cannot access owner vault',async()=>{for(const rights of [{allowed:true,mst,mode:'mst',reason:'ok',shared_readonly:true},{allowed:true,mst,mode:'invoice',reason:'ok'},{allowed:false,mst,mode:'mst',reason:'mst_capacity_reduced'}])assert.equal((await authorize(request(),env(),fetcher(rights))).status,403)});
test('revocation during live rights check denied',async()=>assert.equal((await authorize(request(),env([make()]),fetcher())).status,403));
test('wrong MST in upstream response denied',async()=>assert.equal((await authorize(request(),env(),fetcher({allowed:true,mst:'0987654321',mode:'mst',reason:'ok'}))).status,403));
test('unverified email denied',async()=>assert.equal((await authorize(request(),env(),fetcher(undefined,{id:subject}))).status,403));
test('disabled gate and upstream error fail closed',async()=>{assert.equal((await authorize(request(),{},fetcher())).status,503);assert.equal((await authorize(request(),env(),async()=>{throw Error('timeout')})).status,503)});
