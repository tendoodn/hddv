import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const html=read('docs/signin/index.html');
const source=read('docs/signin/signin-auth-v1.js');
const stageCss=read('docs/assets/signin-swipe-nav-r17.css');
new Script(source);
assert(html.includes('signin-auth-v1.js?v=20261122-authswipe17'));
assert(html.includes('signin-oval-copy-v14.css?v=20261122-v14'));
assert(stageCss.includes('at-auth-swipe-viewport'));
assert(stageCss.includes('overflow:hidden'));

const from=source.indexOf(' let screenChangeId=0,finishScreenTransition=null;');
const to=source.indexOf(' function loginView(){',from);
assert(from>0&&to>from);
const screens=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
const tracks=[];
const elements=Object.fromEntries(screens.map((id,i)=>[id,{
 hidden:i!==0,style:{},
 animate:(frames,options)=>{
  tracks.push({id,frames,options});
  return {finished:Promise.resolve(),cancel(){}};
 },
 querySelector:()=>null
}]));
const stage={dataset:{},getBoundingClientRect:()=>({height:412})};
const paper={open:true,show(){this.open=true}};
const panel={dataset:{}};
const $=id=>id==='webLoginDialog'?paper:id==='atAuthSwipeViewport'?stage:elements[id];
const document={querySelector:()=>panel};
const factory=new Function('screens','$','document','requestAnimationFrame','location','URLSearchParams','window',
 `let resetTimeout=null,activeScreen='webLoginForm';${source.slice(from,to)};return {showScreen,getActive:()=>activeScreen}`);
const headCalls=[];
const app=factory(screens,$,document,fn=>fn(),{search:'?motion=on'},URLSearchParams,
 {AutoTaxAuthPinnedHeader:{setScreen:(id,animate)=>headCalls.push({id,animate})}});
app.showScreen('webSignupDialog');
assert.equal(elements.webLoginForm.hidden,false);
assert.equal(elements.webSignupDialog.hidden,false);
assert.equal(tracks.length,2,'Both forms must animate simultaneously');
assert.equal(tracks[0].frames[1].transform,'translate3d(0,-412px,0)');
assert.equal(tracks[1].frames[0].transform,'translate3d(0,412px,0)');
assert.equal(tracks[0].options.duration,570);
assert.equal(tracks[0].frames[0].opacity,undefined,'No blink/fade opacity');
assert.equal(stage.dataset.atAuthSwiping,'true');
app.showScreen('webForgotDialog');
assert.equal(app.getActive(),'webForgotDialog');
assert.equal(tracks.length,4);
assert.deepEqual(headCalls.map(x=>x.id),['webSignupDialog','webForgotDialog']);
assert(headCalls.every(x=>x.animate),'Only title dust animates; panel itself does not fade');
assert.equal(elements.webLoginForm.hidden,true);
console.log('PASS: full-height no-fade auth swipe; rapid selection, fixed sheet');
