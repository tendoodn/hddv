import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>fs.readFileSync(p,'utf8');
test('Web notifies Add-on only after AES-GCM password write',()=>{
 const src=read('docs/web/vault.js');
 const start=src.indexOf('async function saveAfterLogin(');
 const end=src.indexOf('async function exportCredential(',start);
 const body=src.slice(start,end);
 const commit=body.indexOf("await writeStore('credentials',entryKey(mst),await encryptPassword(password))");
 const event=body.indexOf("autotax-web-mst-credential-saved");
 assert.ok(commit>=0&&event>commit);
 assert.match(body,/if\(profiles\.some\(p=>p\.mst===mst&&p\.source==='team'\)\)/);
 assert.match(body,/detail:\{userId:owner,mst\}/);
 assert.doesNotMatch(body,/detail:\{[^}]*password/);
});
test('Web credential export prioritizes newly saved device record over stale cloud',()=>{
 const src=read('docs/web/vault.js');
 const end=src.indexOf('async function forget('),body=src.slice(src.indexOf('async function exportCredential('),end);
 assert.ok(body.indexOf("readStore('credentials',entryKey(number))") <
   body.indexOf('AutoTaxSharedMstVault?.get?.(number)'));
 assert.match(src,/const timer=setTimeout\(\(\)=>\{extPending\.delete\(requestId\);resolve\(null\)\},3500\)/);
});
test('Web auth bridge sends metadata-only post-commit signal without password',()=>{
 const src=read('docs/auth-extension-bridge.js');
 assert.match(src,/autotax-web-mst-credential-saved/);
 assert.match(src,/post\('mst-password-updated',\{userId,mst\}\)/);
 assert.doesNotMatch(src,/post\('mst-password-updated',[^\n]*password/);
});
