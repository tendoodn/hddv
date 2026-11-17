import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
const docs=path.resolve('docs');
const read=name=>fs.readFileSync(path.join(docs,name),'utf8');

test('Web/User/Lite only load DATA365 checkout and stock parser on demand',()=>{
 const web=read('index.html'),user=read('user/index.html'),lite=read('lite/index.html');
 const results=read('web/web-results.js'),customer=read('customer.js');
 for(const page of [web,user,lite])assert.doesNotMatch(page,/<script[^>]+src="[^"]*data365-payment\.js/i);
 assert.doesNotMatch(web,/<script[^>]+src="[^"]*web\/tendoo-import\.js/i);
 assert.match(results,/ensureOptionalModule\('stock'\)/);
 assert.match(results,/ensureOptionalModule\('data365'\)/);
 assert.match(customer,/await ensureData365Checkout\(\)/);
 assert.match(customer,/if\(data365CheckoutBusy\)return/);
 // Neither hidden tools nor a paid DATA365 action should instantiate at boot.
 assert.doesNotMatch(results,/const normalSku=product=>window\.TendooImport/);
});
test('Web results optional module loader deduplicates concurrent requests',async()=>{
 const source=read('web/web-results.js');
 const a=source.indexOf('const optionalModules=new Map();'),b=source.indexOf('const keyOf=',a);
 assert.ok(a>0&&b>a,'loader source segment');
 const tags=[],window={};
 class Tag{
  handlers={};
  addEventListener(type,fn){this.handlers[type]=fn}
  remove(){this.removed=true}
  emit(type){this.handlers[type]?.()}
 }
 const context={window,document:{createElement:()=>new Tag(),head:{append:tag=>tags.push(tag)}},
  setTimeout,clearTimeout,Map,Error,Promise};
 vm.createContext(context);
 vm.runInContext(source.slice(a,b)+'\nthis.load=ensureOptionalModule;',context);
 const first=context.load('stock'),second=context.load('stock');
 assert.equal(tags.length,1,'only one script is injected');
 assert.equal(tags[0].src,'/web/tendoo-import.js?v=1.2.30.4');
 window.TendooImport={catalog(){}};
 tags[0].emit('load');
 await Promise.all([first,second]);
 await context.load('stock');
 assert.equal(tags.length,1,'loaded module is not requested again');
 const third=context.load('data365');
 assert.equal(tags.length,2,'different feature loads independently');
 window.AutoTaxData365Payment={open(){}};
 tags[1].emit('load');
 await third;
 assert.equal(tags[1].src,'/data365-payment.js?v=1.2.30.4');
});
test('User portal checkout loader guards duplicate clicks and reuses download',async()=>{
 const source=read('customer.js'),a=source.indexOf('let data365CheckoutLoad=null'),b=source.indexOf('async function buy(',a);
 assert.ok(a>0&&b>a);
 const tags=[],window={};
 class Tag{handlers={};addEventListener(k,v){this.handlers[k]=v}remove(){this.removed=true}emit(k){this.handlers[k]?.()}}
 const context={window,document:{createElement:()=>new Tag(),head:{append:t=>tags.push(t)}},
 setTimeout,clearTimeout,Promise,Error};
 vm.createContext(context);
 vm.runInContext(source.slice(a,b)+'\nthis.load=ensureData365Checkout;',context);
 const one=context.load(),two=context.load();
 assert.equal(tags.length,1);
 window.AutoTaxData365Payment={open(){}};
 tags[0].emit('load');
 await Promise.all([one,two]);await context.load();
 assert.equal(tags.length,1);
});
test('Web entitlement success renders MST picker once, fallback remains fail-safe',()=>{
 const source=read('web/web.js');
 const segment=source.slice(source.indexOf('async function refreshAccountCore('),source.indexOf('async function signIntoTax('));
 assert.match(segment,/if\(ent\.error\)\{\s*await window\.GdtVault\?\.setUser/);
 assert.match(segment,/await window\.GdtVault\?\.setUser\(account\.id,allProfiles,selectedMode\)/);
 assert.match(segment,/if\(epoch!==accountRefreshEpoch\|\|account\?\.id!==requestedUserId\)return/);
});
