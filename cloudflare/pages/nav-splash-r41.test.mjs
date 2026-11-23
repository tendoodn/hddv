import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>readFileSync(resolve(root,p),'utf8');
const web=read('docs/index.html'),lite=read('docs/lite/index.html');
const shell=read('docs/web/premium-shell-v2.js');
const mobile=read('docs/mobile-sidebar-start-v19.js');
const avatar=read('docs/web/sidebar-avatar-v24.js');
const css=read('docs/web/sidebar-avatar-v24.css');
const pwa=read('docs/web/autotax-splash-r41.js');
test('Web and Lite keep native sidebar actions and mobile close',()=>{
 for(const html of [web,lite]){
  for(const id of ['atSidebarToggle','atSidebarClose','atSidebarEdgeToggle','atSideToggleAvatar']){
   assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
  }
  assert.match(html,/class="at-side-brand-link" href="\/"/);
  assert.match(html,/autotax-splash-r41\.js/);
  assert.match(html,/autotax-splash-r41\.css/);
 }
});
test('logo returns workspace, avatar toggles, X explicitly closes',()=>{
 for(const js of [shell,mobile,avatar,pwa])new Script(js);
 assert.match(shell,/aside\.querySelector\('\.at-side-brand-link'\)/);
 assert.match(shell,/setExpanded\(root\.dataset\.atSidebar!==\x27expanded\x27\)/);
 assert.match(shell,/showView\('workspace'\)/);
 assert.match(mobile,/atSidebarClose/);
 assert.match(mobile,/setExpanded\(false\);trigger\.focus/);
 assert.match(avatar,/Thu gọn thanh bên/);
});
test('LED runs on four clipped button edges without registered CSS properties',()=>{
 assert.match(css,/@keyframes atLedPerimeterRun/);
 assert.match(css,/background-position:100% 0,100% 0,0 100%,0 100%/);
 assert.match(css,/atLedPerimeterRun 2\.2s linear infinite/);
 assert.doesNotMatch(css,/@property --at-sidebar-led-angle/);
 assert.match(css,/overflow:hidden!important/);
 assert.match(css,/#atSideLogout/);
 assert.match(css,/#atSidebarClose/);
});
test('PWA and native splash include exact original wordmark and requested copy',()=>{
 const splashCss=read('docs/web/autotax-splash-r41.css');
 const java=read('android-lite/app/src/main/java/top/tracuuhoadon/autotaxlite/MainActivity.java');
 const gradle=read('android-lite/app/build.gradle');
 assert.ok(existsSync(resolve(root,'docs/assets/autotax-logo-supplied-dark-v4.svg')));
 assert.match(pwa,/Tải Hoá Đơn Điện Tử/);
 assert.match(pwa,/Hàng Loạt/);
 assert.match(pwa,/Copyright © 2026 AutoTax/);
 assert.match(pwa,/Phương Thảo Florist\. All rights reserved\./);
 assert.match(splashCss,/background:transparent/);
 assert.match(java,/R\.drawable\.autotax_splash_wordmark/);
 assert.match(java,/Copyright © 2026 AutoTax/);
 assert.match(gradle,/splashOutput/);
 assert.match(gradle,/StandardCopyOption\.REPLACE_EXISTING/);
 for(const manifest of ['docs/manifest.webmanifest','docs/lite/manifest.webmanifest'])
  assert.equal(JSON.parse(read(manifest)).background_color,'#07121d');
});
