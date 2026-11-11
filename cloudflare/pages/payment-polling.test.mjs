// Self-contained offline tests: no network, Supabase credentials, payments or real timers.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const customer=readFileSync(new URL('../../docs/customer.js',import.meta.url),'utf8');
const functionFromSource=name=>{
 const match=customer.match(new RegExp('function '+name+'\\([^\\n]+\\)\\{[\\s\\S]*?\\n\\}'));
 assert.ok(match,'Missing payment poll function '+name);
 return match[0];
};

test('QR payment fallback stays bounded while Realtime cuts passive status RPCs',()=>{
 const fn=new Function(functionFromSource('paymentPollingInterval')+
  '\nreturn paymentPollingInterval;')();
 assert.equal(fn('CONNECTING'),6000);
 assert.equal(fn('TIMED_OUT'),6000);
 assert.equal(fn('CHANNEL_ERROR'),6000);
 assert.equal(fn('CLOSED'),6000);
 assert.equal(fn('SUBSCRIBED'),15000);
 assert.equal(fn('SUBSCRIBED',true),10000,'Delayed bank webhook reconciles after QR expiry');
 assert.ok(60000/fn('CONNECTING') < 60000/2500);
 assert.ok(60000/fn('SUBSCRIBED') < 60000/2500);
});

test('Order polling is canceled and rearmed, never uses the wrong order',()=>{
 const timers={started:[],stopped:[],callbacks:new Map(),id:0,
  set(fn,ms){const id=++this.id;this.started.push({id,ms});this.callbacks.set(id,fn);return id},
  clear(id){this.stopped.push(id);this.callbacks.delete(id)}
 };
 const order={completed:false};
 const code=[
  'let paymentOrder=order,ordersWatch=null,checks=0;',
  'const setInterval=(fn,ms)=>timers.set(fn,ms);',
  'const clearInterval=id=>timers.clear(id);',
  'const checkPaymentStatus=()=>{checks++};',
  functionFromSource('armPaymentStatusPolling'),
  'return {arm:armPaymentStatusPolling,current:()=>ordersWatch,checks:()=>checks,removeOrder:()=>{paymentOrder=null}};'
 ].join('\n');
 const control=new Function('timers','order',code)(timers,order);
 control.arm(order,6000);
 assert.equal(timers.started[0].ms,6000);
 control.arm(order,15000);
 assert.equal(timers.started[1].ms,15000);
 assert.deepEqual(timers.stopped,[timers.started[0].id]);
 timers.callbacks.get(control.current())();
 assert.equal(control.checks(),1);
 control.arm({completed:false},6000);
 assert.equal(timers.started.length,2,'A stale order cannot trigger polling');
 order.completed=true;
 control.arm(order,6000);
 assert.equal(timers.started.length,2,'A paid order cannot trigger polling');
 order.completed=false;
 control.removeOrder();
 control.arm(order,6000);
 assert.equal(timers.started.length,2,'Closed payment dialogs must not be rearmed');
});

test('Server remains payment authority and Realtime failures restore polling',()=>{
 assert.match(customer,/client\.rpc\("autotax_my_entitlements_v118"\)/);
 assert.match(customer,/rpc\("addon_my_order_status"/);
 assert.match(customer,/\.subscribe\(status=>\{/);
 assert.match(customer,/\['CHANNEL_ERROR','TIMED_OUT','CLOSED'\]\.includes\(status\)/);
 assert.match(customer,/status==='SUBSCRIBED'/);
 assert.match(customer,/paymentOrder&&!paymentOrder\.completed\)void checkPaymentStatus\(\)/,
  'Returning customers should reconcile payments immediately');
 assert.doesNotMatch(customer,/setInterval\(\(\)=>\{void checkPaymentStatus\(\)\},2500\)/);
});
