import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {createJournal,journalCoordinates} from './journal.mjs';

const scope={subject:'00000000-0000-4000-8000-000000000001',taxId:'0123456789',
  tendooAccountId:'00000000-0000-4000-8000-000000000002',storeId:'00000000-0000-4000-8000-000000000003',
  businessId:'00000000-0000-4000-8000-000000000004'};
const order={ticketId:'123',poId:'00000000-0000-4000-8000-000000000005',poCode:'NH001'};
const originalPaymentId='00000000-0000-4000-8000-000000000006';
const identity=JSON.stringify([scope.subject,scope.taxId,'key','9876543210','C26TAA','1']);
const conflict={message:'journal_conflict',status:409};

async function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(readFileSync(new URL('./001-journal.sql',import.meta.url),'utf8'));
  const index={prepare(query){return {bind(...args){return {first:async()=>db.prepare(query).get(...args)}}}}};
  const data=new Map();
  const bucket={get:async(key)=>data.has(key)?{json:async()=>JSON.parse(data.get(key))}:null,
    async put(key,value,options){assert.equal(options.onlyIf.get('if-none-match'),'*');assert.ok(!data.has(key));data.set(key,value);return {key};}};
  let time=100_000;
  return {store:createJournal(index,bucket,()=>time),tick:(ms)=>{time+=ms},data,key:await journalCoordinates(scope,identity)};
}

test('simulated two devices allow one claim and never replace a sent attempt on timeout',async t=>{
  const {store,tick,key}=await fixture(t);
  const attempts=await Promise.allSettled([store.claim(key,0,'upload_ticket'),store.claim(key,0,'upload_ticket')]);
  assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);
  const first=attempts.find(result=>result.status==='fulfilled').value;
  tick(61_000);
  const afterExpiry=await store.claim(key,first.version,'upload_ticket');
  await assert.rejects(store.markSent(key,first.version,first.attempt),conflict);
  const sent=await store.markSent(key,afterExpiry.version,afterExpiry.attempt);
  tick(999_999);
  await assert.rejects(store.claim(key,sent.version,'upload_ticket'),conflict);
  await assert.rejects(store.release(key,sent.version,afterExpiry.attempt),conflict);
  assert.equal((await store.read(key)).pending,'upload_ticket');
  const created=await store.publish(key,sent.version,{ticketId:order.ticketId,state:'TICKET_CREATED',bearer:'never persisted'});
  assert.equal(created.record.bearer,undefined);
  assert.equal(created.pending,null);
  await assert.rejects(store.claim(key,created.version,'upload_ticket'),conflict);
});

test('manual SKU pause persists and paid cancellation requires the exact original payment',async t=>{
  const {store,key,data}=await fixture(t);
  const claimed=await store.claim(key,0,'upload_ticket');
  const sent=await store.markSent(key,claimed.version,claimed.attempt);
  const linking=await store.publish(key,sent.version,{ticketId:order.ticketId,state:'LINKING_REQUIRED'});
  const linked=await store.publish(key,linking.version,{ticketId:order.ticketId,state:'TICKET_ALL_LINKED'});
  assert.equal(linked.record.manualLinkRequired,true);
  await assert.rejects(store.claim(key,linked.version,'create_order'),conflict);
  const create=await store.claim(key,linked.version,'create_order',true);
  const created=await store.markSent(key,create.version,create.attempt);
  const imported=await store.publish(key,created.version,{...order,state:'IMPORTED',originalPaymentId});
  const cancel=await store.claim(key,imported.version,'cancel_paid_order');
  const cancelSent=await store.markSent(key,cancel.version,cancel.attempt);
  await assert.rejects(store.publish(key,cancelSent.version,{...order,state:'CANCELLED',originalPaymentId}),conflict);
  await assert.rejects(store.publish(key,cancelSent.version,{...order,state:'CANCELLED',originalPaymentId:scope.storeId,
    originalPaymentCancelled:true}),conflict);
  const cancelled=await store.publish(key,cancelSent.version,{...order,state:'CANCELLED',originalPaymentId,originalPaymentCancelled:true});
  assert.equal(cancelled.record.originalPaymentId,originalPaymentId);
  await assert.rejects(store.publish(key,imported.version,{...order,state:'IMPORTED'}),conflict);
  await assert.rejects(store.publish(key,cancelled.version,{...order,state:'IMPORTED'}),conflict);
  assert.ok([...data.keys()].every(key=>key.startsWith('tendoo-journal/v1/')&&!key.includes(scope.taxId)));
  assert.ok(await store.claim(key,cancelled.version,'upload_ticket'));
});

test('same invoice key resolves to different coordinates across user, MST and Tendoo store', async()=>{
  const standard=await journalCoordinates(scope,identity);
  for (const key of ['subject','taxId','storeId','tendooAccountId','businessId']){
    const modified={...scope,[key]:key==='taxId'?'1111111111':'00000000-0000-4000-8000-000000000010'};
    const ownIdentity=JSON.stringify([modified.subject,modified.taxId,...JSON.parse(identity).slice(2)]);
    assert.notEqual((await journalCoordinates(modified,ownIdentity))[0],standard[0]);
    if (key==='subject'||key==='taxId') await assert.rejects(journalCoordinates(modified,identity), {status:400});
  }
});
