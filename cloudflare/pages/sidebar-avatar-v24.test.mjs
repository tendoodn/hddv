import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
const ROOT=resolve(fileURLToPath(new URL('../../',import.meta.url)));
const read=p=>readFileSync(resolve(ROOT,p),'utf8');
const shell=read('docs/web/premium-shell-v2.js');
const mobile=read('docs/mobile-sidebar-start-v19.js');
const binding=read('docs/web/sidebar-avatar-v24.js');
const css=read('docs/web/sidebar-avatar-v24.css');
for(const src of [shell,mobile,binding])new Script(src);
for(const file of ['docs/index.html','docs/lite/index.html']){
 const html=read(file);
 const label=file.includes('/lite/')?'Lite':'Web';
 for(const id of ['atSidebarToggle','atSideToggleAvatar','atSideGreeting',
  'atSideGreetingText','atSidebarEdgeToggle','atSettingsSection',
  'atSidebarThemeToggle','webLiteHeader','atInboxDialog','atInboxFrame','atInboxClose']){
  assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,
   label+' must have one '+id);
 }
 assert(html.includes('id="atSettingsSection" class="at-side-section--settings" open'),
  label+' Settings must start expanded');
 assert(html.includes('title="Mua gói &amp; cấp quyền"'));
 assert(html.includes('<div class="at-side-quick-actions"'));
 assert(html.includes('/web/sidebar-avatar-v24.css?v=20261123-sidebar-v24'));
 assert(html.includes('/web/sidebar-avatar-v24.js?v=20261123-sidebar-v24'));
 assert(html.includes('/web/premium-shell-v2.js?v=20261123-inbox-v24'));
 assert(html.includes('/mobile-sidebar-start-v19.js?v=20261123-avatar-v24'));
 // All user/download elements still exist: no deletion of functionality.
 for(const id of ['webUserBlock','webAvatar','webGreeting','webLogout','webUsageMode',
 'atSideLogout','atSideDownloadBundle','extensionHeaderDownloadBtn']){
   assert(html.includes('id="'+id+'"'),label+' lost essential control '+id);
 }
}
assert(css.includes('body.autotax-web-main #webUserBlock {display:none!important}'),
 'Only full Web loses its top avatar/grant/renew cluster');
assert(css.includes('body.at-lite-page :is(#webMstGrantNow,#webRenewNow)'),
 'Lite mobile retains greeting but hides grant/renew shortcuts');
assert(css.includes('#atSideToggleAvatar'));
assert(css.includes('.at-side-quick-actions'));
assert(css.includes('.at-inbox-dialog::backdrop'));
assert(css.includes('@media (max-width:900px),(max-width:1100px) and (pointer:coarse)'));
assert(binding.includes('new MutationObserver(syncAvatar)'));
assert(binding.includes('new MutationObserver(syncName)'));
assert(binding.includes("root.dataset.atSidebar==='expanded'"));
assert(mobile.includes("inner.querySelector('.at-side-mobile-toggle-glyph')"),
 'Mobile toggle must never overwrite avatar image with textContent');
assert(shell.includes("if(next==='settings'&&panel==='inbox'){openInbox();return;}"),
 'Inbox button must open popup before changing current view');
assert(shell.includes('inboxDialog.showModal()'));
assert(shell.includes('inboxDialog?.addEventListener'));
assert(shell.includes("if(event.source===inboxFrame?.contentWindow)"),
 'Inbox iframe close/signed-out messages must be distinguished from account view');
assert(shell.includes('const selectedAccountPanel')===false ||
 shell.includes("selectedAccountPanel='account'"));
assert(!shell.includes("else if(type==='settings-inbox')showView('settings','account')"));
console.log('PASS: avatar/edge toggles, Web/Lite exception, settings default open, inbox modal and preserved account controls');
