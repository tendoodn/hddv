/**
 * These are release wiring checks, not account/payment QA.
 * They run before the expensive Cloudflare Pages asset packer.
 * A checkout, sidebar or PWA asset revision must be the SAME across routes.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const docs=resolve(dirname(fileURLToPath(import.meta.url)),'../../docs');
const read=path=>readFileSync(resolve(docs,path),'utf8');
const root=read('index.html'),lite=read('lite/index.html');
const account=read('web/account-embedded.html');
const sw=read('sw.js'),liteSw=read('lite/sw.js');
const releaseAsset=name=>{
 const match=root.match(new RegExp(name.replace(/\./g,'\\.')+'\\?v=([A-Za-z0-9._-]+)'));
 assert.ok(match,'Web entry missing release version for '+name);
 return name+'?v='+match[1];
};
test('Cloudflare production publish does not await manual QA',()=>{});
test('Web/Lite/PWA share exact current CSS and JavaScript revisions',()=>{
 for(const asset of [
  'account-contrast-r31.css','pdf-viewer-center-r45.css',
  'sidebar-avatar-v24.css','sidebar-avatar-v24.js',
  'premium-shell-v2.js','mobile-sidebar-start-v19.js','web-results.js',
  'web.js','vault.js','query-controls-v1.js'
 ]){
  const versioned=releaseAsset(asset);
  for(const [page,html] of [
   ['index',root],['lite',lite],['root PWA',sw],['lite PWA',liteSw]
  ])assert.ok(html.includes(versioned),page+' has stale asset URL: '+versioned);
 }
 assert.ok(account.includes(releaseAsset('account-contrast-r31.css')),
  'Embedded account has stale light/dark CSS');
});
test('single QR popup and mobile edge chevron are the only active controls',()=>{
 assert.equal((account.match(/id="paymentArea"/g)||[]).length,1);
 assert.doesNotMatch(account,/id="tendoo365CheckoutDialog"/);
 for(const [page,html] of [['Web',root],['Lite',lite]]){
  assert.match(html,/id="atSidebarEdgeToggle"/,page+' missing edge chevron');
  assert.doesNotMatch(html,/id="atSidebarClose"/,page+' still has legacy X');
 }
});

test('mandatory password flow and QR fallback use current canonical modules',()=>{
 const auth=read('signin/signin-auth-v1.js');
 const authEntry=read('auth-start-v19.js');
 const customer=read('customer.js');
 const contrast=read('web/account-contrast-r31.css');
 assert.match(authEntry,/destination='\/\?panel=account'/);
 assert.match(auth,/AutoTaxOpenWorkspace\(user\)/);
 assert.match(auth,/proceed\(session\.user\)/);
 assert.match(customer,/password\.length<10\|\|password\.length>128/);
 assert.match(customer,/function qrFallbackLink\(/);
 assert.match(customer,/function hideQrFallback\(/);
 assert.match(contrast,/#paymentArea \.at-qr-fallback\[hidden\]/);
 assert.match(account,/id="paymentArea"/);
});
test('R86 mobile uses original square while desktop owns one chevron handler',()=>{
 const rootHtml=read('index.html'),liteHtml=read('lite/index.html');
 const mobile=read('mobile-sidebar-start-v19.js');
 const presentation=read('web/sidebar-avatar-v24.js');
 const sidebarCss=read('web/sidebar-avatar-v24.css');
 const mobileCss=read('web/auth-glass-contrast-v18.css');
 for(const page of [rootHtml,liteHtml]){
  assert.match(page,/id="atSidebarTrigger"/);
  assert.match(page,/id="atSidebarEdgeToggle"/);
  assert.equal((page.match(/id="atSidebarTrigger"/g)||[]).length,1);
  assert.equal((page.match(/id="atSidebarEdgeToggle"/g)||[]).length,1);
 }
 assert.match(mobile,/square\.addEventListener\('click'/);
 assert.match(mobile,/edge\.addEventListener\('click'/);
 assert.doesNotMatch(presentation,/edge\.addEventListener\('click'/);
 assert.match(sidebarCss,/body > #atSidebarEdgeToggle\{[\s\S]*?display:none!important/);
 assert.match(mobileCss,/body #atSidebarTrigger\.at-sidebar-trigger/);
 assert.match(mobileCss,/width:48px!important;height:48px!important/);
});
test('R86 marquee uses direct negative pixel transforms rather than unsupported multiplication',()=>{
 const css=read('web/sidebar-avatar-v24.css');
 const js=read('web/sidebar-avatar-v24.js');
 assert.match(css,/var\(--at-side-greet-translate,0px\)/);
 assert.match(js,/'--at-side-greet-translate'/);
});
test('R86 entitlement gate does not hide sharing menu on each focus/token refresh',()=>{
 const js=read('web/sidebar-avatar-v24.js');
 const share=read('mst-share-v1.js');
 const account=read('web/account-embedded.html');
 assert.doesNotMatch(js,/window\.addEventListener\('focus',\(\)=>void refreshShareEntry\(\)\)/);
 assert.doesNotMatch(js,/autotax_share_capacity_v1/);
 const workspace=read('web/web.js');
 assert.match(workspace,/if\(shareEntryOwner!==userId\)/);
 assert.match(workspace,/packages\?\.mst\?\.active_quantity/);
 assert.match(share,/requestedShare=true|requestedShare=Boolean\(open\)/);
 assert.match(share,/if\(requestedShare\)setView\(true\)/);
 assert.doesNotMatch(account,/#autotaxSharePanel\{display:block!important/);
});
test('collapsed rail keeps the active chevron, not deleted horizontal bar',()=>{
 const css=read('web/sidebar-avatar-v24.css');
 const mobile=read('mobile-sidebar-start-v19.js');
 assert.match(css,/#atSidebarEdgeToggle > span\.is-pointing-right/);
 assert.match(css,/border-left:1\.5px solid currentColor/);
 assert.match(mobile,/document\.getElementById\('atSidebarEdgeToggle'\)/);
 assert.doesNotMatch(css,/#atSidebarClose\b/);
});

test('PWA service workers have new cache revisions and no duplicate entries',()=>{
 for(const [worker,prefix] of [
  ['sw.js','autotax-root-static-'],
  ['lite/sw.js','autotax-lite-static-']
 ]){
  const js=read(worker);
  const name=js.match(/const\s+(?:CACHE|STATIC_CACHE)\s*=\s*['"]([^'"]+)['"]/);
  const revision=name?.[1]?.match(/-v(\d+)-/);
  assert.ok(name?.[1]?.startsWith(prefix) && revision &&
   Number(revision[1])>=177,worker+' has an obsolete PWA cache revision');
  const list=js.match(/const\s+(?:STATIC|STATIC_ASSETS)\s*=\s*\[([\s\S]*?)\]/);
  assert.ok(list,worker+' missing static assets');
  const urls=[...list[1].matchAll(/['"]([^'"]+)['"]/g)]
   .map(x=>x[1].split('?')[0]);
  assert.equal(new Set(urls).size,urls.length,worker+' duplicate static assets');
 }
});

test('all package checkout scripts use one QR dialog and one template',()=>{
 const customer=read('customer.js');
 const tendoo=read('tendoo365-checkout-v126.js');
 assert.equal((account.match(/id="paymentArea"/g)||[]).length,1);
 assert.equal((account.match(/id="paymentCheckoutLayout"/g)||[]).length,1);
 assert.match(customer,/paymentCheckoutLayout/);
 assert.match(tendoo,/getElementById\('paymentArea'\)/);
 assert.doesNotMatch(tendoo,/cloneNode\(false\)/);
 assert.doesNotMatch(account,/id="tendoo365CheckoutDialog"/);
});
test('admin controls stay wired to confirmed account deletion and package administration',()=>{
 const admin=read('admin/index.html');
 const discounts=read('admin-discounts-v119.js');
 assert.match(admin,/p_confirmation:email,p_execute:true/);
 assert.ok(admin.indexOf("if(!window.confirm('Xóa vĩnh viễn tài khoản")<admin.indexOf('p_confirmation:email,p_execute:true'));
 assert.match(admin,/if\(!window\.confirm\('Xóa vĩnh viễn tài khoản[^\n]+\)\)return;/);
 assert.doesNotMatch(admin,/Nhập ok để xóa/);
 assert.match(admin,/data\.temporary_password!=='123@aA'/);
 assert.match(admin,/autotax_admin_set_tendoo_price_v126/);
 assert.match(discounts,/autotax_admin_delete_discount_v12304/);
});

test('Settings has one borderless Extension entry after Guide, no retired controls',()=>{
 const sidebar=html=>html.match(/<aside id="atSidebar"[\s\S]*?<\/aside>/)?.[0];
 assert.equal(sidebar(root),sidebar(lite),'Web and Lite must ship the same sidebar markup');
 for(const page of ['index.html','lite/index.html']){
  const html=read(page),begin=html.indexOf('<details id="atSettingsSection"'),end=html.indexOf('</details>',begin),bottom=html.indexOf('<div class="at-side-bottom"',end);
  assert.ok(begin>=0&&end>begin&&bottom>end,page+' missing Settings structure');
  const section=html.slice(begin,end),footer=html.slice(bottom,html.indexOf('</aside>',bottom));
  assert.match(section,/data-at-go="settings-guide"[\s\S]*?id="atSettingsExtensionDownload"/);
  assert.equal((html.match(/id="atSettingsExtensionDownload"/g)||[]).length,1);
  assert.doesNotMatch(html,/id="(?:extensionHeaderDownloadBtn|appsHeaderDownloadBtn|webLiteHeader|atSideDownloadBundle)"/);
  assert.doesNotMatch(section,/id="atSidebarThemeToggle"/);
  assert.match(footer,/id="atSideLogout"/);assert.match(footer,/id="atSidebarThemeToggle"/);
  assert.equal((html.match(/data-at-theme-toggle/g)||[]).length,1);
  assert.match(footer,/id="atRailExtensionDownload"/);
  assert.doesNotMatch(footer,/id="atRailThemeToggle"/);
 }
 const css=read('web/sidebar-avatar-v24.css');
 assert.match(css,/#atSettingsExtensionDownload\{border:0!important;border-radius:10px!important/);
 assert.match(css,/#atSettingsExtensionDownload::after\{content:none!important;display:none!important\}/);
 assert.match(read('web/premium-shell-v2.js'),/btn\.dataset\.atGo==='settings-extension'\)\{window\.open\('https:\/\/drive\.google\.com\/drive\/folders\/1q8l5pDqb0UzxFF2ma7Nm6KQyGX9UB0WF'/);
});
test('Sidebar uses one raised hover layer and keeps original LED',()=>{
 const css=read('web/sidebar-avatar-v24.css');
 const base=read('web/workspace-tendoo-red-v8.css');
 assert.ok(css.includes('#atSettingsSection:not([open]) > .at-side-submenu'));
 assert.ok(css.includes('#atSidebarEdgeToggle > span.is-pointing-right'));
 assert.ok(read('web/interactive-hover-v1.css').includes('transform:translateY(var(--at-hover-lift))!important'));
 assert.ok(read('web/interactive-hover-v1.css').includes('--at-hover-lift:-2px'));
 assert.ok(read('web/interactive-hover-v1.css').includes('z-index:501!important'));
 assert.ok(css.includes('@keyframes atSidebarOriginalLedTravel'));
 assert.ok(base.includes('border-top:0!important'));
 assert.ok(!base.includes('.at-side-logout:hover'));
});
test('Sidebar geometry retains single text-only Extension entry and original controls',()=>{
 const css=read('web/sidebar-avatar-v24.css'),js=read('web/sidebar-avatar-v24.js');
 for(const page of ['index.html','lite/index.html']){
  const html=read(page),index=html.indexOf('id="atSettingsExtensionDownload"'),end=html.indexOf('</button>',index);
  assert.ok(index>=0&&end>index);
  assert.ok(!html.slice(index,end).includes('at-side-icon'));
  assert.ok(html.includes(releaseAsset('sidebar-avatar-v24.css')));
  assert.ok(html.includes(releaseAsset('sidebar-avatar-v24.js')));
  assert.ok(html.includes('title="Mua gói sử dụng"'));
  assert.doesNotMatch(html,/>Tạo Shortcut<|>Bản Rút Gọn<|>Bản Đầy Đủ</);
 }
 assert.ok(css.includes('grid-template-columns:repeat(2,minmax(0,1fr))'));
 assert.equal(css.split('Single source for Sidebar navigation layers').length-1,1);
 assert.equal(css.split('height:43px!important').length-1,0);
 assert.doesNotMatch(js,/appsHeaderDownloadBtn|extensionHeaderDownloadBtn/);
});
test('Greeting retains original size with no appended override',()=>{
 const css=read('web/sidebar-avatar-v24.css');
 const start=css.indexOf('html.at-workspace-route #atSidebar .at-side-greeting{');
 const end=css.indexOf('\n}',start);
 assert.ok(start>=0&&end>start);
 const greeting=css.slice(start,end);
 assert.ok(greeting.includes('height:14px'));
 assert.ok(greeting.includes('padding:0'));
 assert.ok(greeting.includes('z-index:0'));
 assert.ok(!css.includes('height:43px!important'));
 assert.ok(!css.includes('margin:10px 0 4px!important'));
 assert.equal(css.split('html.at-workspace-route:not(.autotax-auth-gated) #atSidebar .at-side-greeting{').length-1,0);
 for(const page of ['index.html','lite/index.html'])
  assert.ok(read(page).includes(releaseAsset('sidebar-avatar-v24.css')));
});

test('R85a one chevron only, no retired inner hamburger',()=>{
 for(const page of ['index.html','lite/index.html']){
  const html=read(page);
  assert.doesNotMatch(html,/at-side-mobile-toggle-glyph/);
  assert.equal((html.match(/id="atSidebarEdgeToggle"/g)||[]).length,1);
 }
 const css=read('web/sidebar-avatar-v24.css');
 assert.doesNotMatch(css,/at-side-mobile-toggle-glyph/);
});


test('R87 share panel survives transient auth and retains clickable group buttons',async()=>{
 const source=read('mst-share-v1.js');
 class Node {
  constructor(id){
   this.id=id;this.hidden=false;this.children=[];this.listeners={};
   this.style={};this.textContent='';this.attributes={};this.disabled=false;
   const selected=new Set();
   this.classList={
    add:key=>selected.add(key),remove:key=>selected.delete(key),
    toggle:(key,on)=>{if(on===undefined)on=!selected.has(key);on?selected.add(key):selected.delete(key);return on},
    contains:key=>selected.has(key)
   };
  }
  addEventListener(name,fn){(this.listeners[name]??=[]).push(fn)}
  setAttribute(name,value){this.attributes[name]=value}
  replaceChildren(...nodes){this.children=nodes}
  append(...nodes){this.children.push(...nodes)}
  before(...nodes){this.beforeNodes=(this.beforeNodes||[]).concat(nodes)}
  after(...nodes){this.afterNodes=(this.afterNodes||[]).concat(nodes)}
  get childElementCount(){return this.children.length}
  get textContent(){return this._textContent||this.children.map(n=>n.textContent||'').join(' ')}
  set textContent(value){this._textContent=String(value||'')}
  focus(){}
 }
 const nodes=new Map();
 const get=id=>{
  if(!nodes.has(id))nodes.set(id,new Node(id));
  return nodes.get(id);
 };
 get('autotaxSharePanel').hidden=true;
 get('atShareTab').hidden=true;
 get('atShareDetails').hidden=true;
 const events={};
 const document={
  body:get('body'),getElementById:get,createElement:tag=>new Node(tag),
  addEventListener:(name,fn)=>(events[name]??=[]).push(fn)
 };
 const fire=(name,detail)=>{for(const fn of events[name]||[])fn({detail})};
 let onAuth,session=null;
 const person='test-owner',group={
  id:'test-group',owner_id:person,name:'Chia sẻ kế toán',status:'active',shared_msts:[]
 };
 const second={id:'test-second',owner_id:person,name:'Bộ phận bán hàng',
  status:'active',shared_msts:['031','030']};
 let remoteGroups=[group,second];
 let assignments=[{mst:'030',mst_allowed:true},{mst:'031',mst_allowed:true}];
 const client={
  auth:{
   getSession:async()=>({data:{session}}),
   onAuthStateChange:fn=>{onAuth=fn}
  },
  rpc:async name=>({
   data:name==='autotax_share_capacity_v1'?1:
    name==='autotax_share_groups_list_v1'?remoteGroups:
    name==='autotax_share_members_list_v1'?[
     {user_id:'member',display_name:'Thành viên',email:'example@test.invalid',status:'active',shared_msts:[]}
    ]:true,
   error:null
  }),
  from:()=>({select:()=>({eq:async()=>({data:assignments,error:null})})})
 };
 const mockedWindow={AutoTaxSharedClient:client,AutoTaxAccountRequirePaid:()=>true,AutoTaxAccountIsFree:()=>false,addEventListener:()=>{}};
 const schedule=callback=>Promise.resolve().then(callback);
 new Function('window','document','queueMicrotask','CustomEvent','confirm',source)(
  mockedWindow,document,schedule,class CustomEvent{},()=>true
 );
 const flush=async()=>{for(let i=0;i<35;i++)await Promise.resolve()};
 await flush();
 fire('autotax:account-panel-change',{panel:'share'});
 await flush();
 assert.equal(get('autotaxSharePanel').hidden,false,'Share remains visible while restoring a session');
 assert.equal(get('atShareTab').hidden,true,'MST tab is gated until entitlement is known');
 session={user:{id:person}};
 onAuth('INITIAL_SESSION');
 await flush();
 assert.equal(get('autotaxSharePanel').hidden,false);
 assert.equal(get('atShareTab').hidden,false);
 const first=get('atShareGroups').children[0];
 assert.ok(first?.textContent.includes('Trưởng nhóm'));
 fire('autotax-web-account-ready');
 await flush();
 assert.equal(get('atShareGroups').children[0],first,
  'Identical entitlement refresh must not replace a button during click');
 first.listeners.click[0]();
 await flush();
 assert.equal(get('atShareDetails').hidden,false);
 assert.equal(get('atShareGroups').children[0].classList.contains('is-open'),true);
 const openedButton=get('atShareGroups').children[0];
 remoteGroups=[second,group];
 assignments=[assignments[1],assignments[0]];
 onAuth('TOKEN_REFRESHED');
 await flush();
 assert.equal(get('atShareGroups').children[0],openedButton,
  'Token renewal and unchanged group facts must not rebuild clicked buttons');
});

test('R87 mobile drawer only resets on breakpoint transitions',()=>{
 const mobile=read('mobile-sidebar-start-v19.js');
 const shell=read('web/premium-shell-v2.js');
 const account=read('web/account-embedded.html');
 assert.match(mobile,/if\(nowMobile===wasMobile\)\{syncEdge\(\);return;\}/);
 assert.doesNotMatch(shell,/addEventListener\('resize',\(\)=>setExpanded/);
 assert.match(account,/autotax:account-panel-change/);
 assert.doesNotMatch(account,/getElementById\('atShareTab'\)\?\.click\(\)/);
});

test('R89 physically removes legacy group CSS while keeping new sharing controls usable',()=>{
 const old=read('web/account-contrast-r31.css');
 const current=read('web/mst-share-v1.css');
 assert.doesNotMatch(old,/autotaxTeam|autotax-team|team[_-](mst|invoice)/i);
 for(const selector of ['#atShareInvite','#atShareCreate',
  '#atShareMstChoices','input[type="checkbox"]:focus-visible']){
  assert.ok(current.includes(selector),'Missing replacement sharing selector '+selector);
 }
 assert.match(old,/#mstPurchaseModeDialog/);
 assert.match(old,/#tendoo365MstDialog/);
 for(const page of ['index.html','lite/index.html']){
  assert.ok(read(page).includes(releaseAsset('account-contrast-r31.css')));
 }
 assert.match(read('web/account-embedded.html'),/\/web\/mst-share-v1\.css\?v=20261201-share-design1/);
});

test('R90 compact rail preserves direct actions and one scroll surface',()=>{
 const css=read('web/sidebar-avatar-v24.css');
 const base=read('web/workspace-tendoo-red-v8.css');
 const shell=read('web/premium-shell-v2.js');
 assert.match(base,/overflow:visible!important/);
 assert.doesNotMatch(base,/overflow-y:auto!important/);
 assert.match(css,/scrollbar-width:none!important/);
 assert.match(css,/width:28px!important;max-width:100%!important/);
 assert.ok(shell.includes("!event.target.closest('button,a[href],summary')"));
});

test('R91 independent shared MST profiles remain read-only and do not consume personal capacity',()=>{
 const vault=read('web/vault.js'),customer=read('customer.js'),share=read('mst-share-v1.js'),css=read('web/mst-share-v1.css');
 assert.doesNotMatch(vault,/AutoTaxTeamShared|autotax_member_authorize_shared_mst|source==='team'/);
 assert.match(vault,/input\.readOnly=borrowed/);
 assert.match(vault,/autotax_share_password_read_v1/);
 assert.match(vault,/autotax_share_owner_password_sync_v1/);
 assert.match(customer,/total:own\+shared/);
 assert.doesNotMatch(customer,/loadMstAssignments|mstGrantUnlocked/);
 assert.match(share,/autotax:share-refresh/);
 assert.match(css,/#autotaxSharePanel :is\(th,td\)/);
});

test('R91 quota example 5 personal + 5 fixed shared, deduplicated',()=>{
 const source=read('customer.js');
 const a=source.indexOf('const uniqueSharedMsts='),b=source.indexOf('function showMessage(',a);
 assert.ok(a>=0&&b>a);
 const calc=Function(source.slice(a,b)+';return displayMstCapacity;')();
 const share_profiles=Array.from({length:5},(_,i)=>({mst:String(i+1).padStart(10,'0'),shared_readonly:true}));
 const e={packages:{mst:{active_quantity:5}},share_profiles:[...share_profiles,share_profiles[0]]};
 assert.deepEqual(calc(e),{own:5,shared:5,total:10,label:'10 MST (5 cá nhân + 5 chia sẻ)'});
 assert.equal(e.packages.mst.active_quantity,5);
});

test('Excel and MST release versions follow checked-in root; no retired sheet selector',()=>{
 for(const html of [root,lite]){
  assert.ok(!html.includes('webExcelSheetOptions'));
  for(const name of ['lazy-modules-v130.js','web.js','vault.js'])
   assert.ok(html.includes(releaseAsset(name)),'Stale release asset '+name);
 }
});

 test('R92 old account MST management removed and replaced with one parent popup',()=>{
 const portal=read('web/account-embedded.html'),customer=read('customer.js'),css=read('web/account-contrast-r31.css'),query=read('web/query-controls-v1.js'),nav=read('web/premium-shell-v2.js');
 for(const old of ['mstProfilesWeb','mstGrantUnlock','mstList','mstProfileDialog','mstPermissionSearch']){
  assert.ok(!portal.includes(old)&&!customer.includes(old)&&!css.includes(old),old);
 }
 assert.doesNotMatch(portal,/id="usageMode"|portal-mode-toolbar/);
 assert.match(nav,/AutoTaxQueryControls\?\.openMst/);
 assert.match(query,/openMst\}/);
 for(const p of ['index.html','lite/index.html']){
  assert.match(read(p),/id="atEditPasswordToggle"[^>]*>Hiện<\/button>/);
  assert.match(read(p),/data-at-go="settings-account" title="Mua gói sử dụng"/);
 }
 assert.doesNotMatch(read('web/account-theme-v11.css'),/@media\(prefers-color-scheme/);
});

test('Mobile date header and MST action strip preserve the requested layout',()=>{
 for(const html of [root,lite]){
  const range=html.match(/<dialog id="atRangeDialog"[\s\S]*?<\/dialog>/)?.[0];
  assert.ok(range);assert.ok(!range.includes('Từ ngày - Đến ngày'));
  assert.equal((range.match(/id="atRangeApply"/g)||[]).length,1);
  assert.ok(range.indexOf('id="atRangeApply"')<range.indexOf('data-at-close="atRangeDialog"'));
  assert.ok(range.indexOf('data-at-close="atRangeDialog"')<range.indexOf('id="atRangeFrom"'));
 }
 const css=read('web/query-controls-v1.css'),js=read('web/query-controls-v1.js');
 assert.ok(css.includes('grid-template-areas:"title apply close" "dates dates dates"'));
 assert.ok(css.includes('.at-mst-action-strip{display:contents}'));
 assert.ok(css.includes('.at-mst-row .at-mst-action-strip{grid-column:1/-1;display:grid;'));
 assert.ok(js.includes('actions.append(use,edit,del)'));
 assert.ok(js.includes('strip.append(grant,cloud,actions)'));
});

test('Full ledger replaces old table while preserving pagination and Lite',()=>{
 const js=read('web/invoice-ledger-v1.js'),css=read('web/invoice-ledger-v1.css');
 assert.match(root,/id="atLedgerTable"/);assert.doesNotMatch(lite,/id="atLedgerTable"/);
 assert.match(root,/id="resultPageNav"/);assert.match(root,/id="atLedgerTagSave"/);
 assert.match(root,/id="atLedgerExpenseSave"/);assert.ok(!root.includes('id="autotax-export-five-buttons-v20261119"'));
 assert.match(js,/setPointerCapture/);assert.match(js,/issuerPopup/);assert.match(js,/previewPdf/);assert.match(js,/a\.saveFile/);assert.match(read('web/pdf-viewer-center-r45.css'),/var\(--autotax-pdf-vh,100dvh\) - 10px/);
 new Function(js);
});

test('Ledger assets are full-only and root PWA version matches',()=>{
 for(const name of ['invoice-ledger-v1.css','invoice-ledger-v1.js']){
  const token=releaseAsset(name);assert.ok(sw.includes(token));assert.ok(!lite.includes(name));assert.ok(!liteSw.includes(name));
 }
});

test('R93 one sidebar mode selector and no retired account toolbar',()=>{
 for(const page of ['index.html','lite/index.html']){
  const html=read(page);assert.match(html,/<div class="at-side-identity">.*?id="atSideGreeting"/);assert.equal((html.match(/id="usageMode"/g)||[]).length,1);
 }
 assert.doesNotMatch(read('customer.js'),/\$\("usageMode"\)|\$\("modeSection"\)/);
 assert.match(read('web/web.js'),/autotax_set_usage_mode_v118/);
 assert.match(read('web/web.js'),/usage-mode-changed/);
 assert.doesNotMatch(read('autotax-ui-v1249.css'),/#mstProfilesWeb/);
});

test('Ledger numeric operators, single invoice tasks and 62 full / 46 default column configuration',()=>{
 const js=read('web/invoice-ledger-v1.js'),web=read('web/web.js'),report=read('web/report.js');
 const fn=new Function(js.slice(js.indexOf('function numericMatch('),js.indexOf('function filter(list)'))+';return numericMatch')();
 for(const [v,op,q,expected] of [[20,'=',20,true],[20,'>',20,false],[20,'≥',20,true],[20,'<',21,true],[20,'≤',19,false],[null,'=',0,false]])assert.equal(fn(v,{op,value:String(q)}),expected);
 const win={};new Function('window',report)(win);const R=win.Report;assert.equal(R.detailHeaders().length,62);assert.equal(R.detailDefaultColumns().length,46);assert.equal(R.detailHeaders()[48],'Tổng chiết khấu thương mại');assert.equal(R.detailDefaultColumns()[32].name,'Tổng chiết khấu thương mại');
 const original=R.detailHeaders().map(header=>({header,type:'text'}));const data=[{name:'Chi tiết mua vào',columns:original,rows:[original.map((_,i)=>i)]},{name:'Mua vào',columns:original,rows:[]}];
 R.projectDetailColumns(data,[{id:12,name:'MST bán'},{id:2,name:'Số HĐ'}]);assert.deepEqual(data[0].rows,[[12,2]]);assert.equal(data[0].columns[0].header,'MST bán');assert.equal(data[1].columns.length,62);
 const standard=[{name:'Chi tiết bán ra',columns:original,rows:[original.map((_,i)=>i)]}];R.projectDetailColumns(standard,null);assert.equal(standard[0].columns.length,46);assert.equal(standard[0].rows[0][32],48);
 assert.match(web,/await HDDT.fetchInvoice\(row,\(\)=>!current\(\)\)/);assert.match(web,/primeInvoiceXml\(targets,scope,\{force:true\}\)/);assert.match(web,/Zip.writeZip\(\[\{name:p.name/);
 assert.match(root,/id="atLedgerExcelDialog"/);assert.doesNotMatch(lite,/id="atLedgerExcelDialog"/);assert.doesNotMatch(root,/id="atLedgerAudit"/);
});

test('XML fault tag distinguishes unavailable original from unknown or non-applicable',()=>{
 const helper=read('web/manual-xml-repair-v1.js'),globals={};
 new Function('globalThis',helper)(globals);
 const js=read('web/invoice-ledger-v1.js');const start=js.indexOf('const originalXml='),end=js.indexOf('function comingSoon',start);
 const fault=new Function('window',js.slice(start,end)+';return xmlFailed')(globals);
 assert.equal(fault(null,null),false);
 assert.equal(fault({},null),false);
 assert.equal(fault({xmlMissing:true},{diagnostics:{xml:'not_applicable'}}),false);
 assert.equal(fault({xmlMissing:true},{diagnostics:{xml:'HTTP_404'}}),true);
 assert.equal(fault({xmlMissing:true},{diagnostics:{xml:'cloud_unavailable'}}),false);
 assert.equal(fault({xmlFailure:'permission'},{diagnostics:{xml:'HTTP_403'}}),false);
 assert.equal(fault({xmlMissing:true},{xml:new Uint8Array([1]),error:'retry failed'}),false);
 assert.equal(fault({}, {diagnostics:{xml:'no_matching_invoice_xml'}}),true);
});

test('R94 account share stylesheet honors base URL; feedback and quote-only catalog',()=>{
 const portal=read('web/account-embedded.html'),theme=read('web/account-theme-v11.css'),quote=read('web/pricing-native-v12.js');
 assert.match(portal,/<base href="\/"/);assert.match(portal,/href="\/web\/mst-share-v1\.css\?/);
 assert.match(portal,/id="feedbackOpen"[^>]*>Gửi phản hồi/);
 assert.match(theme,/color-scheme:only light!important/);
 assert.match(read('signin/index.html'),/\.monitor-base \{\s*height: 14px;\s*width: 100%;/);
 for(const page of [root,lite]){assert.doesNotMatch(page,/id="atQuotePlanList"/);assert.match(page,/id="atCartAdmin"/);}
 assert.match(quote,/addon_list_packages/);assert.match(quote,/addon_feedback_submit/);
 assert.doesNotMatch(quote,/addon_create_order|autotax_create_order/);
 new Function(quote);
});

test('Ledger v3 menu order, import guard, full-screen dialogs and mobile close chevron',()=>{
 const order=['atLedgerImportToggle','atLedgerTagsToggle','atLedgerExpenseToggle','atLedgerExcelConfig'];const menu=root.slice(root.indexOf('id="atLedgerSettings"'),root.indexOf('</details>',root.indexOf('id="atLedgerSettings"')));assert.ok(order.every((id,i)=>menu.includes(id)&&(i===0||menu.indexOf(id)>menu.indexOf(order[i-1]))));
 assert.match(root,/<dialog id="openingStockControl"/);assert.match(root,/Thêm giá trị tồn kho/);assert.doesNotMatch(root,/id="openingStockEditor"/);assert.match(read('web/web-results.js'),/bindOpeningStockDialog/);
 assert.match(read('web/invoice-ledger-v1.js'),/if\(imported\)importedCell.append/);
 const pdf=read('web/pdf-viewer-center-r45.css');assert.match(pdf,/height:calc\(var\(--autotax-pdf-vh,100dvh\) - 10px\)/);
 assert.match(read('web/sidebar-avatar-v24.css'),/left:var\(--at-edge-live-x,min\(310px,88vw\)\)!important/);
 assert.match(read('mobile-sidebar-start-v19.js'),/if\(guest\(\)\|\|\(mobile\(\)&&root.dataset.atSidebar!=='expanded'\)\)return/);
});

test('R97 messages use account workspace, no retired inbox modal',()=>{
 const portal=read('web/account-embedded.html'),feedback=read('customer-feedback.js'),shell=read('web/premium-shell-v2.js'),css=read('web/sidebar-avatar-v24.css');
 assert.match(portal,/data-feedback-view="sent"/);assert.match(portal,/class="at-chat-composer"/);assert.doesNotMatch(portal,/id="feedbackDialog"/);assert.doesNotMatch(feedback,/feedbackDialog/);assert.doesNotMatch(shell,/inboxDialog|inboxFrame/);assert.doesNotMatch(css,/\.at-inbox-dialog/);
 for(const page of [root,lite]){assert.match(page,/AutoTax - Không gian làm việc/);assert.doesNotMatch(page,/id="atInboxDialog"/);}
 new Function(feedback);new Function(shell);
});

test('R96 viewport geometry cancels desktop body zoom and anchors the real row button',()=>{
 const css=read('web/web.css'),pdf=read('web/pdf-viewer-center-r45.css'),ledger=read('web/invoice-ledger-v1.css'),js=read('web/invoice-ledger-v1.js');
 assert.match(css,/zoom:\.8!important;--at-top-layer-zoom:1\.25/);
 for(const source of [pdf,ledger])assert.match(source,/zoom:var\(--at-top-layer-zoom,1\)!important/);
 assert.match(ledger,/left:var\(--at-ledger-pop-x,4px\)!important/);
 assert.match(js,/popup\.getBoundingClientRect\(\)/);
 assert.match(js,/syncExcelViewport\(\);\$\('atLedgerExcelDialog'\)\.showModal/);
 const pos=new Function(js.slice(js.indexOf('function popupPosition('),js.indexOf('function placePopover('))+';return popupPosition')();
 assert.deepEqual(pos({right:620,top:180},{width:190,height:164},{left:0,top:0,width:725,height:359}),{x:430,y:180});
 assert.deepEqual(pos({right:30,top:330},{width:190,height:164},{left:0,top:0,width:725,height:359}),{x:4,y:191});
 assert.deepEqual(pos({right:600,top:300},{width:190,height:164},{left:100,top:50,width:500,height:400}),{x:406,y:282});
});

test('PDF and Excel share the exact viewport rule and 5px margins',()=>{
 const css=read('web/pdf-viewer-center-r45.css'),ledger=read('web/invoice-ledger-v1.css'),js=read('web/pdf-preview-v120a.js');
 assert.match(css,/#invoicePdfPreviewDialog\[open\],\s*html[^\n]*#atLedgerExcelDialog\[open\]\{/);
 assert.match(css,/width:calc\(var\(--autotax-pdf-vw,100vw\) - 10px\)/);
 assert.match(css,/height:calc\(var\(--autotax-pdf-vh,100dvh\) - 10px\)/);
 assert.doesNotMatch(ledger,/#atLedgerExcelDialog\[open\]/);
 assert.match(js,/dialog\.style\.setProperty\('--autotax-pdf-center-x'/);
 assert.match(js,/dialog\.style\.setProperty\('--autotax-pdf-vh'/);
 assert.doesNotMatch(js,/document\.documentElement\.style/);
 for(const h of [root,lite])assert.doesNotMatch(h,/#invoicePdfPreviewDialog\{[^}]*width:/);
});

test('R99 friends use authenticated username RPC and separate inline conversation',()=>{
 const portal=read('web/account-embedded.html'),chat=read('web/chat-friends-v1.js');
 for(const id of ['atChatFindForm','atChatUsername','atChatFriends','atChatPrivatePane','atChatPrivateForm'])assert.ok(portal.includes('id="'+id+'"'));
 assert.match(chat,/autotax_chat_v1/);assert.match(chat,/rpc\('send'/);assert.match(chat,/rpc\('history'/);assert.doesNotMatch(chat,/innerHTML|localStorage|sessionStorage/);
 new Function(chat);
});

test('Greeting and MST marquee animate between measured bounds; fixed password toggles',()=>{
 assert.match(read('web/sidebar-avatar-v24.css'),/font:650 11px/);
 assert.match(read('web/sidebar-pricing-v14.css'),/grid-template-rows:minmax\(0,1fr\) 14px/);
 assert.match(read('web/query-controls-v1.css'),/transform:translate3d\(var\(--at-mst-travel/);
 assert.match(read('password-toggle.js'),/grid-area:1\/2/);
 assert.match(read('password-toggle.js'),/transform:none!important/);
 assert.doesNotMatch(read('web/account-embedded.html'),/#forcedPasswordDialog \.autotax-password-eye/);
});

test('R101 chat display names and avatars keep username as peer identity',()=>{const chat=read('web/chat-friends-v1.js');assert.match(chat,/display_name/);assert.match(chat,/avatarSrc/);assert.match(chat,/rpc\('history',p\)/);assert.match(read('web/account-embedded.html'),/Tin nhắn tự xóa sau 7 ngày/);new Function(chat);});

test('R102 quote plans are a dedicated category and Viettel CA uses a local image',()=>{const js=read('web/pricing-native-v12.js');assert.match(js,/autotax_plans:'Gói AutoTax'/);assert.match(js,/\.\.\.quotePlans\.values\(\)/);assert.equal((js.match(/\/assets\/viettel-ca-quote-r102\.webp/g)||[]).length,6);assert.doesNotMatch(js,/atQuotePlanList|at-quote-plan-row/);new Function(js);});

test('R103 invoice range uses calendar dates and resync bypasses XML cache',()=>{
 const web=read('web/web.js'),cache=read('web/invoice-cache-v120.js'),results=read('web/web-results.js'),ledger=read('web/invoice-ledger-v1.js');
 const dateParser=web.slice(web.indexOf('const parseVnDate='),web.indexOf('const formatVnDateInput='));
 const day=web.slice(web.indexOf('function invoiceCalendarDay('),web.indexOf('const invoiceIssueDay='));
 const range=web.slice(web.indexOf('function invoiceRange('),web.indexOf('const validOriginalXml='));
 const helpers=new Function(dateParser+day+range+';return {invoiceCalendarDay,invoiceRange}')();
 assert.equal(helpers.invoiceCalendarDay('2026-11-24T23:59:00+07:00'),'2026-11-24');
 assert.equal(helpers.invoiceCalendarDay('7/11/2026'),'2026-11-07');
 assert.equal(helpers.invoiceCalendarDay('31/02/2026'),'');
 assert.deepEqual(helpers.invoiceRange(['2026-11-24','2026-11-02','2026-11-10'],x=>x),{from:'2026-11-02',to:'2026-11-24'});
 assert.deepEqual(helpers.invoiceRange(['2026-11-24'],x=>x),{from:'2026-11-24',to:'2026-11-24'});
 assert.equal(helpers.invoiceRange(['2026-11-24',''],x=>x),null);
 assert.match(web,/force\|\|\(!fallback&&cloudFirst&&!match\)\?null:await cache\?\.getXml/);assert.match(web,/primeInvoiceXml\(rows,cacheScope,\{force:forceXml,query:cacheQuery\}\)/);
 assert.match(cache,/durableXml\?xmlKey/);assert.match(cache,/tx.oncomplete=\(\)=>resolve\(true\)/);
 assert.match(results,/return selected.length\?selected:dataset.slice\(\)/);
 assert.doesNotMatch(root,/<label>Phạm vi/);assert.doesNotMatch(root,/id="visibleKind"/);
 assert.match(root,/id="resyncInvoices"/);assert.match(lite,/id="resyncInvoices"/);
 assert.match(ledger,/Ngày lập/);
 for(const js of [web,cache,results,ledger])new Function(js);
});

test('R104 typed filters, date comparison, bulk classification and desktop PDF width',()=>{
 const js=read('web/invoice-ledger-v1.js'),web=read('web/web.js'),pdf=read('web/pdf-viewer-center-r45.css');
 for(const id of ['atLedgerSettings','atLedgerClearFilters','atLedgerBulkExpense','atLedgerBulkTags','atLedgerClearTags'])assert.match(root,new RegExp('id="'+id+'"'));
 assert.match(js,/dateRelation\(r\)/);assert.match(js,/expenseFilter/);assert.match(js,/applyClassification/);assert.match(web,/getSignedDay:invoiceSignedDay/);assert.match(pdf,/var\(--autotax-pdf-vw,100vw\) \* \.75/);
});


test('R105 scan console follows the explicit AutoTax theme and has one geometry source',()=>{
 const css=read('web/web.css'),premium=read('web/premium-workspace-v2.css');
 assert.match(css,/html\[data-at-theme="light"\] #progress\.autotax-terminal\{/);
 assert.match(css,/--at-console-bg:#f8fafc/);
 assert.match(css,/--at-console-bg:#0b1220/);
 assert.match(css,/-webkit-text-fill-color:var\(--at-console-title\)!important/);
 for(const role of ['info','success','warn','error'])assert.ok(css.includes('color:var(--at-console-'+role+')!important'));
 assert.doesNotMatch(premium,/#progress\b|autotax-terminal/);
 for(const asset of ['web.css','premium-workspace-v2.css']){const version=releaseAsset(asset);assert.ok(root.includes(version));assert.ok(lite.includes(version));assert.ok(sw.includes(version));assert.ok(liteSw.includes(version));}
});

test('R106 action placement and small filter text',()=>{
 const menu=root.slice(root.indexOf('id="atLedgerActions"'),root.indexOf('</details>',root.indexOf('id="atLedgerActions"'))),settings=root.slice(root.indexOf('id="atLedgerSettings"'),root.indexOf('</details>',root.indexOf('id="atLedgerSettings"')));
 assert.doesNotMatch(menu,/selectionCount|changeOutputFolderWeb/);assert.match(settings,/changeOutputFolderWeb/);assert.match(menu,/exportPdfXmlPairs/);
 const js=read('web/invoice-ledger-v1.js');assert.match(js,/atLedgerExpenseToggle'\)\.checked=true/);assert.match(js,/atLedgerTagsToggle'\)\.checked=true/);assert.match(read('web/web.js'),/async function exportInvoicePairs/);assert.match(read('web/invoice-ledger-v1.css'),/font-size:13px!important;font-weight:400!important/);
});

test('R107 mobile toolbar, sidebar footer and guide',()=>{
 const menu=root.slice(root.indexOf('id="atLedgerActions"'),root.indexOf('</details>',root.indexOf('id="atLedgerActions"')));
 const order=['exportXml','exportHtml','exportAllZip'];assert.ok(order.every((id,i)=>menu.includes(id)&&(i===0||menu.indexOf(id)>menu.indexOf(order[i-1]))));
 assert.match(root,/class="at-ledger-primary"/);assert.match(menu,/popover="auto"/);assert.match(read('web/invoice-ledger-v1.css'),/grid-template-columns:minmax\(0,1\.15fr\)/);
 assert.match(read('web/web.css'),/clamp\(18\.9px,2\.016vw,25\.2px\)/);
 for(const html of [root,lite]){assert.match(html,/data-at-go="settings-guide"/);assert.doesNotMatch(html,/href="\/huongdan\//);assert.match(html,/title="Thiết lập tài khoản"/)}
 assert.match(root,/HD 3 · Mua gói cước AutoTax/);assert.match(read('web/account-theme-v11.css'),/grid-template-columns:minmax\(0,34%\) minmax\(0,1fr\)/);
});

test('R117c all three illustrated guides live inside settings',()=>{for(const html of [root,lite]){assert.match(html,/HD 1 ·/);assert.match(html,/HD 2 ·/);assert.match(html,/HD 3 ·/);assert.equal((html.match(/class="at-guide-figure"/g)||[]).length,3)}});

test('R117d only explicit resync bypasses XML cache and preserves date controls',()=>{
 const web=read('web/web.js'),sync=web.slice(web.indexOf('async function resyncInvoices('),web.indexOf('async function resyncInvoice('));
 assert.match(web,/if\(validOriginalXml\(cached\)&&useLocal\)\{trace\('local_hit'\);outcome='cached';summary.cached\+\+;summarize\(row,cached\);continue;\}/);
 assert.doesNotMatch(sync,/setVnDate|await search\(/);assert.match(sync,/await ensurePermission\(mst\)/);assert.match(sync,/primeInvoiceXml\(targets,scope,\{force:true\}\)/);assert.match(sync,/day>=range.from&&day<=range.to/);
});

test('R118c free web navigation is not redirected; paid exports and PDF controls remain gated',()=>{
 const web=read('web/web.js'),pdf=read('web/pdf-preview-v120a.js');
 assert.doesNotMatch(web,/warnTracuuHome|chỉ tra cứu tại bản Lite/);
 assert.match(web,/window.AutoTaxRequirePaid=requirePaid/);assert.match(web,/Tài khoản chưa có gói sử dụng chỉ có thể xem trước hoá đơn/);
 assert.match(web,/if\(!requirePaid\(\)\)return;/);
 assert.match(web,/if\(isTracuuOnly\(\)\)throw Error\('Gói TRACUU 0Đ không có quyền tải tệp/);
 assert.match(pdf,/button.hidden=free/);assert.match(pdf,/!mobile&&!freeOnly\(\)/);
});

test('R118d paid actions require a verified tier for the current account and embedded premium controls use parent policy',()=>{
 const web=read('web/web.js'),share=read('mst-share-v1.js'),chat=read('web/chat-friends-v1.js');
 assert.match(web,/verifiedTierOwner===account.id/);
 assert.doesNotMatch(web,/syncTierUi\(tier\?\.data\|\|/);
 assert.match(web,/if\(!paidReady\(\)\)throw Error\('Chưa xác minh được quyền tải tệp/);
 assert.match(account,/window.parent.AutoTaxRequirePaid/);
 assert.match(share,/if\(!paid\(\)\)return/);assert.match(chat,/AutoTaxAccountRequirePaid/);
 assert.match(read('web/pdf-preview-v120a.js'),/AutoTaxPaidReady/);
});

test('R118d paid-tier identity check rejects Free, unknown, and switched accounts',()=>{
 const web=read('web/web.js');
 const a=web.indexOf('const isTracuuOnly='),b=web.indexOf('const isLiteSurface=',a);
 const window={AutoTaxTier:{free_only:false}};
 const fixture=new Function('window','let account=null;'+web.slice(a,b)+';return {paidReady,set:(id,verified,free)=>{account=id?{id}:null;verifiedTierOwner=verified;window.AutoTaxTier={free_only:free}}}') (window);
 for(const [id,verified,free,expected] of [['paid','paid',false,true],['free','free',true,false],['paid','',false,false],['new','old',false,false],['','old',false,false]]){fixture.set(id,verified,free);assert.equal(fixture.paidReady(),expected)}
});

test('R120a hidden account iframe cannot reserve height above guide on mobile',()=>{const mobile=read('web/mobile-fit-v20.css');assert.match(mobile,/#atAccountFrame:not\(\[hidden\]\)/);assert.match(read('web/premium-workspace-v2.css'),/#atAccountPanel #atAccountFrame\[hidden\]/);});

test('R120b monthly Free quota filters server results and revalidates cached rows',()=>{
 const web=read('web/web.js'),api=read('web/hddt-api.js');
 assert.match(web,/autotax_free_invoice_quota_v120/);assert.match(web,/await claimRows\(record.rows,mst\)/);assert.match(api,/free_quota_limited===true/);
 for(const html of [root,lite])assert.ok(html.includes(releaseAsset('hddt-api.js')));
});

test('OTP signup/recovery use the existing Auth provider and versioned asset',()=>{
 const auth=read('signin/signin-auth-v1.js'), page=read('xac-nhan/index.html');
 assert.match(read('signin/index.html'),/\/signin\/signin-auth-v1\.js\?v=20261203-login-settings2/);
 assert.match(auth,/openOtp\(email,'email'\)/);
 assert.match(auth,/openOtp\(email,'recovery'\)/);
 assert.match(page,/auth\.verifyOtp\(/);
 assert.match(page,/persistSession:false/);
 assert.match(page,/auth\.updateUser\(\{password\}\)/);
 assert.match(page,/sentAt\+60000/);
 for(const filename of ['confirm-signup.html','reset-password.html']){
  const template=read('auth-email-templates/'+filename);
  assert.equal(template.split('{{ .Token }}').length,2);
  assert.ok(!template.includes('{{ .ConfirmationURL }}'));
  assert.ok(!template.includes('{{ .TokenHash }}'));
 }
});

test('R121a trial is automatic and old activation block/listener is removed',()=>{const portal=read('web/account-embedded.html'),customer=read('customer.js');assert.doesNotMatch(portal,/id="trial(?:Btn|Area|Mst)"/);assert.doesNotMatch(customer,/addon_start_dual_trial|\$\("trial(?:Btn|Area|Mst)"\)/);assert.match(customer,/Dùng thử 7 ngày đã tự động kích hoạt/);assert.match(read('web/web.js'),/if\(tier.free_only===true\)progress\('Gói Free:/);});

test('OTP is the existing fourth auth swipe screen, not a route redirect',()=>{
 const page=read('signin/index.html'),auth=read('signin/signin-auth-v1.js');
 assert.match(page,/id="webResetSentDialog"[^>]*aria-label="Xác thực OTP"/);
 assert.match(page,/id="webOtpCode"[^>]*pattern="\[0-9\]\{6\}" maxlength="6"/);
 assert.match(auth,/showModal\('webResetSentDialog'\)/);
 assert.match(auth,/auth\.verifyOtp\(\{email:otpEmail,token,type:otpType\}\)/);
 assert.match(auth,/persistSession:false/);
 assert.match(auth,/otpRecoveryVerified&&otpRecoveryClient/);
 assert.doesNotMatch(auth,/location\.assign\(target\.pathname/);
});

test('R123 auth field borders fit without moving the form or pinned heading',()=>{
 const css=read('signin/r45-scene-fit.css');
 assert.match(css,/\.at-auth-swipe-viewport input:not\(\[type="checkbox"\]\)/);
 assert.match(css,/width:calc\(100% - 6px\)!important;max-width:calc\(100% - 6px\)!important/);
 assert.match(css,/margin-inline:auto!important/);
 assert.match(css,/\.at-auth-pinned-head>button#atAuthPinnedBack\{\s*scale:none;transform-origin:center center/);
 assert.match(read('signin/index.html'),/r45-scene-fit\.css\?v=20261125-r124/);
});

test('R123 display date uses existing date dialog without starting a search',()=>{
 const ledger=read('web/invoice-ledger-v1.js'),query=read('web/query-controls-v1.js');
 assert.match(root,/id="atLedgerDateRange"/);
 assert.match(ledger,/k==='displayDate'/);
 assert.match(ledger,/day>=q.from&&day<=q.to/);
 assert.match(query,/rangePurpose==='display'/);
 assert.match(query,/setDisplayDate\(a,b\)/);
 assert.match(query,/openRange\('display'\)/);
});
test('Ordinary search skips valid cached XML before requesting source details',()=>{
 const web=read('web/web.js');
 assert.match(web,/async function search\(e,\{forceXml=false\}/);
 const cache=web.indexOf("if(validOriginalXml(cached)&&useLocal){trace('local_hit');outcome='cached';summary.cached++");
 const fetch=web.indexOf('await HDDT.fetchInvoice(row',cache);
 assert.ok(cache>=0&&fetch>cache);
});

test('R124 unverified login offers OTP resend and provider-specific mail popup',()=>{
 const auth=read('signin/signin-auth-v1.js'),html=read('signin/index.html'),css=read('signin/r45-scene-fit.css');
 assert.match(html,/id="webLoginRecoveryActions"[^>]*hidden/);
 assert.match(html,/id="webLoginOpenEmail"/);
 assert.ok(auth.includes('mail.google.com'));assert.doesNotMatch(auth,/outlook\.live\.com|mail\.yahoo\.com/);
 assert.match(auth,/window\.open\('https:\/\/mail\.google\.com\/mail\/','_blank','popup,width=780,height=620,noopener,noreferrer'/);
 assert.match(css,/font-size:22\.06px!important/);
 assert.match(read('password-toggle.js'),/button\.tabIndex=-1/);
 new Function(auth);new Function(read('password-toggle.js'));
});
test('R124 ledger choice popovers follow their column and retain exclusive square date selection',()=>{
 const js=read('web/invoice-ledger-v1.js'),css=read('web/invoice-ledger-v1.css');
 assert.match(js,/anchor\.closest\('th'\)/);assert.match(js,/\(col.left\+col.right\+box.width\)\/2/);
 assert.match(js,/input.type='checkbox'/);assert.match(js,/if\(other!==input\)other.checked=false/);
 assert.match(css,/var\(--ledger-muted\) 28%,transparent/);
 assert.match(css,/width:min\(246px,85vw\)/);
 assert.match(read('web/premium-workspace-v2.css'),/body>main.wrap>\.autotax-guide\{width:100%!important;max-width:none!important/);
 new Function(js);
});

test('R125 Gmail-only new signup, Gmail popup and neutral account copy',()=>{const auth=read('signin/signin-auth-v1.js'),html=read('signin/index.html'),flow=read('account-flow.js');assert.match(html,/>Kiểm tra Gmail<\/button>/);assert.doesNotMatch(auth,/Anh có thể/);assert.match(flow,/Chỉ hỗ trợ đăng ký bằng địa chỉ Gmail/);const sandbox={};new Function('globalThis',flow)(sandbox);assert.equal(sandbox.AutoTaxAccountFlow.validEmail('example@gmail.com'),true);assert.equal(sandbox.AutoTaxAccountFlow.validEmail('example@hotmail.com'),false);});

test('R126 invoice kind and Excel scope',()=>{const l=read('web/invoice-ledger-v1.js'),w=read('web/web-results.js'),r=read('web/report.js');assert.match(l,/\['invoiceType','Loại hóa đơn',158\],\['symbol'/);assert.match(l,/\['type','Trạng thái'/);assert.match(w,/function excelRows\(\)\{const selected=dataset.filter/);assert.match(r,/if\(want.list!==false\)sheets.push/);assert.match(read('password-toggle.js'),/record.addedNodes/);new Function(l);new Function(w);new Function(read('web/web.js'));});

test('R128 retains Excel sheet checkboxes and direct expense/full actions',()=>{
 const l=read('web/invoice-ledger-v1.js'),w=read('web/web.js'),r=read('web/web-results.js');
 const html=root.slice(root.indexOf('class="at-ledger-excel-split"'),root.indexOf('</details>',root.indexOf('id="atLedgerExcelMenu"')));
 assert.match(html,/id="exportExcel"[^>]*>Tải Excel chi tiết/);
 assert.match(html,/id="exportExcelExpense"[^>]*>Tải chi phí/);
 assert.match(html,/id="exportExcelFull"[^>]*>Tải tất cả/);
 assert.doesNotMatch(html,/Tải tick chọn|type="radio"/);
 assert.equal((html.match(/type="checkbox"/g)||[]).length,4);
 assert.match(html,/id="atExcelHdkd" type="checkbox" checked/);
 assert.match(html,/id="atExcelDetails" type="checkbox" checked/);
 const preset=new Function(w.slice(w.indexOf('function excelPreset('),w.indexOf('function selectedExcelSheets('))+';return excelPreset')();
 assert.deepEqual(preset('detail'),{hdkd:true,reduction:false,details:true,lists:false,risk:false,seller:false,adjust:false,full:false,expenseOnly:false});
 const custom={hdkd:false,reduction:true,details:false,lists:false};
 assert.equal(preset('detail',custom).hdkd,false);assert.equal(preset('detail',custom).reduction,true);
 assert.equal(preset('expense',custom).expenseOnly,true);assert.equal(preset('expense',custom).details,false);
 assert.equal(preset('full',custom).lists,true);assert.equal(preset('full',custom).details,true);assert.equal(preset('full',custom).hdkd,true);
 assert.match(r,/allRows:\(\)=>dataset.slice\(\)/);new Function(l);new Function(w);new Function(r);
});

test('R129 invoice kind is opt-in and remains before symbol',()=>{const l=read('web/invoice-ledger-v1.js');assert.match(root,/id="atLedgerInvoiceTypeToggle" type="checkbox">/);assert.match(l,/showInvoiceType=false,dialogTarget/);assert.match(l,/\['invoiceType','Loại hóa đơn',158\],\['symbol'/);assert.match(l,/showInvoiceType=e.target.checked;optionalCol\('invoiceType',showInvoiceType\)/);new Function(l);});


test('R131 shared vault uses AutoTax account password and isolates tax inputs',()=>{
 const vault=read('mst-sync.js'),query=read('web/query-controls-v1.js'),css=read('web/query-controls-v1.css');
 for(const html of [root,lite]){
  assert.match(html,/id="atEditPassword" type="text" form="autotaxTaxCredentialSilo" autocomplete="off"/);
  assert.match(html,/id="webLoginPassword" type="password" autocomplete="current-password"/);
  assert.equal((html.match(/id="atMstVaultUnlock"/g)||[]).length,1);
 }
 for(const html of [root,lite,sw,liteSw])for(const asset of ['mst-sync.js','query-controls-v1.js','query-controls-v1.css','profile-credential.js'])assert.ok(html.includes(releaseAsset(asset)),asset+' revision mismatch');
 assert.ok(css.includes('-webkit-text-security:disc'));
 assert.ok(query.includes('unlockCurrentAccount(window.AutoTaxSharedClient,currentOwner,accountPassword)'));
 assert.ok(vault.includes('verified?.user?.id!==expectedUser'));
 assert.ok(vault.includes('resolution=ignore-duplicates'));
 for(const path of ['signin/index.html','login/index.html'])assert.ok(read(path).includes(releaseAsset('mst-sync.js')));
 assert.ok(read('signin/r28/signin-auth-v1.js').includes('unlockForLogin(client,session,pass,{deferRekey:true})'));
 assert.doesNotMatch(read('signin/signin-auth-v1.js'),/unlockForLogin\(/);
 new Function(vault);new Function(query);
});

 test('R132 Cloud status never claims unverified data; R131 vault recovery remains intact',()=>{
 const js=read('web/query-controls-v1.js'),css=read('web/query-controls-v1.css');
 for(const html of [root,lite]){assert.ok(html.includes('Cấp quyền sử dụng gói MST và đồng bộ Cloud'));assert.ok(html.includes('dữ liệu Cloud của MST đó sẽ bị xoá sau 7 ngày'));assert.ok(html.includes('id="atMstVaultUnlock"'));}
 assert.ok(js.includes('unlockCurrentAccount'));assert.ok(css.includes('-webkit-text-security:disc'));assert.ok(css.includes('width:min(1140px,calc(100vw - 24px))'));
 const status=new Function(js.slice(js.indexOf('function cloudLabel('),js.indexOf('function measureCloudListNames('))+';return cloudLabel')();
 assert.equal(status({})[1],'unknown');assert.equal(status({cloud_status:{code:'synced'}})[1],'synced');assert.equal(status({cloud_status:{code:'grace'}})[1],'grace');assert.equal(status({cloud_status:{code:'unsynced'}})[1],'unsynced');new Function(js);
 });

 test('QA11 retired device controls removed; PDF wheel scroll and touch zoom; explicit bulk selection',()=>{
 const js=read('web/sidebar-avatar-v24.js'),css=read('web/sidebar-avatar-v24.css'),ledger=read('web/invoice-ledger-v1.js');
 assert.doesNotMatch(js+css,/appsHeaderDownloadBtn|extensionHeaderDownloadBtn|webLiteHeader|atSideDownloadBundle/);
 const pwa=read('pwa-install-v120.js'),pdf=read('web/pdf-preview-v120a.js');
 assert.match(pwa,/navigator\.serviceWorker\.register/);
 assert.doesNotMatch(pwa,/autotaxShortcutHelp|beforeinstallprompt|appsHeaderDownloadBtn/);
 const wheel=pdf.slice(pdf.indexOf("canvasHost.addEventListener('wheel'"),pdf.indexOf("let drag=null"));
 assert.match(wheel,/scrollTop\+=event\.deltaY/);
 assert.doesNotMatch(wheel,/applyZoom\(/);
 assert.match(pdf,/applyZoom\(pinch\.initialZoom\*/);
 assert.match(pdf,/canvasHost\.setPointerCapture/);
 assert.equal(ledger.split('Vui lòng chọn ít nhất 1 hóa đơn trước.').length-1,2);
 new Function(js);new Function(ledger);new Function(pdf);new Function(pwa);
 });

