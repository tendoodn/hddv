import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {handle} from './worker.mjs';
import {onRequest} from '../../functions/api/tendoo-journal.js';

const id = n => '00000000-0000-4000-8000-00000000000' + n;
const scope={userId:id(1),mst:'0123456789',tendooAccountId:id(2),storeId:id(3),businessId:id(4)};
const identity=JSON.stringify([scope.userId,scope.mst,'invoice','0987654321','C26TAA','1']);
const uploadURL='https://cdn.example.invalid/fixture.png?signature=example';
const sourceHash=createHash('sha256').update(uploadURL).digest('hex');

function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(readFileSync(new URL('./001-journal.sql',import.meta.url),'utf8'));
  const objects=new Map();
  const env={CLOUD_TENDOO_JOURNAL_ENABLED:'staging-approved',SUPABASE_PUBLISHABLE_KEY:'fixture',
    INDEX:{prepare(sql){return {bind(...params){return {first:async()=>db.prepare(sql).get(...params)}}}}},
    JOURNAL:{async get(key){return objects.has(key)?{json:async()=>JSON.parse(objects.get(key))}:null},
      async put(key,value){assert.ok(!objects.has(key));objects.set(key,value);return {key};}},
  };
  const provider={personal:true,entitled:true,authStatus:200,storeId:scope.storeId,
    voucher:{voucherId:'123',imageUrls:[uploadURL],extractStatus:'SUCCESS',totalProducts:2,linkedProducts:1},
    order:{id:id(5),purchase_order_code:'NH005',business_id:id(4),purchase_order_status:'processing',payment_status:'un_paid',
      supplier_id:id(7),supplier_info:{id:id(7),contact_name:'Fixture',tax_code:'0987654321'}},
  };
  const upstream=async (href,options)=>{
    const url=new URL(href),path=url.pathname;
    assert.equal(options.redirect,'manual');
    if (url.hostname==='vzunqerkttcctnxzmfot.supabase.co') {
      assert.match(options.headers.Authorization,/^Bearer auto-/);
      if(path==='/auth/v1/user')return Response.json({id:scope.userId,email_confirmed_at:'2020-01-01'}, {status:provider.authStatus});
      assert.deepEqual(JSON.parse(options.body),{p_mst:scope.mst});
      if(path.endsWith('autotax_cloud_personal_allowed_v1'))return Response.json(provider.personal);
      assert.ok(path.endsWith('autotax_tendoo_entitlement_v125'));
      return Response.json({allowed:provider.entitled,mode:'mst',mst:scope.mst,package_code:'TENDOO365',
        feature:'tendoo_import_stock',validity_days:365,expires_at:'2099-01-01'});
    }
    assert.equal(url.hostname,'apiv3.tendoo.vn');
    assert.match(options.headers.Authorization,/^Bearer tendoo-/);
    assert.equal(options.method,'GET');
    if(path==='/user/v2/auth/info')
      return Response.json({data:{account:{id:scope.tendooAccountId},business_info:{
        current_role:{business_id:scope.businessId},current_store:{id:provider.storeId,store_phone:'0900000000'},
      }}});
    if(path==='/business/v3/stores/'+scope.storeId)
      return Response.json({data:{id:scope.storeId,store_phone:'+84 900000000'}});
    assert.equal(options.headers['x-business-id'],scope.businessId);
    if(path.endsWith('/ai-vouchers/123'))return Response.json({data:provider.voucher});
    assert.equal(path,'/warehouse/v2/purchase-orders/detail');
    return Response.json({data:provider.order});
  };
  const request = (body,binding=env)=>handle(new Request('https://internal/v1/tendoo-journal',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer auto-00000000000000000000',
      'X-AutoTax-Tendoo-Authorization':'Bearer tendoo-0000000000000000000'},
    body:JSON.stringify({scope,identity,...body}),
  }),binding,upstream);
  return {request,provider,objects};
}

test('authenticated batch checks live personal entitlement and exact supplier scope',async t=>{
  const {request,provider}=fixture(t);
  const batch={action:'read',identities:[identity,identity]};
  assert.equal((await request(batch,{})).status,503);
  const response=await request(batch);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{items:[{identity,version:0,pending:null,record:null}]});
  for(const body of [{...batch,scope:{...scope,storeId:id(8)}}, {...batch,identities:[identity.replace(id(1),id(8))]}])
    assert.ok([400,403].includes((await request(body)).status));
  provider.personal=false;
  assert.equal((await request(batch)).status,403);
  provider.personal=true;provider.entitled=false;
  assert.equal((await request(batch)).status,403);
  provider.entitled=true;provider.authStatus=401;
  assert.equal((await request(batch)).status,403);
});

