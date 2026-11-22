import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext, Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const html=read('docs/signin/index.html');
const layout=read('docs/signin/v4-auth-fixed-height-v10.js');
const auth=read('docs/signin/signin-auth-v1.js');
const css=read('docs/assets/signin-auth-r18.css');
const scene02=read('docs/assets/signin-scene2-active-motion-r16.js');
for(const code of [layout,auth,scene02])new Script(code);
for(const marker of [
  'signin-auth-r18.css?v=20261122-r18',
  'signin-auth-v1.js?v=20261122-authswipe18',
  'v4-auth-fixed-height-v10.js?v=20261122-static18',
  'signin-scene2-active-motion-r16.js?v=20261122-gentle17'
])assert(html.includes(marker),'Missing R18 asset: '+marker);
assert(css.includes('.at-auth-fixed-header'));
assert(css.includes('.at-auth-shared-title'));
assert(css.includes('.at-auth-fixed-back'));
assert(css.includes('.signin-preview-links'));
assert(css.includes('flex:0 0 38px'));
assert(css.includes('font-size:13.23px!important'));
assert(css.includes('font-size:12.13px!important'));
assert(css.includes('font-size:11.03px!important'));
assert(css.includes('font-size:13.23px!important'));
assert(css.includes('.at-auth-title-mote'));
assert(auth.includes('AutoTaxAuthFixedHeader?.setScreen(id,changed&&motionEnabled)'));
assert(auth.includes('stage.getBoundingClientRect().height'));
assert(!auth.includes('startViewTransition'));
assert(!css.includes('.device-monitor')&&!css.includes('.float-card-one'));
const ids=['webLoginForm','webSignupDialog','webForgotDialog',
 'webResetSentDialog','webNewPasswordDialog'];
const names=['Chào mừng quay lại!','Đăng ký','Quên mật khẩu',
 'Kiểm tra email của bạn','Đặt mật khẩu mới'];
const heights=[230,351,176,188,220];
const timers=[],animations=[],lookup={};
let backCalls=0;
function createNode(tag){
 const attributes={},listeners={};
 const node={tag,id:'',dataset:{},style:{
  setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}
 },hidden:false,children:[],
  classList:{add(){},remove(){}},
  getBoundingClientRect(){return {height:0,width:330}},
  setAttribute(k,v){attributes[k]=v},
  getAttribute(k){return attributes[k]},
  addEventListener(k,fn){listeners[k]=fn},
  click(){listeners.click?.()},
  append(...items){this.children.push(...items)},
  appendChild(item){this.children.push(item);return item},
  replaceChildren(...items){this.children=[...items]},
  insertBefore(item){this.children.push(item)},
  querySelector(){return null},
  animate(frames,options){
   const animation={frames,options,cancel(){},finished:Promise.resolve()};
   animations.push(animation);return animation;
  }
 };
 Object.defineProperty(node,'textContent',{
  get(){return node._text||''},set(v){node._text=v;node.children=[]}
 });
 return node;
}
const screens=Object.fromEntries(ids.map((id,i)=>{
 const form=createNode('section');form.id=id;form.hidden=i>0;
 form.querySelector=k=>k==='h2'?{textContent:names[i]}:null;
 form.getBoundingClientRect=()=>({height:heights[i]});
 return[id,form];
}));
const panel=createNode('div'),paper=createNode('dialog');
paper.querySelector=()=>panel;
const oldBack={click(){backCalls++}};
const document={
 readyState:'complete',fonts:null,
 getElementById:id=>id==='webLoginDialog'?paper:screens[id],
 createElement:createNode,
 querySelector:selector=>selector==='#webSignupDialog [data-auth-back]'?oldBack:null,
 addEventListener(){}
};
const window={addEventListener(){}};
const requestAnimationFrame=fn=>{fn();return 1};
const getComputedStyle=()=>({marginTop:'0',marginBottom:'0'});
const setTimeout=fn=>{timers.push(fn);return timers.length};
const clearTimeout=()=>{};
runInNewContext(layout,{document,window,requestAnimationFrame,getComputedStyle,
 setTimeout,clearTimeout});
const controller=window.AutoTaxAuthFixedHeader;
assert(controller,'Shared title controller must be installed');
assert.equal(controller.readTitle(),names[0]);
assert.equal(paper.dataset.atAuthR18,'true');
assert.equal(paper.getAttribute('aria-labelledby'),'atAuthSharedTitle');
assert.equal(panel.children.length,2,'Only header and moving stage are inserted');
const [header,stage]=panel.children;
assert.equal(header.id,'atAuthFixedHeader');
assert.equal(stage.id,'atAuthSwipeViewport');
assert.equal(stage.children.length,5);
assert.equal(stage.style['--at-auth-stage-height'],'379px');
assert.deepEqual(ids.map(id=>screens[id].hidden),[false,true,true,true,true]);
const [heading,back]=header.children;
assert.equal(heading.id,'atAuthSharedTitle');
assert(back.hidden,'Back arrow hidden only on login');
controller.setScreen('webSignupDialog',false);
assert.equal(controller.readTitle(),'Đăng ký');
assert.equal(heading.getAttribute('aria-label'),'Đăng ký');
assert.equal(back.hidden,false);
const fixedHeaderRef=header,stageRef=stage;
controller.setScreen('webForgotDialog',true);
assert.equal(controller.readTitle(),'Quên mật khẩu');
assert.equal(panel.children[0],fixedHeaderRef);
assert.equal(panel.children[1],stageRef);
assert(animations.length>=20,'Dissolving text must create per-character and dust animations');
const particles=heading.children[1];
assert.equal(particles.children.length,16);
back.click();assert.equal(backCalls,1,'Fixed back arrow forwards original recovery logic');
assert(stage.style['--at-auth-stage-height']==='379px','Switching forms cannot change frame height');
assert(css.includes('margin:10px 0 0!important'),'Bottom two links use one fixed margin');
assert(css.includes('min-height:43px'),'Privacy/help footer remains outside form swipe');
console.log('PASS: R18 shared title, top-right back, anchored links, 5% fonts, dust and isolated body swipe');
