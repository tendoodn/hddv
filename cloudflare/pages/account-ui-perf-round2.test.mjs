import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../../docs/'+path,import.meta.url),'utf8');
const tick=async()=>{for(let i=0;i<3;i++)await new Promise(setImmediate)};
class Node {
 constructor(){this.children=[];this.listeners={};this.style={};this.dataset={};this.hidden=false;this.value='';this.textContent='';this.classList={toggle(){}}}
 addEventListener(n,f){(this.listeners[n]??=[]).push(f)}
 append(...x){this.children.push(...x)}
 replaceChildren(...x){this.children=x}
 get childElementCount(){return this.children.length}
 setAttribute(){}
 focus(){}
}
test('Support inbox loads only when active, retains identical DOM, forces reload and fences owner change',async()=>{
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)};
 const docEvents={},winEvents={};
 const doc={readyState:'complete',hidden:false,documentElement:{dataset:{atEmbeddedPanel:'account'}},getElementById:get,createElement:()=>new Node(),querySelectorAll:()=>[],addEventListener:(n,f)=>(docEvents[n]??=[]).push(f)};
 const win={parent:{document:{documentElement:{dataset:{atView:'settings'}},getElementById:()=>({hidden:false})}},addEventListener:(n,f)=>(winEvents[n]??=[]).push(f)};
 let owner='A',onAuth,calls=0,storageCalls=0,delay=false,release;
 const rows=u=>[{id:u,created_at:'2026-11-30T01:00:00Z',body:'message '+u,replies:[]}];
 const client={auth:{getSession:async()=>({data:{session:{user:{id:owner}}}}),onAuthStateChange:f=>onAuth=f},rpc:async n=>{assert.equal(n,'addon_feedback_my_inbox');calls++;const u=owner;if(delay){delay=false;return new Promise(resolve=>release=()=>resolve({data:rows(u)}))}return {data:rows(u)}},storage:{from:()=>({list:async()=>{storageCalls++;return {data:[]}}})}};
 new Function('window','document','client','location','queueMicrotask',read('customer-feedback.js'))(win,doc,client,{origin:'https://tracuuhoadon.top'},queueMicrotask);
 await tick();assert.equal(calls,0);
 const panel=()=>{for(const f of docEvents['autotax:account-panel-change']||[])f({detail:{panel:'inbox'}})};
 doc.documentElement.dataset.atEmbeddedPanel='inbox';
 for(let i=0;i<20;i++)panel();
 await tick();assert.equal(calls,1);assert.equal(storageCalls,1);
 const box=get('feedbackInboxList'),first=box.children[0];
 panel();await tick();assert.equal(calls,2);assert.equal(box.children[0],first);assert.equal(storageCalls,1);
 get('feedbackInboxRefresh').listeners.click[0]();await tick();assert.notEqual(box.children[0],first);assert.equal(storageCalls,2);
 delay=true;panel();await tick();assert.ok(release);
 owner='B';onAuth('SIGNED_IN',{user:{id:owner}});assert.equal(box.children.length,0);
 await tick();const b=box.children[0];assert.equal(b.children[0].children[1].textContent,'message B');
 release();await tick();assert.equal(box.children[0],b);
 doc.documentElement.dataset.atEmbeddedPanel='account';let before=calls;onAuth('TOKEN_REFRESHED',{user:{id:owner}});await tick();assert.equal(calls,before);
});
test('Cloud catalog coalesces requests, refreshes after bounded TTL, and discards stale scope',async()=>{
 const source=read('customer.js'),start=source.indexOf('let cloudOfferRequest='),end=source.indexOf('if(cloudCheckoutEnabled()){',start);
 assert.ok(start>=0&&end>start);
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)};
 get('cloudPackagePanel').hidden=true;
 let now=1000,scope={userId:'A',mst:'1234567890'},calls=0,release;
 const rpc=async()=>{calls++;return new Promise(resolve=>release=resolve)};
 const plan=[{code:'CLOUDXML30',days:30,priceVnd:10000}];
 const cardFactory=source.slice(source.indexOf('function packageCard('),source.indexOf('window.AutoTaxPackageCard=packageCard'));
 const makeText=(parent,tag,text)=>{const node=new Node();node.tag=tag;node.textContent=text;parent.append(node);return node};
 const refresh=new Function('$','cloudCheckoutEnabled','activeCloudCheckoutScope','rpc','addText','vnMoney','buy','Date','document',cardFactory+source.slice(start,end)+'\nreturn refreshCloudOffers;')(get,()=>true,()=>scope,rpc,makeText,String,()=>{}, {now:()=>now},{createElement:()=>Object.assign(new Node(),{classList:{add(){}}})});
 const first=refresh();const concurrent=Array.from({length:20},()=>refresh());assert.equal(calls,1);assert.ok(concurrent.every(p=>p===first));release(plan);await Promise.all([first,...concurrent]);
 const offer=get('cloudPackageOffers').children[0];
 assert.deepEqual(offer.children.map(child=>child.tag),['h3','p','strong','p','button']);
 await refresh();assert.equal(get('cloudPackageOffers').children[0],offer);
 now+=30001;const second=refresh();assert.equal(calls,2);const late=release;
 scope={userId:'B',mst:'9876543210'};const third=refresh();assert.equal(calls,3);release(plan);await third;const current=get('cloudPackageOffers').children[0];
 late([]);await second;assert.equal(get('cloudPackageOffers').children[0],current);
});