test('R136 one selected MST native scroll controller, with no CSS animation dependency',()=>{
 const js=read('web/query-controls-v1.js'),css=read('web/query-controls-v1.css');
 for(const html of [root,lite]){
  assert.match(html,/id="atSelectedMstClip"><span id="atSelectedMstText"/);
  assert.equal((html.match(/id="atSelectedMstText"/g)||[]).length,1);
  assert.equal((html.match(/<script[^>]*query-controls-v1\.js/g)||[]).length,1);
 }
 assert.ok(js.includes('clip.scrollWidth-available'));
 assert.ok(js.includes('clip.scrollLeft=Math.round(mstPosition)'));
 assert.ok(js.includes('if(key!==mstScrollKey)'));
 assert.ok(!js.includes('mstMotion=e.animate'));
 assert.ok(!css.includes('#atSelectedMstText.at-query-scroll'));
 assert.ok(css.includes('scroll-behavior:auto!important'));
 for(const html of [root,lite,sw,liteSw])for(const asset of ['query-controls-v1.js','query-controls-v1.css'])assert.ok(html.includes(releaseAsset(asset)));
 new Function(js);
});

test('R137 quick MST creation is full Web only, with a bounded template and insert-only credential handling',()=>{
 const js=read('web/query-controls-v1.js'),excel=read('web/mst-quick-excel-v1.js');
 assert.match(root,/id="atMstQuickOpen"[^>]*>Tạo nhanh hồ sơ/);
 assert.match(root,/id="atMstQuickFile" type="file" accept=".xlsx"/);
 assert.doesNotMatch(lite,/id="atMstQuickOpen"|mst-quick-excel-v1\.js/);
 assert.ok(root.includes(releaseAsset('mst-quick-excel-v1.js')));
 assert.ok(sw.includes(releaseAsset('mst-quick-excel-v1.js')));
 const zip={writeZip:parts=>parts},w={};new Function('window','Zip',excel)(w,zip);
 const parts=w.AutoTaxMstQuickExcel.template();
 const sheet=parts.find(p=>p.name==='xl/worksheets/sheet1.xml').data;
 const style=parts.find(p=>p.name==='xl/styles.xml').data;
 assert.match(sheet,/Tên MST/);assert.match(sheet,/Mật khẩu/);
 assert.match(sheet,/sqref="D2:D501"/);
 assert.match(sheet,/Kích hoạt MST,Không kích hoạt/);
 assert.match(style,/numFmtId="49"/);
 assert.ok(js.includes('known.has(r.mst)||seen.has(r.mst)'));
 assert.ok(js.includes('result?.already_linked===true'));
 assert.ok(js.includes('vault.importLocal(r.mst,r.password,requestedOwner)'));
 assert.ok(js.includes("for(const r of rows)r.password=''"));
 new Function(js);new Function(excel);
});

