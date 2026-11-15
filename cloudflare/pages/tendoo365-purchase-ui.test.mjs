import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const subscribe=read('../../docs/tendoo-subscription-v126.js');
const admin=read('../../docs/tendoo-admin-v126.js');
const tendoo=read('../../docs/tendoo/tendoo.js');
const webResults=read('../../docs/web/web-results.js');

test('Tendoo Web entitlement is bound to the current MST and cannot be forged',async()=>{
 let verdict={allowed:true,feature:'tendoo_import_stock',package_code:'TENDOO365',
  mode:'mst',mst:'0100000000',validity_days:365,expires_at:'2099-01-01T00:00:00Z'};
 const requests=[];
 const browser={AutoTaxSharedClient:{rpc:async(name,body)=>{
  requests.push({name,body});return{data:verdict,error:null}
 }}};
 vm.runInNewContext(subscribe,{window:browser,document:{}});
 const gate=browser.AutoTaxTendooSubscription;
 assert.equal(await gate.check('0100000000',{promptIfMissing:false}),true);
 assert.equal(requests[0].name,'autotax_tendoo_entitlement_v125');
 assert.equal(requests[0].body.p_mst,'0100000000');
 assert.equal(await gate.check('000',{promptIfMissing:false}),false);
 verdict={...verdict,mst:'0200000000'};
 assert.equal(await gate.check('0100000000',{promptIfMissing:false}),false);
 verdict={...verdict,mst:'0100000000',mode:'invoice'};
 assert.equal(await gate.check('0100000000',{promptIfMissing:false}),false);
 verdict={...verdict,mode:'mst',expires_at:'2020-01-01T00:00:00Z'};
 assert.equal(await gate.check('0100000000',{promptIfMissing:false}),false);
});

test('buy popup asks to confirm the exact selected MST and waits for trusted QR',()=>{
 assert.match(subscribe,/window\.confirm\('Anh\/chị muốn mua gói đồng bộ Tendoo cho MST '/);
 assert.match(subscribe,/functions\.invoke\('autotax-tendoo-checkout-v126',\{body:\{mst\}\}\)/);
 assert.match(subscribe,/data\?\.mst!==mst/);
 assert.match(subscribe,/bank_code/);
 assert.match(subscribe,/transfer_content/);
 assert.match(subscribe,/Date\.parse\(p\.expires_at\)/);
 assert.match(subscribe,/\.select\('status'\)\.eq\('id',orderId\)\.eq\('mst',mst\)/);
 assert.doesNotMatch(subscribe,/localStorage\.setItem\(['"]paid/);
});

test('stock export and Tendoo clone require server entitlement',()=>{
 assert.match(webResults,/if\(stockPlatform==='tendoo'\)/);
 assert.match(webResults,/await gate\.check\(mst\)/);
 assert.match(webResults,/await gate\.check\(gate\.selectedMst\(\)\)/);
 assert.match(tendoo,/stockDownloadBtn/);
 assert.match(read('../../docs/index.html'),/\/tendoo-subscription-v126\.js/);
 assert.match(read('../../docs/tendoo/index.html'),/\/tendoo-subscription-v126\.js/);
});

test('Admin pricing and per-MST open/close are client RPCs, not client-side grants',()=>{
 assert.match(admin,/autotax_admin_set_tendoo_price_v126/);
 assert.match(admin,/autotax_admin_tendoo_mst_state_v126/);
 assert.match(admin,/autotax_admin_set_tendoo_mst_v126/);
 assert.match(admin,/> Đóng</);
 assert.match(admin,/> Mở</);
 assert.match(admin,/type="date"/);
 assert.match(read('../../docs/admin-mst.js'),/tendoo\.textContent="Tendoo"/);
 assert.match(read('../../docs/admin/index.html'),/\/tendoo-admin-v126\.js/);
});
