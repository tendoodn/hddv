import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../../docs/'+path,import.meta.url),'utf8');
test('Account UI: burst of refresh events coalesces and tier notifications retain group buttons',async()=>{
 const source=read('mst-share-v1.js');
 class Node {
  constructor(id){
   this.id=id;this.hidden=false;this.children=[];this.listeners={};
   this.style={};this.textContent='';this.attributes={};this.disabled=false;
   const selected=new Set();
   this.classList={
    add:key=>selected.add(key),remove:key=>selected.delete(key),
    toggle:(key,on)=>{if(on===undefined)on=!selected.has(key);on?selected.add(key):selected.delete(key);return on},
    contains:key=>selected.has(key)
   };
  }
  addEventListener(name,fn){(this.listeners[name]??=[]).push(fn)}
  setAttribute(name,value){this.attributes[name]=value}
  replaceChildren(...nodes){this.children=nodes}
  append(...nodes){this.children.push(...nodes)}
  before(...nodes){this.beforeNodes=(this.beforeNodes||[]).concat(nodes)}
  after(...nodes){this.afterNodes=(this.afterNodes||[]).concat(nodes)}
  get childElementCount(){return this.children.length}
  get textContent(){return this._textContent||this.children.map(n=>n.textContent||'').join(' ')}
  set textContent(value){this._textContent=String(value||'')}
  focus(){}
 }
 const nodes=new Map();
 const get=id=>{
  if(!nodes.has(id))nodes.set(id,new Node(id));
  return nodes.get(id);
 };
 get('autotaxSharePanel').hidden=true;
 get('atShareTab').hidden=true;
 get('atShareDetails').hidden=true;
 const events={};
 const document={
  body:get('body'),getElementById:get,createElement:tag=>new Node(tag),
  addEventListener:(name,fn)=>(events[name]??=[]).push(fn)
 };
 const fire=(name,detail)=>{for(const fn of events[name]||[])fn({detail})};
 let onAuth,session=null,capacityCalls=0,onMessage;
 const person='test-owner',group={
  id:'test-group',owner_id:person,name:'Chia sẻ kế toán',status:'active',shared_msts:[]
 };
 const second={id:'test-second',owner_id:person,name:'Bộ phận bán hàng',
  status:'active',shared_msts:['031','030']};
 let remoteGroups=[group,second];
 let assignments=[{mst:'030',mst_allowed:true},{mst:'031',mst_allowed:true}];
 const client={
  auth:{
   getSession:async()=>({data:{session}}),
   onAuthStateChange:fn=>{onAuth=fn}
  },
  rpc:async name=>{if(name==='autotax_share_capacity_v1')capacityCalls++;return ({
   data:name==='autotax_share_capacity_v1'?1:
    name==='autotax_share_groups_list_v1'?remoteGroups:
    name==='autotax_share_members_list_v1'?[
     {user_id:'member',display_name:'Thành viên',email:'example@test.invalid',status:'active',shared_msts:[]}
    ]:true,
   error:null
  })},
  from:()=>({select:()=>({eq:async()=>({data:assignments,error:null})})})
 };
 const mockedWindow={AutoTaxSharedClient:client,AutoTaxAccountRequirePaid:()=>true,AutoTaxAccountIsFree:()=>false,addEventListener:(name,fn)=>{if(name==='message')onMessage=fn}};
 mockedWindow.parent={};
 const schedule=callback=>Promise.resolve().then(callback);
 new Function('window','document','queueMicrotask','CustomEvent','confirm','location',source)(
  mockedWindow,document,schedule,class CustomEvent{},()=>true,{origin:'https://tracuuhoadon.top'}
 );
 const flush=async()=>{for(let i=0;i<35;i++)await Promise.resolve()};
 await flush();
 fire('autotax:account-panel-change',{panel:'share'});
 await flush();
 assert.equal(get('autotaxSharePanel').hidden,false,'Share remains visible while restoring a session');
 assert.equal(get('atShareTab').hidden,true,'MST tab is gated until entitlement is known');
 session={user:{id:person}};
 onAuth('INITIAL_SESSION');
 await flush();
 assert.equal(get('autotaxSharePanel').hidden,false);
 assert.equal(get('atShareTab').hidden,false);
 const first=get('atShareGroups').children[0];
 assert.ok(first?.textContent.includes('Trưởng nhóm'));
 fire('autotax-web-account-ready');
 await flush();
 assert.equal(get('atShareGroups').children[0],first,
  'Identical entitlement refresh must not replace a button during click');
 const initialCalls=capacityCalls;
 for(let i=0;i<25;i++){fire('autotax-web-account-ready');fire('autotax-web-user-ready');onAuth('TOKEN_REFRESHED',session);}
 await flush();
 assert.equal(capacityCalls-initialCalls,1,'75 refresh triggers must cause one capacity RPC');
 const stable=get('atShareGroups').children[0];
 for(let i=0;i<25;i++)onMessage({origin:'https://tracuuhoadon.top',source:mockedWindow.parent,data:{type:'autotax:account-tier-changed'}});
 assert.equal(get('atShareGroups').children[0],stable,'Tier messages must not rebuild unchanged groups');
 first.listeners.click[0]();
 await flush();
 assert.equal(get('atShareDetails').hidden,false);
 assert.equal(get('atShareGroups').children[0].classList.contains('is-open'),true);
 const openedButton=get('atShareGroups').children[0];
 remoteGroups=[second,group];
 assignments=[assignments[1],assignments[0]];
 onAuth('TOKEN_REFRESHED');
 await flush();
 assert.equal(get('atShareGroups').children[0],openedButton,
  'Token renewal and unchanged group facts must not rebuild clicked buttons');
});

