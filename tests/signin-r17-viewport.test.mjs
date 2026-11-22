import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const source=read('docs/signin/v4-auth-fixed-height-v10.js');
const css=read('docs/assets/signin-swipe-nav-r17.css');
const ids=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
const heights=[230,368,176,188,220];
const forms=Object.fromEntries(ids.map((id,i)=>[id,{
 id,hidden:i!==0,getBoundingClientRect:()=>({height:heights[i]})
}]));
const props=new Map(),events={};
const stage={
 id:'',className:'',dataset:{},
 setAttribute(){},children:[],
 appendChild(el){this.children.push(el)},
 classList:{add(){},remove(){}},
 style:{setProperty:(name,value)=>props.set(name,value),
  removeProperty:name=>props.delete(name)}
};
const panel={insertBefore(el,reference){
 assert.equal(reference,forms.webLoginForm);
 assert.equal(el,stage);
}};
const paper={dataset:{},style:{removeProperty(name){assert.equal(name,'--at-v4-paper-height')}},
 querySelector:()=>panel};
const doc={readyState:'complete',getElementById:id=>id==='webLoginDialog'?paper:forms[id],
 createElement:()=>stage,addEventListener(){}};
const window={addEventListener:(name,fn)=>events[name]=fn};
const requestAnimationFrame=fn=>{fn();return 1};
runInNewContext(source,{document:doc,window,requestAnimationFrame,
 getComputedStyle:()=>({marginTop:'0px',marginBottom:'0px'})});
assert.equal(stage.id,'atAuthSwipeViewport');
assert.equal(stage.children.length,5);
assert.equal(props.get('--at-auth-stage-height'),'394px');
assert.equal(paper.dataset.atSwipeReady,'true');
assert.deepEqual(ids.map(id=>forms[id].hidden),[false,true,true,true,true]);
assert(!source.includes('sheet.classList.add(\'at-v4-measure\')'));
assert(css.includes('height:var(--at-auth-stage-height,350px)'));
assert(css.includes('overflow:hidden'));
console.log('PASS: five screens share one fixed-size viewport; paper never hidden and initial form preserved');
