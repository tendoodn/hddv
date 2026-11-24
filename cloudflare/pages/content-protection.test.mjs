import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../../',import.meta.url)));
const guard=readFileSync(resolve(root,'docs/assets/content-protection-v1.js'),'utf8');
const packer=readFileSync(resolve(root,'cloudflare/pages/build.mjs'),'utf8');
const native=readFileSync(resolve(root,'android-lite/app/src/main/java/top/tracuuhoadon/autotaxlite/MainActivity.java'),'utf8');
test('one browser-owned context menu guard on every public UI HTML',()=>{
 assert(packer.includes('for(const file of stats.html)'));
 assert(packer.includes("if(file.startsWith('auth-email-templates/'))continue"));
 assert(packer.includes('protectedPages++'));
 assert(packer.includes('html.includes(protectionTag)'));
 assert(packer.includes('assets/content-protection-v1.js'));
});
test('browser deterrents are scoped to root/Lite; preserve editable touch selection',()=>{
 for(const path of ['/','/lite','/lite/','/admin/','/baogia/','/signin/']){
  const listeners={};let now=5000;
  const document={addEventListener(name,fn){listeners[name]=fn}};
  const window={};const Date={now:()=>now};class Element{closest(){return this.editable?this:null}}
  const ctx={document,window,Date,Element,location:{pathname:path}};
  runInNewContext(guard,ctx);
  if(!['/','/lite','/lite/'].includes(path)){assert.equal(Object.keys(listeners).length,0);continue}
  let prevented=0;const target=new Element();
  const click=()=>listeners.contextmenu({target,preventDefault(){prevented++}});
  click();assert.equal(prevented,1);
  target.editable=true;listeners.touchstart();now+=500;click();assert.equal(prevented,1);
  now+=1800;click();assert.equal(prevented,2);
  for(const key of ['F12','PrintScreen','I','J','C','U']){
   const before=prevented;listeners.keydown({key,ctrlKey:true,shiftKey:key!=='U',preventDefault(){prevented++},stopPropagation(){}});
   assert.equal(prevented,before+1);
  }
  runInNewContext(guard,ctx);click();assert.equal(prevented,9);
 }
});
test('native AutoTax Full/Lite WebView activities are FLAG_SECURE',()=>{
 assert(native.includes('import android.view.WindowManager;'));
 assert(native.includes('getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);'));
 assert(native.indexOf('getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);')<
 native.indexOf('setContentView(frame);'));
});
