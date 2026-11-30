const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..','docs');
const source=fs.readFileSync(path.join(root,'customer.js'),'utf8');
const html=fs.readFileSync(path.join(root,'web/account-embedded.html'),'utf8');
function fixture(){
 let calls=[],pending=[],now=100;
 const client={from(name){assert.equal(name,'autotax_combo_catalog_v118');return{select(fields){assert.match(fields,/package_code/);return{in(field,codes){assert.equal(field,'package_code');calls.push(codes);return new Promise(resolve=>pending.push(resolve))}}}}}};
 const a=source.indexOf('let comboMetadataKey='),b=source.indexOf('const mstPackageMeta=',a);
 const c=source.indexOf('function clearPackageCatalogUiCache()'),d=source.indexOf('async function packageCatalogForUi()',c);
 const f=new Function('client','Date','console','PACKAGE_CATALOG_UI_TTL_MS',source.slice(a,b)+'\nlet packageCatalogUiRows,packageCatalogUiPending,packageCatalogUiExpiresAt;\n'+source.slice(c,d)+'\nreturn {comboMetadataForUi,comboDescription,clearPackageCatalogUiCache}');
 const api=f(client,{now:()=>now},{warn(){}},30000);
 return {...api,calls,pending,advance:n=>{now+=n}};
}
const p=(code,is_combo)=>({code,family:'mst',is_combo,quantity:2,validity_days:365});
const tick=()=>Promise.resolve();
test('known standard and invoice plans do not query Combo metadata',async()=>{
 const f=fixture();
 assert.equal((await f.comboMetadataForUi([p('MST1',false),{family:'invoice',code:'T100'}])).size,0);
 assert.equal(f.calls.length,0);
});
test('Combo metadata coalesces and is keyed by plan code, not card index',async()=>{
 const f=fixture(),rows=[p('Z',true),p('A',undefined),p('B',false)];
 const a=f.comboMetadataForUi(rows),b=f.comboMetadataForUi([...rows].reverse());await tick();
 assert.deepEqual(f.calls,[['A','Z']]);assert.equal(a,b);
 f.pending.shift()({data:[{package_code:'Z',invoice_quantity:123,invoice_validity_days:30},{package_code:'OTHER',invoice_quantity:999}]});
 const map=await a;assert.equal(map.size,1);assert.equal(map.get('Z').invoice_quantity,123);
 assert.match(f.comboDescription(rows[0],map.get('Z')),/123 lượt hóa đơn/);
 await f.comboMetadataForUi(rows);assert.equal(f.calls.length,1);
 f.advance(30001);const fresh=f.comboMetadataForUi(rows);await tick();assert.equal(f.calls.length,2);f.pending.shift()({data:[]});await fresh;
});
test('failed supplemental lookup retries; invalidated flight cannot cache old response',async()=>{
 const f=fixture(),rows=[p('A',true)];
 const first=f.comboMetadataForUi(rows);await tick();f.pending.shift()({error:new Error('temporary')});assert.equal((await first).size,0);
 const old=f.comboMetadataForUi(rows);await tick();f.clearPackageCatalogUiCache();
 const fresh=f.comboMetadataForUi(rows);await tick();f.pending.shift()({data:[{package_code:'A',invoice_quantity:1}]});await old;
 f.pending.shift()({data:[{package_code:'A',invoice_quantity:2}]});await fresh;
 assert.equal((await f.comboMetadataForUi(rows)).get('A').invoice_quantity,2);assert.equal(f.calls.length,3);
});
test('embedded account has no retired group decorator, duplicate navigation or unused password panel',()=>{
 assert.doesNotMatch(html,/combo-portal-v118\.js|extension-link-v118\.js|site-footer-v124\.js|release-notice-v128\.js|id="(?:adminLink|returnSearchLink|extensionDownloadBtn|passwordPanel|passwordRecovery)"/);
 assert.doesNotMatch(source,/refreshAdminVisibility|refreshExtensionDownloadLink|team_invoice_remaining|team_mst_count|passwordOpenBtn|changePasswordBtn/);
 assert.equal((source.match(/rpc\("addon_list_packages"\)/g)||[]).length,1);
 assert.equal((html.match(/<style\b/g)||[]).length,3);
 assert.match(html,/id="forcedPasswordDialog"/);assert.match(html,/id="accountProfileDialog"/);
 assert.match(html,/id="packageList"/);assert.match(html,/id="customerInbox"/);
 assert.match(source,/const combos=await comboMetadataForUi\(rows\);\s*if\(!current\(\)\)return;/);
});