test('one device sends and independent evidence is visible on a second read',async t=>{
  const {request,provider,objects}=fixture(t);
  const claims=await Promise.all([request({action:'claim',version:0,operation:'upload_ticket'}),
    request({action:'claim',version:0,operation:'upload_ticket'})]);
  assert.deepEqual(claims.map(x=>x.status).sort(),[200,409]);
  const {version,attempt}=await claims.find(x=>x.status===200).json();
  const sent=await (await request({action:'sent',version,attempt})).json();
  const bound=await (await request({action:'bind-upload',version:sent.version,attempt,sourceHash})).json();
  assert.equal((await request({action:'bind-upload',version:bound.version,attempt,sourceHash})).status,409);
  provider.voucher.imageUrls=['https://different.example.invalid/fixture.png'];
  const observe={action:'observe',version:bound.version,ticketId:'123',state:'CANCELLED'};
  assert.equal((await request(observe)).status,409);
  assert.equal(objects.size,0);
  provider.voucher.imageUrls=[uploadURL];
  const saved=await (await request(observe)).json();
  assert.equal(saved.record.state,'LINKING_REQUIRED');
  assert.equal(saved.record.manualLinkRequired,true);
  const reader=await (await request({action:'read',identities:[identity]})).json();
  assert.deepEqual(reader.items[0],{identity,...saved});
  assert.doesNotMatch(JSON.stringify([...objects]),/signature|https:\/\/|bearer/i);
  assert.equal((await request({action:'claim',operation:'create_order',explicitIntent:true,version:saved.version})).status,409);
  assert.equal((await request({action:'claim',operation:'cancel_paid_order',version:saved.version})).status,409);
  provider.voucher.linkedProducts=provider.voucher.totalProducts;
  const linked=await (await request({action:'observe',version:saved.version})).json();
  assert.equal(linked.record.state,'TICKET_ALL_LINKED');
  assert.equal(linked.record.manualLinkRequired,true);
  const observed={action:'observe',version:linked.version};
  assert.equal((await (await request(observed)).json()).version,linked.version);
  assert.equal(objects.size,2);
  const order=await (await request({action:'claim',operation:'create_order',version:linked.version,explicitIntent:true})).json();
  const orderSent=await (await request({action:'sent',version:order.version,attempt:order.attempt})).json();
  provider.voucher.appVoucherCode='NH005';
  provider.voucher.purchaseOrderId=id(5);
  const draft=await (await request({action:'observe',version:orderSent.version})).json();
  assert.equal(draft.record.state,'DRAFT_SAVED');
  provider.order.purchase_order_status='completed';provider.order.payment_status='paid';provider.order.transaction_id=id(6);
  const paid=await (await request({action:'observe',version:draft.version})).json();
  assert.equal(paid.record.state,'IMPORTED');
  assert.equal(paid.record.originalPaymentId,id(6));
  provider.order.purchase_order_status='cancelled';provider.order.payment_status='payment_cancelled';
  assert.equal((await request({action:'observe',version:paid.version})).status,409);
});

test('Pages forwards only the two authorizations on the exact protected origin',async()=>{
  const host='https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev';
  const extension='chrome-extension://'+'a'.repeat(32);
  const env={CLOUD_TENDOO_WEB_ORIGIN:host,CLOUD_TENDOO_ADDON_ORIGIN:extension,
    CLOUD_TENDOO_JOURNAL_ENABLED:'staging-approved',CLOUD_TENDOO_JOURNAL:{async fetch(url,options){
      assert.equal(url,'https://internal/v1/tendoo-journal');
      assert.equal(options.headers.get('Cookie'),null);
      assert.equal(options.headers.get('X-AutoTax-Tendoo-Authorization'),'Bearer tendoo');
      assert.equal(options.headers.get('Authorization'),'Bearer auto');
      return Response.json({items:[]});
    }}};
  const request=(where,origin)=>new Request(where+'/api/tendoo-journal',{method:'POST',body:'{}',headers:{
    Origin:origin,Authorization:'Bearer auto','X-AutoTax-Tendoo-Authorization':'Bearer tendoo',Cookie:'fixture'}});
  assert.equal((await onRequest({request:request('https://tracuuhoadon.top',extension),env})).status,503);
  assert.equal((await onRequest({request:request(host,'https://else.invalid'),env})).status,403);
  assert.equal((await onRequest({request:request(host,extension),env})).status,200);
});