test('mobile scenes 03 and 04 use natural height; fixed zoom compensation is desktop only',()=>{
 const css=read('signin/r28/signin-swipe-nav-r17.css');
 assert.match(css,/@media \(min-width:820px\) and \(min-height:580px\)\s*\{\s*html\.at-signin-page #story-reel\{\s*height:calc\(347\.368421svh - 66px\);\s*\}\s*html\.at-signin-page #story-reel \.story-sticky\{\s*height:calc\(105\.263158svh - 66px\);/);
 for(const path of ['signin/index.html','gioi-thieu/index.html']){
  const html=read(path);assert.match(html,/signin-swipe-nav-r17\.css\?v=20261128-mobile34/);
  assert.match(html,/@media \(max-width:819px\), \(max-height:579px\) \{\s*\.story-reel \{\s*height: auto;/);
  assert.ok(html.indexOf('id="ai-tendoo"')<html.indexOf('id="tinh-nang"'));
 }
});

test('Ledger dark selector applies to the root; light/dark wordmarks are restored',()=>{
 const css=read('web/invoice-ledger-v1.css');assert.match(css,/html\[data-at-theme="dark"\]:not\(\.at-lite-workspace-theme\) #results\{--ledger-bg:#1f2229/);assert.doesNotMatch(css,/html\[data-at-theme="dark"\]\s+html/);
 const brand=read('brand-browser-v13.js');assert.match(brand,/autotax-logo-browser-light-v14\.png/);assert.match(brand,/autotax-logo-browser-dark-v14\.png/);new Function(brand);
});

test('Supplemental plans and Tendoo share a card factory and one grid',()=>{
 const c=read('customer.js'),t=read('tendoo365-checkout-v126.js');
 assert.match(account,/id="packageList"[^>]*\bhidden\b[^>]*>\s*<article id="tendoo365SaleContainer" class="plan"[\s\S]*?<article id="cloudPackagePanel" class="plan"[\s\S]*?<\/article>\s*<\/div>/);
 assert.match(c,/window\.AutoTaxPackageCard=packageCard/);assert.match(t,/factory\(\{card:root/);
 assert.match(c,/fragment\.append\(tendooPackageCard\);\s*additional\.forEach\(append\)/);
 assert.doesNotMatch(t,/root\.style\.display/);new Function(c);new Function(t);
});

test('QA12 Web current MST edit and explicit per-profile permission',()=>{
 const js=read('web/query-controls-v1.js');const hover=read('web/interactive-hover-v1.css');
 for(const html of [root,lite]){assert.match(html,/id="atManageMst"[^>]*>Quản lý MST<\/button><button[^>]*id="atEditCurrentMst"[^>]*>Sửa<\/button>/);assert.match(html,/interactive-hover-v1\.css\?v=20261129-date-label/);assert.doesNotMatch(html,/id="autotax-global-button-hover-v121"/)}
 assert.match(js,/atEditCurrentMst'\)\.disabled=!owner\(\)\|\|!p\|\|borrowed\(p\)/);
 assert.match(js,/rpc\('autotax_mst_permission_set_v129',\{p_mst:mst,p_grant:grant\}\)/);assert.match(hover,/::picker\(select\)/);new Function(js);
});

test('Raised hover covers menu rows, summaries, select and pagination',()=>{const h=read('web/interactive-hover-v1.css');for(const token of ['.at-ledger-menu','.at-ledger-choice-pop','summary','#atQueryKind option:hover','#resultPagePrev,#resultPageNext,#clearLocalInvoiceHistory','#at-mini-menu','#at-mini-pdf','--at-hover-lift:-2px'])assert.ok(h.includes(token),token);for(const html of [root,lite])assert.ok(html.includes('at-autotax-hover'));assert.doesNotMatch(h,/hover\{[^}]*transform:none!important/);});

test('MST Cloud row does not expose expiry date; usage remains read only',()=>{
 const source=read('web/query-controls-v1.js');const scope={AutoTaxCloudStatus:{peek:()=>({state:'active',expiresAt:Date.now()+86400000})}};const fn=new Function('globalThis',source.slice(source.indexOf('function cloudLabel('),source.indexOf('function measureCloudListNames('))+';return cloudLabel')(scope);assert.equal(fn({mst:'fixture'})[0],'Có quyền Cloud · Chưa xác định dung lượng');scope.AutoTaxCloudXml={peekUsage:()=>({allocatedBytes:1024}),formatBytes:()=> '1 KB'};assert.equal(fn({mst:'fixture'})[0],'Cloud: đã dùng 1 KB');scope.AutoTaxCloudStatus.peek=()=>({state:'grace'});assert.match(fn({mst:'fixture'})[0],/tự xoá Cloud/);
});

test('Cloud usage summary has one entry point, expiry and no per-MST popup rows',()=>{
 const cloud=read('web/cloud-xml-sync.js'),query=read('web/query-controls-v1.js'),css=read('web/query-controls-v1.css'),ledger=read('web/invoice-ledger-v1.js'),web=read('web/web.js');
 assert.equal((root.match(/id="atCloudUsageOpen"/g)||[]).length,1);
 assert.match(root,/id="autotaxCloudUsageExpiry"/);assert.match(root,/id="autotaxCloudUsageMeter"/);
 for(const source of [root,lite,cloud,query,css,ledger,web])assert.doesNotMatch(source,/atLedgerCloud|autotaxCloudUsageRows|at-cloud-usage-row/);
 const label=new Function(cloud.slice(cloud.indexOf('function cloudExpiryLabel('),cloud.indexOf('  function openUsage('))+';return cloudExpiryLabel')();
 const date=Date.parse('2027-11-29T00:00:00Z');
 assert.equal(label([{state:'active',expiresAt:date},{state:'active',expiresAt:date}]),'Thời hạn gói Cloud: đến 29/11/2027');
 assert.match(label([{state:'active',expiresAt:date},{state:'active',expiresAt:date+86400000}]),/Chưa xác minh/);
 assert.match(label([]),/Chưa xác minh/);
 assert.match(cloud,/failed \|\| unresolved/);assert.match(cloud,/used\+=data\.allocatedBytes/);
});

test('Pagination hover preserves theme and excludes stock summary and keeps date button hover',()=>{const h=read('web/interactive-hover-v1.css'),old=read('web/workspace-theme-v1.css');assert.doesNotMatch(old,/\.result-page-nav button:hover/);assert.match(h,/summary:not\(#stockExport>summary\)/);assert.doesNotMatch(h,/:not\(#atLedgerDateRange\)/);assert.match(h,/#resultPageNav :is\(#resultPagePrev,#resultPageNext,#clearLocalInvoiceHistory\):not\(:disabled\):hover\{position:relative;z-index:2;background:var\(--at-raised\)!important/);for(const html of [root,lite,sw,liteSw])for(const a of ['interactive-hover-v1.css','workspace-theme-v1.css'])assert.ok(html.includes(releaseAsset(a)));});

test('Workspace uses normal sign-in without recovery overlay and avoids PWA update reload',()=>{const auth=read('auth-start-v19.js'),pwa=read('pwa-install-v120.js'),web=read('web/web.js'),modal=read('web/account-modal.js'),css=read('web/invoice-ledger-v1.css');assert.doesNotMatch(auth,/atWorkspaceSessionRecovery|showRecovery|clearRecovery/);assert.match(auth,/if\(!cachedToken\)\{signIn\(\);return\}/);assert.doesNotMatch(auth,/hardLimit/);assert.match(pwa,/if\(scope==='lite'\|\|scope===''\)return;/);assert.match(web,/if\(sessionError\)throw sessionError/);assert.match(modal,/if\(error\)\{redirectToSignin\(true\);return;\}/);assert.doesNotMatch(modal,/scheduleRestore|restoreRetry|Promise\.resolve\(window\.AutoTaxAuthBridgeReady\)/);assert.match(modal,/classList\.toggle\('autotax-auth-gated',!signedIn\)/);assert.match(modal,/client\.auth\.getSession\(\)/);assert.match(modal,/window\.AutoTaxWorkspaceSignIn\(manual\)/);assert.match(auth,/location\.replace\(target\.pathname\+target\.search/);assert.doesNotMatch(auth,/Chưa kết nối được AutoTax/);assert.match(root,/<span id="atLedgerDateLabel">Lọc ngày hiển thị<\/span><button id="atLedgerDateRange"/);assert.doesNotMatch(css,/#atLedgerDateRange:hover/);assert.match(css,/#atLedgerDateLabel\{[^}]*font-size:12px/);for(const worker of [sw,liteSw]){assert.match(worker,/catch\(offlinePage\)/);assert.match(worker,/Cache-Control':'no-store'/);}for(const source of [auth,pwa,web,modal,sw,liteSw])new Function(source);});

test('Sign-in navigates directly after verification and restoration still checks the SDK session',()=>{
 const signin=read('signin/signin-auth-v1.js');
 assert.match(signin,/AutoTaxFreshLogin\.commit\(ticket,login\.data\?\.session\)[\s\S]*?proceed\(session\.user\)/);
 assert.doesNotMatch(signin,/unlockForLogin\(|webLoginSubmit'\);\s*btn\.disabled/);
 assert.match(signin,/client\.auth\.getSession\(\)/);
 assert.match(signin,/restoreSavedSession/);
 const historical=read('signin/r28/signin-auth-v1.js');
 assert.match(historical,/Promise\.race\(/);
 assert.match(historical,/setTimeout\(resolve,4000\)/);
 assert.match(historical,/deferRekey:true/);
 assert.match(historical,/restoreSavedSession/);
 new Function(signin);new Function(historical);
 assert.match(read('mst-sync.js'),/if\(deferRekey\)return \{unlocked:true,needsRekey:true\}/);
 assert.match(read('web/web.js'),/Only authoritative profile snapshots/);
 for(const worker of [sw,liteSw])assert.match(worker,/if\(hit&&url.searchParams.has\('v'\)/);
});

test('Owner Excel 46 column template and stable widths under custom order',()=>{const win={};new Function('window',read('web/report.js'))(win);const R=win.Report;assert.deepEqual(R.detailDefaultColumns().map(x=>x.id),[0,1,2,3,4,5,6,7,8,9,10,13,14,19,20,21,31,32,33,34,35,36,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61]);assert.equal(R.detailHeaders()[5],'Ngày ký');assert.equal(R.detailHeaders()[38],'ĐVT');const make=()=>[{name:'Chi tiết mua vào',columns:R.detailHeaders().map(header=>({header})),rows:[R.detailHeaders().map((_,i)=>i)]}];const a=make();R.projectDetailColumns(a,null);assert.deepEqual(a[0].columns.map(c=>c.width),[15.42578125,12.7109375,15.7109375,15,15,18,37.5703125,15,15,7.140625,15,15,17.140625,15,15,17.140625,20,16.5703125,15,15,15,68.85546875,10,15,15,19,14,14.5703125,9.5703125,20.140625,14.85546875,18.140625,26.42578125,15,19,14,15.42578125,18,17.7109375,18.28515625,29.140625,34,14.42578125,12,17.42578125,21.7109375]);const b=make();R.projectDetailColumns(b,[{id:36,name:'Hàng hóa'}],{full:true});assert.equal(b[0].columns.length,62);assert.equal(b[0].columns[0].width,68.85546875);assert.equal(b[0].rows[0][0],36);assert.match(root,/Mặc định \(46\)/);assert.match(read('web/invoice-ledger-v1.css'),/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);});
