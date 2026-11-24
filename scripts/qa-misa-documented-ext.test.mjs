import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../functions/api/issuer-pdf.js',import.meta.url),'utf8');
const token='X'.repeat(55)+'ABC12345'+'END';
const response=(body,status=200,type='application/octet-stream')=>new Response(body,{status,headers:{'content-type':type}});
const scenarios=[
 ['direct PDF',()=>[response('%PDF-1.7')],1,true],
 ['empty PDF retries documented route',()=>[response(''),response(token,200,'text/plain'),response('%PDF-1.7')],3,true],
 ['CAPTCHA HTML stops',()=>[response('<html>CAPTCHA</html>',200,'text/html')],1,false],
 ['denial stops',()=>[response('',403)],1,false],
 ['rate limit stops',()=>[response('',429)],1,false],
 ['invalid ext stops',()=>[response(''),response('too short',200,'text/plain')],2,false],
 ['HTML token stops',()=>[response(''),response('<html>'+token,200,'text/html')],2,false],
 ['oversized token stops',()=>[response(''),response('X'.repeat(4097),200,'text/plain')],2,false],
 ['final HTML is not PDF',()=>[response(''),response(token,200,'text/plain'),response('<html>')],3,false],
];
for(const [name,makeReplies,count,success] of scenarios)test(name,async()=>{
 const calls=[],replies=makeReplies();
 const ctx={URL,AbortSignal,Uint8Array,TextDecoder,fetch:async(url)=>{calls.push(url);return replies.shift()}};
 vm.runInNewContext(src.replaceAll('export async function','async function')+'\nglobalThis.retrieve=retrieve;',ctx);
 const result=await ctx.retrieve({provider:'misa',code:'FIXTURE1234'});
 assert.equal(calls.length,count);
 assert.equal(Boolean(result),success);
 if(count===3){
  const u=new URL(calls[2]);
  assert.equal(u.origin,'https://download.meinvoice.vn');
  assert.equal(u.pathname,'/downloadhandler.ashx');
  assert.equal(u.searchParams.get('ext'),'ABC12345');
  assert.equal(u.searchParams.get('code'),'FIXTURE1234');
 }
});
