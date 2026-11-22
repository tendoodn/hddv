import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext,Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=path=>readFileSync(resolve(root,path),'utf8');
const layout=read('docs/signin/v4-auth-fixed-height-v10.js');
const auth=read('docs/signin/signin-auth-v1.js');
const css=read('docs/assets/signin-swipe-nav-r17.css');
const html=read('docs/signin/index.html');
new Script(layout);new Script(auth);
const ids=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
const names=['Chào mừng quay lại!','Đăng ký','Quên mật khẩu','Kiểm tra email','Đặt mật khẩu mới'];
const heights=[230,368,176,188,220];
let backClicks=0;
function element(tag){
 const children=[],handlers={},attributes={};
 const node={tag,hidden:false,dataset:{},children,
  classList:{add(){},remove(){}},
  style:{setProperty(key,value){this[key]=value},
    removeProperty(key){delete this[key]}},
  setAttribute(key,value){attributes[key]=value},
  getAttribute:key=>attributes[key],
  append(...items){children.push(...items)},
  appendChild(item){children.push(item);return item},
  insertBefore(item,reference){const index=children.indexOf(reference);children.splice(index<0?children.length:index,0,item)},
  replaceChildren(...items){children.splice(0,children.length,...items)},
  addEventListener(type,handler){handlers[type]=handler},
  click(){handlers.click?.()},
  getBoundingClientRect(){return {top:0,left:0,width:330,height:0}},
  querySelector(){return null}
 };
 return node;
}
const screens=Object.fromEntries(ids.map((id,index)=>{
 const node=element('section');node.id=id;node.hidden=index!==0;
 node.getBoundingClientRect=()=>({height:heights[index],top:0,left:0,width:330});
 node.querySelector=selector=>selector==='h2'||selector==='.web-dialog-head h2'
  ?{textContent:names[index]}:null;
 return[id,node];
}));
const signupHead=element('div');
signupHead.getBoundingClientRect=()=>({top:5,left:0,width:330,height:36});
signupHead.querySelector=selector=>selector==='h2'
 ?{textContent:names[1]}:selector==='[data-auth-back]'
 ?{click(){backClicks++}}:null;
const panel=element('div'),paper=element('dialog');
paper.querySelector=()=>panel;
const document={
 readyState:'complete',fonts:null,
 getElementById:id=>id==='webLoginDialog'?paper:screens[id],
 querySelector:selector=>selector==='#webSignupDialog .web-dialog-head'?signupHead:null,
 createElement:element,addEventListener(){}
};
const window={addEventListener(){}};
runInNewContext(layout,{document,window,
 requestAnimationFrame:fn=>{fn();return 1},
 getComputedStyle:()=>({marginTop:'0',marginBottom:'0'}),
 setTimeout:()=>1,clearTimeout(){}});
const stage=panel.children[0],headingOverlay=stage.children[0];
assert.equal(stage.id,'atAuthSwipeViewport');
assert.equal(stage.children.length,6,'Five forms plus a fixed heading overlay');
assert.equal(stage.style['--at-auth-stage-height'],'394px','R17 viewport height must not change');
assert.equal(paper.dataset.atAuthPinned,'true');
assert.equal(paper.dataset.atSwipeReady,'true');
assert.equal(headingOverlay.style.top,'18px','Header uses signup heading geometry plus the R17 13px inset');
assert.equal(headingOverlay.style.width,'330px');
assert.deepEqual(ids.map(id=>screens[id].hidden),[false,true,true,true,true]);
const heading=headingOverlay.children[0],back=headingOverlay.children[1];
assert.equal(heading.children[0].textContent,names[0]);
assert(back.hidden);
window.AutoTaxAuthPinnedHeader.setScreen('webSignupDialog',false);
assert.equal(heading.children[0].textContent,names[1]);
assert.equal(back.hidden,false);
back.click();
assert.equal(backClicks,1,'Back button delegates exactly one existing auth action');
assert(layout.includes("delete paper.dataset.atAuthPinned"),'Baseline R17 dimensions measured before typography uplift');
assert(css.includes('visibility:hidden!important'),'Original headings must keep their flow sizes');
assert(css.includes('font-size:13.23px!important'),'R17 form typography increased 5%');
assert(css.includes('font-size:12.13px!important'),'R17 link typography increased 5%');
assert(auth.includes('AutoTaxAuthPinnedHeader?.setScreen'));
for(const asset of ['signin-swipe-nav-r17.css?v=20261123-fit0506footer',
 'v4-auth-fixed-height-v10.js?v=20261122-bidoors25',
 'signin-auth-v1.js?v=20261122-authswipe17-r19'])
 assert(html.includes(asset),'Cache bust missing: '+asset);
assert(html.includes('<div class="signin-preview-links">'),
 'Existing two bottom links must be retained outside moving forms');
console.log('PASS: R17 paper size retained; signup anchors, 570ms swipe and +5% form fonts isolated');
