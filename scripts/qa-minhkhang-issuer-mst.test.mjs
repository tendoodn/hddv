import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source=readFileSync(new URL('../functions/api/issuer-pdf.js',import.meta.url),'utf8');
function load(mock){
 const context={fetch:mock,AbortSignal,Uint8Array,URL};
 vm.runInNewContext(source.replaceAll('export async function','async function')+'\nglobalThis.retrieve=retrieve;',context);
 return context.retrieve;
}
for(const seller of ['0123456789','012345678901','0123456789012']){
 test('Minh Khang accepts '+seller.length+' digit MST and calls fixed issuer route',async()=>{
  const calls=[];
  const retrieve=load(async(url)=>{calls.push(url);return new Response(Uint8Array.from([37,80,68,70,45,49,46,55]))});
  const result=await retrieve({provider:'minhkhang',sellerMst:seller,providerInvoiceId:seller+'C26TABCDEF123456'});
  assert.equal(result?.kind,'pdf'); // mocked bytes, NOT a real issuer invoice
  assert.equal(calls.length,1);
  const url=new URL(calls[0]);
  assert.equal(url.origin,'https://hoadondientuvat.com');
  assert.equal(url.pathname,'/Account/GenerateFile.aspx');
  assert.equal(url.searchParams.get('type'),'pdf');
  assert.equal(url.searchParams.get('r'),'ct_'+seller+'C26T_ABCDEF123456');
 });
}
for(const seller of ['123','ABCDEFGHIJ']){
 test('Minh Khang rejects invalid MST without fetching',async()=>{
  const retrieve=load(async()=>{assert.fail('Unexpected issuer request')});
  assert.equal(await retrieve({provider:'minhkhang',sellerMst:seller,providerInvoiceId:'ABCDEF1234567890'}),null);
 });
}
test('Minh Khang rejects HTML masquerading as source PDF',async()=>{
 const retrieve=load(async()=>new Response('<html>CAPTCHA</html>',{headers:{'content-type':'application/pdf'}}));
 assert.equal(await retrieve({provider:'minhkhang',sellerMst:'0123456789',providerInvoiceId:'0123456789C26TABCDEF123456'}),null);
});
