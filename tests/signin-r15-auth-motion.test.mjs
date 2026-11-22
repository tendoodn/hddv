import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const html=read('docs/signin/index.html');
const source=read('docs/signin/signin-auth-v1.js');
const css=read('docs/assets/signin-auth-motion-r15.css');
new Script(source);
assert(html.includes('signin-auth-motion-r15.css?v=20261122-r15'));
assert(html.includes('signin-auth-v1.js?v=20261122-authslide16'));
assert(html.includes('signin-oval-copy-v14.css?v=20261122-v14'));
assert(css.includes('animation:none!important'));
assert(css.includes('overflow:hidden!important'));
assert(css.includes('at-r15-pdf-bob')&&css.includes('at-r15-team-bob')&&css.includes('at-r15-phone-bob'));
assert(!css.includes('story-layout')&&!css.includes('story-planet'));
const from=source.indexOf(' let screenChangeId=0,finishScreenTransition=null;');
const to=source.indexOf(' function loginView(){',from);
assert(from>0&&to>from);
const screens=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
let animations=0;
const elements=Object.fromEntries(screens.map((id,i)=>[id,{
 hidden:i!==0,style:{},
 getBoundingClientRect:()=>({top:40,left:20,width:370}),
 animate:(frames,options)=>{animations++;return{frames,options,finished:Promise.resolve(),cancel(){}}},
 querySelector:()=>null
}]));
const sheet={open:true,show(){this.open=true}};
const panel={dataset:{},getBoundingClientRect:()=>({top:10,left:10})};
const $=id=>id==='webLoginDialog'?sheet:elements[id];
const document={querySelector:()=>panel};
const factory=new Function('screens','$','document','matchMedia','requestAnimationFrame','location','URLSearchParams',
 `let resetTimeout=null,activeScreen='webLoginForm';${source.slice(from,to)};return {showScreen,getActive:()=>activeScreen}`);
const instance=factory(screens,$,document,()=>({matches:false}),f=>f(),{search:'?motion=on'},URLSearchParams);
instance.showScreen('webSignupDialog');
assert.equal(elements.webLoginForm.hidden,false,'Old screen must remain visible to slide out');
assert.equal(elements.webSignupDialog.hidden,false,'New screen must slide in');
assert.equal(elements.webLoginForm.style.position,'absolute','Old form must not resize the card');
assert.equal(animations,2,'Both old and new forms animate');
instance.showScreen('webForgotDialog');
assert.equal(instance.getActive(),'webForgotDialog','Rapid tap selects last requested form');
assert.equal(elements.webSignupDialog.hidden,false,'New outgoing form remains during slide');
assert.equal(animations,4);
console.log('PASS: R15 auth dual slide, rapid taps, card geometry scope, three floating overlays');
,'document','matchMedia','requestAnimationFrame','location','URLSearchParams',
 `let resetTimeout=null,activeScreen='webLoginForm';${source.slice(from,to)};return {showScreen,getActive:()=>activeScreen}`);
const instance=factory(screens,$,document,()=>({matches:false}),f=>f(),{search:'?motion=on'});
instance.showScreen('webSignupDialog');
assert.equal(elements.webLoginForm.hidden,false,'Old screen must remain visible to slide out');
assert.equal(elements.webSignupDialog.hidden,false,'New screen must slide in');
assert.equal(elements.webLoginForm.style.position,'absolute','Old form must not resize the card');
assert.equal(animations,2,'Both old and new forms animate');
instance.showScreen('webForgotDialog');
assert.equal(instance.getActive(),'webForgotDialog','Rapid tap selects last requested form');
assert.equal(elements.webSignupDialog.hidden,false,'New outgoing form remains during slide');
assert.equal(animations,4);
console.log('PASS: R15 auth dual slide, rapid taps, card geometry scope, three floating overlays');
