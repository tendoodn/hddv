import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../../docs/tendoo365-checkout-v126.js',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../../docs/user/index.html',import.meta.url),'utf8');
test('TENDOO365 UI only mounts on User and uses server catalog, never hardcoded price',()=>{
 assert.match(html,/id="tendoo365SaleContainer"/);
 assert.match(html,/src="\/tendoo365-checkout-v126\.js\?v=20261117p15c"/);
 assert.match(source,/autotax_tendoo_catalog_v126/);
 assert.match(source,/validity_days===365/);
 assert.match(source,/autotax_tendoo_entitlement_v125/);
 assert.match(source,/grant\?\.allowed===true&&grant\.mst===mst/);
 assert.match(source,/root\.style\.display=session\?'grid':'none'/);
 assert.doesNotMatch(source,/price_vnd:99000/);
});
test('Inactive server plan renders disabled purchase; no checkout, no QR, no provider mutations',async()=>{
 const appended=[],events={},calls=[];
 function node(tag){
  return {tag,children:[],disabled:false,hidden:false,textContent:'',
   append(...items){this.children.push(...items)},
   addEventListener(type,fn){this.listeners??={};this.listeners[type]=fn},
   set className(value){this._className=value},get className(){return this._className},
   style:{}};
 }
 const root=node('root');
 const client={
  rpc:async name=>{calls.push(name);if(name==='autotax_tendoo_catalog_v126')
   return {data:{code:'TENDOO365',feature:'tendoo_import_stock',validity_days:365,price_vnd:99000,active:false}};
   throw Error('unapproved rpc '+name)},
  auth:{getSession:async()=>({data:{session:{user:{id:'qa-user'}}}}),onAuthStateChange:fn=>{events.auth=fn}},
  functions:{invoke:async()=>{throw Error('checkout forbidden')}},
  from:()=>{throw Error('ledger read without order')}
 };
 const ctx={window:{AutoTaxSharedClient:client},document:{
  getElementById:key=>key==='tendoo365SaleContainer'?root:null,
  createElement:node},setTimeout,clearInterval,URL,Number,Error,Date,console};
 vm.createContext(ctx);vm.runInContext(source,ctx);
 await new Promise(resolve=>setTimeout(resolve,5));
 const button=root.children[0].children.at(-1);
 assert.equal(button.disabled,true);
 assert.equal(button.textContent,'Chưa mở thanh toán');
 assert.deepEqual(calls,['autotax_tendoo_catalog_v126']);
 button.listeners.click();
 await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(calls.length,1,'inactive plan must not call checkout or order/ledger APIs');
});
test('Active checkout is server-scoped to one MST and cannot trust browser payment status',()=>{
 assert.match(source,/if\(plan\.active!==true\)throw Error/);
 assert.match(source,/autotax-tendoo-checkout-v126/);
 assert.match(source,/body:\{mst\}/);
 assert.match(source,/\^TDO\[0-9A-F\]\{14\}\$/);
 assert.match(source,/\.from\('autotax_tendoo_orders_v125'\)/);
 assert.match(source,/\.select\('status'\)\.eq\('id',orderId\)\.maybeSingle\(\)/);
 assert.doesNotMatch(source,/\.update\(|\.insert\(|\.upsert\(/);
});
