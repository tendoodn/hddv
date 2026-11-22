import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext,Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const html=read('docs/signin/index.html');
const css=read('docs/assets/signin-fixed-overlay-r18.css');
const js=read('docs/signin/signin-fixed-overlay-r18.js');
const sizing=read('docs/signin/v4-auth-fixed-height-v10.js');
const nav=read('docs/assets/scene-navigation-v10.js');
const scene2=read('docs/assets/signin-scene2-active-motion-r16.js');
for(const code of [js,sizing,nav,scene2])new Script(code);
assert(html.includes('/assets/signin-fixed-overlay-r18.css?v=20261122-r18clean'));
assert(html.includes('/signin/signin-fixed-overlay-r18.js?v=20261122-r18clean'));
assert(html.includes('/signin/v4-auth-fixed-height-v10.js?v=20261122-swipe17'));
assert(html.includes('/assets/scene-navigation-v10.js?v=20261122-guided17'));
assert(html.includes('/assets/signin-scene2-active-motion-r16.js?v=20261122-gentle17'));
assert(!css.includes('height:var(--at-auth-stage-height'));
for(const forbidden of ['.signin-preview-links {','.signin-preview-foot {',
 '#story-reel #trang-chu','.story-panel','.story-layout','backdrop-filter:','background:var(--panel)']){
 assert(!css.includes(forbidden),'R18 must not change '+forbidden);
}
assert(css.includes('visibility:hidden!important'));
assert(!js.includes("paper.style."));
assert(!js.includes("stage.style.setProperty('--at-auth-stage-height'"));
assert(!js.includes("window.scrollTo"));
assert(!js.includes("opacity:0,transform:'translate3d(0,-"));
let timerID=0;
const timers=new Map(),elements={},events={},mutations=[];
function element(tag='div'){
 const obj={tag,children:[],dataset:{},style:{
   setProperty(name,value,priority){this[name]=value;mutations.push({name,value,priority})}
 },hidden:false,
 className:'',textContent:'',attrs:{},
 setAttribute(k,v){this.attrs[k]=v},
 getAttribute(k){return this.attrs[k]},
 append(...nodes){this.children.push(...nodes)},
 appendChild(n){this.children.push(n);return n},
 replaceChildren(...nodes){this.children=[...nodes]},
 addEventListener(k,fn){this['on_'+k]=fn},
 click(){this.on_click?.()},
 querySelector(){return null},
 getBoundingClientRect(){return{left:10,top:20,width:340,height:360}},
 animate(frames,options){return{frames,options,cancel(){},finished:Promise.resolve()}}
 };
 return obj;
}
const stage=element(),paper=element(),signup=element(),signupHeading=element('h2'),
 backReference=element('button');
stage.getBoundingClientRect=()=>({left:10,top:20,width:340,height:360});
signupHeading.getBoundingClientRect=()=>({left:30,top:54,width:150,height:27});
backReference.getBoundingClientRect=()=>({left:312,top:52,width:36,height:36});
let forwarded=0;
backReference.click=()=>{forwarded++};
signup.querySelector=q=>q==='.web-dialog-head [data-auth-back]'?backReference:null;
paper.dataset={};
const ids=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
const forms=Object.fromEntries(ids.map((id,i)=>[id,Object.assign(element(),{hidden:i!==0})]));
Object.assign(elements,{atAuthSwipeViewport:stage,webLoginDialog:paper,
 webSignupDialog:signup,webSignupTitle:signupHeading,...forms});
const document={readyState:'complete',fonts:null,
 getElementById:id=>id==='webSignupDialog'?signup:elements[id]||null,
 createElement:element,
 addEventListener(){}};
const window={addEventListener(k,fn){events[k]=fn}};
const getComputedStyle=(node)=>({
 fontSize:node===signupHeading?'25px':'18px',
 fontFamily:'Arial',fontWeight:'700',lineHeight:'29px',letterSpacing:'0px',color:'#fff',
 border:'1px solid #333',borderRadius:'10px',background:'#111'
});
const requestAnimationFrame=fn=>{fn();return 1};
const setTimeout=(fn)=>{timers.set(++timerID,fn);return timerID};
const clearTimeout=id=>timers.delete(id);
const URLSearchParamsDummy=URLSearchParams;
runInNewContext(js,{document,window,getComputedStyle,requestAnimationFrame,
 setTimeout,clearTimeout,URLSearchParams:URLSearchParamsDummy,location:{search:''}});
assert.equal(stage.children.length,1,'Overlay must be the only added child');
assert.equal(paper.dataset.atAuthOverlayR18,'true');
assert.equal(paper.getAttribute('style'),undefined,'Paper styles must stay untouched');
const api=window.AutoTaxAuthFixedHeader;
assert(api,'Fixed title API');
const overlay=stage.children[0],heading=overlay.children[0],arrow=overlay.children[1];
assert.equal(overlay.style['--at-r18-title-x'],'20px');
assert.equal(overlay.style['--at-r18-title-y'],'34px');
assert.equal(overlay.style['--at-r18-back-x'],'302px');
assert.equal(overlay.style['--at-r18-back-y'],'32px');
assert.equal(heading.style['font-size'],'26.25px');
assert(arrow.hidden,'Login hides back arrow');
api.setScreen('webSignupDialog',false);
assert.equal(heading.children[0].textContent,'Đăng ký');
assert(!arrow.hidden);
api.setScreen('webForgotDialog',true);
assert.equal(heading.attrs['aria-label'],'Quên mật khẩu');
assert(heading.children[1].children.length===12,'Only title emits dust particles');
assert.equal(stage.children.length,1,'No new flow height or controls');
arrow.click();
assert.equal(forwarded,1);
assert.deepEqual(ids.map(id=>forms[id].hidden),[false,true,true,true,true],
 'Measuring signup must restore visible login');
console.log('PASS R18 clean: paper geometry, opacity, scrolling untouched; shared title, back, dust and +5%');
