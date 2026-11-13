import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../../docs/app-runtime-v123.js',import.meta.url),'utf8');
function classify(userAgent,standalone=false){
 const root={dataset:{}};
 const document={documentElement:root,readyState:'complete',body:{childNodes:[]},
  querySelectorAll:()=>[],getElementById:()=>null};
 const window={navigator:{standalone:false},matchMedia:()=>({matches:standalone})};
 const sandbox={window,document,navigator:{userAgent},Node:{TEXT_NODE:3},
  MutationObserver:class{observe(){}},location:{href:''},Object};
 vm.runInNewContext(source,sandbox);
 return JSON.parse(JSON.stringify({kind:window.AutoTaxRuntime.kind,
  edition:window.AutoTaxRuntime.edition,scope:root.dataset.autotaxStorageScope}));
}
test('APK version 1.2.30.1 is recognized, legacy APK data scope retained',()=>{
 assert.deepEqual(classify('Mozilla/5.0 AutoTaxApp/1.2.30.1 Full'),
  {kind:'apk',edition:'full',scope:'apk-app-sandbox'});
 assert.deepEqual(classify('AutoTaxApp/1.2.4.18 Lite'),
  {kind:'apk',edition:'lite',scope:'apk-app-sandbox'});
 assert.deepEqual(classify('AutoTaxApp/1.2.3.5 Full'),
  {kind:'apk',edition:'full',scope:'apk-app-sandbox'});
});
test('PWA and browser are not misclassified as APK',()=>{
 assert.equal(classify('Mozilla/5.0',true).kind,'pwa');
 assert.equal(classify('Mozilla/5.0',false).kind,'web');
});