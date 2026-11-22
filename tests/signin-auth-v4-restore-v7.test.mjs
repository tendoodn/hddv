import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=path=>readFileSync(resolve(root,path),'utf8');
const html=read('docs/signin/index.html');
const css=read('docs/signin/auth-v4-restored-v7.css');
const js=read('docs/signin/auth-v4-paper-v7.js');
assert(html.includes('/signin/auth-v4-restored-v7.css?v=20261122-v4-tilt8'));
assert(html.includes('/signin/auth-v4-paper-v7.js?v=20261122-v4-tilt8'));
assert(!html.includes('/signin/auth-paper-v6.css'),'Old flex override must not load');
assert(!html.includes('/signin/auth-crisp-type-v1.css'),'Old cramped override must not load');
assert(css.includes('#dang-nhap #webLoginDialog.signin-preview {\n    display:block!important'));
assert(css.includes('width:min(100%,433px)'));
assert(css.includes('padding:24px'));
assert(css.includes('transform:translateX(24px) rotate(1.1deg)!important'));
assert(css.includes('transform:translateX(6px) rotate(1deg)!important'));
assert(css.includes('backdrop-filter:none!important'));
assert(css.includes('background:var(--panel)!important'));
assert(js.includes('const height=sheet.offsetHeight'));
assert(!css.includes('transform:scale(.9)'), 'Do not shrink the V4 form');
assert(css.includes('height:var(--auth-v4-paper-height,auto)'));
assert(css.includes('filter:none!important'));
assert(css.includes('html.at-cinema-v5 #story-reel .story-panel'));
assert(css.includes('font-size:11.55px'));
assert(css.includes('font-size:11.55px'));
assert(!css.includes('font-size:13.23px'),'Signup input must increase by only 5%');
assert(!css.includes('display:flex!important;\n    flex-direction:column'));
assert(!css.includes('overflow-y:auto'));
assert(html.includes('id="webSignupName"')&&html.includes('id="webSignupUsername"'));
const signup=html.indexOf('id="webSignupName"');
assert(signup < html.indexOf('id="webSignupUsername"'));
assert(signup < html.indexOf('id="webSignupEmail"'));
assert(html.includes('id="webLoginForm"')&&html.includes('id="webForgotForm"'));

function simulate(desktop) {
  const ids=['webLoginForm','webSignupDialog','webForgotDialog','webResetSentDialog','webNewPasswordDialog'];
  const sizes=[466,555,322,406,390];
  const screens=ids.map((id,i)=>({id,hidden:i!==0}));
  const styles={},spacerStyles={},classes=new Set(),frames=[];
  let observerCallback;
  const paper={
    classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)},
    querySelector:s=>s==='.at-login-form-panel'?panel:s==='.signin-preview-links'?links:s==='.signin-preview-foot'?footer:null,
    style:{setProperty:(k,v)=>styles[k]=v,removeProperty:k=>delete styles[k]},
    insertBefore(child){ assert.equal(child.className,'auth-v4-paper-spacer') },
    get offsetHeight(){
      const idx=Math.max(0,screens.findIndex(el=>!el.hidden));
      let height=sizes[idx]+Number.parseInt(spacerStyles['--auth-v4-spacer-height']||0);
      if(!classes.has('auth-v4-measuring')&&styles['--auth-v4-paper-height'])
        height=Math.max(height,parseInt(styles['--auth-v4-paper-height']));
      return height;
    },
    setAttribute:(key,value)=>{styles[key]=value},
    removeAttribute:key=>{delete styles[key]}
  };
  const panel={},links={},footer={};
  const document={
    readyState:'complete',
    getElementById:id=>id==='webLoginDialog'?paper:screens.find(s=>s.id===id),
    createElement:()=>({className:'',setAttribute(){},
      style:{setProperty:(k,v)=>{spacerStyles[k]=v},removeProperty:k=>delete spacerStyles[k]}}),
    addEventListener(){}
  };
  const window={
    matchMedia:()=>({matches:desktop,addEventListener(){}}),
    requestAnimationFrame:fn=>{frames.push(fn);return frames.length},
    addEventListener(){}
  };
  class MutationObserver { constructor(callback){observerCallback=callback}observe(){} }
  runInNewContext(js,{document,window,MutationObserver});
  while(frames.length)frames.shift()();
  assert.deepEqual(screens.map(x=>x.hidden),[false,true,true,true,true]);
  if(desktop){
    assert.equal(styles['--auth-v4-paper-height'],'557px');
    assert.equal(spacerStyles['--auth-v4-spacer-height'],'91px');
    screens.forEach((screen,i)=>screen.hidden=i!==2);
    observerCallback([{attributeName:'data-auth-screen'}]);
    while(frames.length)frames.shift()();
    assert.equal(styles['--auth-v4-paper-height'],'557px');
    assert.equal(spacerStyles['--auth-v4-spacer-height'],'235px');
    assert.deepEqual(screens.map(x=>x.hidden),[true,true,false,true,true]);
  } else {
    assert.equal(styles['--auth-v4-paper-height'],undefined);
    assert.equal(spacerStyles['--auth-v4-spacer-height'],undefined);
  }
}
simulate(true);
simulate(false);
console.log('V4 auth geometry/contrast/fixed height/screen switching: PASS');
