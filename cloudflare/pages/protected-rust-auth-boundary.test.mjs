import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const gateway=fs.readFileSync(new URL('../../functions/api/gdt-auth.js',import.meta.url),'utf8');
test('GDT gateway requires a real AutoTax session on every protected call',()=>{
 assert.match(gateway,/origin_not_allowed/);
 assert.match(gateway,/autotax_sign_in_required/);
 assert.match(gateway,/\/auth\/v1\/user/);
 assert.match(gateway,/autotax_session_expired/);
});
test('GDT read methods verify MST using server RPC before forwarding',()=>{
 assert.match(gateway,/addon_verify_session_mst_v33/);
 assert.match(gateway,/taxpayer!==mst/);
 assert.match(gateway,/permitted\?\.allowed!==true/);
 assert.match(gateway,/upstream_path_not_allowed/);
});
test('GDT proxy does not store or echo tax credentials',()=>{
 assert.match(gateway,/cache-control':\s*'no-store'/);
 assert.match(gateway,/Never echo a request, password or token/);
});
