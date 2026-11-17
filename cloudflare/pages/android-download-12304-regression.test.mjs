// Regression gate for the actual 1.2.30.4 APK WebView-to-native file bridge.
// Offline only; no signing keys, production requests, or Android device required.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const activity=readFileSync(new URL('../../android-lite/app/src/main/java/top/tracuuhoadon/autotaxlite/MainActivity.java',import.meta.url),'utf8');
const nativeDownloads=readFileSync(new URL('../../android-lite/app/src/main/java/top/tracuuhoadon/autotaxlite/AutoTaxDownloads.java',import.meta.url),'utf8');
const bridge=readFileSync(new URL('../../android-lite/app/src/main/assets/apk-download-bridge.js',import.meta.url),'utf8');
const gradle=readFileSync(new URL('../../android-lite/app/build.gradle',import.meta.url),'utf8');

function boot(userAgent) {
  const listeners=new Map(),received=[];
  const on=(name,fn)=>{
    if(!listeners.has(name))listeners.set(name,new Set());
    listeners.get(name).add(fn);
  };
  const off=(name,fn)=>listeners.get(name)?.delete(fn);
  const fire=(name,detail)=>{for(const fn of listeners.get(name)||[])fn({type:name,detail})};
  const native={
    beginFile(_token,name,mime){received.push({kind:'begin',name,mime});return 'file1'},
    appendChunk(_token,id,bytes){received.push({kind:'chunk',id,bytes});return true},
    finishFile(_token,id){
      queueMicrotask(()=>fire('autotax-native-download-result',{id,ok:true}));
      return true;
    },
    abortFile(){},
    folderName(){return 'Downloads/AutoTax'},
    chooseFolder(){}
  };
  const window={
    AutoTaxAndroid:native,__AutoTaxNativeToken:'local-test-nonce',
    addEventListener:on,removeEventListener:off,dispatchEvent:event=>fire(event.type,event.detail)
  };
  class Anchor {click(){}}
  const context={
    window,document:{addEventListener(){}},navigator:{userAgent},location:{href:'https://tracuuhoadon.top/'},
    HTMLAnchorElement:Anchor,Blob,Uint8Array,URL,setTimeout,clearTimeout,
    btoa:binary=>Buffer.from(binary,'binary').toString('base64'),
    console,queueMicrotask
  };
  runInNewContext(bridge,context);
  return {window,received};
}

test('Full and Lite WebView report release 1.2.30.4 (not 1.2.30.2)',()=>{
  assert.match(activity,/AutoTaxApp\/1\.2\.30\.4/);
  assert.doesNotMatch(activity,/AutoTaxApp\/1\.2\.30\.2/);
  assert.match(gradle,/versionName '1\.2\.30\.4'/);
  assert.match(gradle,/applicationIdSuffix '\.full'/);
});

test('Native APK bridge accepts current UA and acknowledges image bytes',async()=>{
  const {window,received}=boot('Mozilla/5.0 AutoTaxApp/1.2.30.4 Full');
  assert.equal(window.AutoTaxNativeDownloads?.isAvailable,true,
    'Actual APK version must enable the app-native download bridge');
  const name=await window.AutoTaxNativeDownloads.saveBlob(
    'hoa-don.png',new Blob(['image-bytes'],{type:'image/png'}));
  assert.equal(name,'hoa-don.png');
  assert.equal(received[0].name,'hoa-don.png');
  assert.equal(received[0].mime,'image/png');
  assert.equal(Buffer.concat(received.filter(x=>x.kind==='chunk').map(x=>Buffer.from(x.bytes,'base64'))).toString(),
    'image-bytes');
});

test('Native bridge fails closed when loaded outside its designated APK version',()=>{
  assert.equal(boot('Mozilla/5.0 AutoTaxApp/1.2.30.2 Full').window.AutoTaxNativeDownloads,undefined);
  assert.equal(boot('Mozilla/5.0 Chrome/154.0 Safari/537.36').window.AutoTaxNativeDownloads,undefined);
});

test('APK keeps private file archive separate from public Web and disables third-party cookies',()=>{
  assert.match(nativeDownloads,/getFilesDir\(\)/);
  assert.match(nativeDownloads,/archiveInApp\(spool\)/);
  assert.match(nativeDownloads,/MediaStore\.Images\.Media\.EXTERNAL_CONTENT_URI/);
  assert.match(nativeDownloads,/MediaStore\.Downloads\.EXTERNAL_CONTENT_URI/);
  assert.match(activity,/setAcceptThirdPartyCookies\(web, false\)/);
  assert.match(activity,/setDomStorageEnabled\(true\)/);
});
