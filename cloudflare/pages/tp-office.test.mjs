import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const read=p=>readFileSync(resolve(root,p),'utf8');
const engineSource=read('docs/tp/engine.js');
const calc=await import('data:text/javascript;base64,'+Buffer.from(engineSource).toString('base64'));

test('TP is a self-contained HTML + JavaScript + Rust app',()=>{
 const html=read('docs/tp/index.html');
 assert.match(html,/\/tp\/app\.js/);
 assert.match(html,/\/tp\/style\.css/);
 assert.match(html,/\/tp\/config\.js/);
 assert.doesNotMatch(html,/autotax-[\w-]+\.js|\/web\/|\/lite\/|\/assets\/content-protection/);
 assert.match(read('docs/tp/config.js'),/qzqpsnbdyyginlplhacd/);
 assert.ok(existsSync(resolve(root,'tp-rust/src/lib.rs')));
 assert.ok(existsSync(resolve(root,'tp-rust/Cargo.toml')));
});
test('JS and Rust contract handles term, leap day, debt',()=>{
 assert.equal(calc.debt(500000,300000),200000);
 assert.equal(calc.debt(100,150),0);
 assert.equal(calc.expiry('2024-02-29',1),'2025-02-28');
 assert.equal(calc.expiry('2024-02-29',2),'2026-02-28');
 assert.equal(calc.expiry('2024-02-29',3),'2027-02-28');
 assert.equal(calc.expiry('2024-01-31',1),'2025-01-31');
 assert.equal(calc.daysBetween('2024-02-28','2024-03-01'),2);
 assert.equal(calc.daysBetween('2026-11-23','2026-11-23'),0);
});
test('Backend schema enforces the same business rules',()=>{
 const sql=read('supabase/tp/001_tp_office.sql');
 for(const token of ['tp_record_write_guard','tp_accept_invite','Asia/Ho_Chi_Minh','enable row level security','tp_private.is_leader()','tp_records_read','tp_package_check','tp_connected_check']){
   assert.ok(sql.includes(token),'Missing server guard: '+token);
 }
});
test('TP pages are excluded from AutoTax-only browser protections',()=>{
 const pack=read('cloudflare/pages/build.mjs');
 assert.match(pack,/file\.startsWith\('tp\/'\)/);
 assert.match(pack,/page\.startsWith\('tp\/'\)/);
 assert.match(pack,/tp\/index\.html/);
});

test('MST form, grouping, and private document inputs ship together',()=>{
 const html=read('docs/tp/index.html');
 const app=read('docs/tp/app.js');
 const docModule=read('docs/tp/documents.js');
 const sql=read('supabase/tp/002_tp_mst_private_documents.sql');
 for(const token of ['name="mst"','data-view="tax"','cccd_front_file','cccd_back_file','gpkd_file','documentsDialog']){
  assert.ok(html.includes(token),'Missing TP UI: '+token);
 }
 for(const token of ['function taxGroupsMarkup','function taxMode','filterTax','documents.prepare()','documents.upload(','documents.removeAll(']){
  assert.ok(app.includes(token),'Missing client flow: '+token);
 }
 for(const token of ['tp-private-files','create policy tp_storage_read','create policy tp_storage_insert','create policy tp_storage_update','create policy tp_storage_delete','tp_private.can_access_document','public,anon']){
  assert.ok(sql.includes(token),'Missing server-side security: '+token);
 }
 assert.match(docModule,/storage\(\)\.download\(/);
 assert.doesNotMatch(docModule,/getPublicUrl|createSignedUrl|service_role/);
 assert.match(docModule,/MAX_SIZE=10\*1024\*1024/);
 // Per-side replace from the documents dialog: same private path, upsert, MIME re-checked.
 assert.match(docModule,/data-doc-action="replace"/);
 assert.match(docModule,/async function replaceChosen\(\)\{[\s\S]*detectMime\(file,kind\)[\s\S]*writeFile\(r,kind,file,contentType\)/);
});
test('private documents are isolated from AutoTax production code and scripts',()=>{
 const html=read('docs/tp/index.html');
 const config=read('docs/tp/config.js');
 assert.match(config,/qzqpsnbdyyginlplhacd/);
 assert.doesNotMatch(html,/autotax-web|\/web\/|\/lite\//);
 assert.doesNotMatch(config,/lggtdlxztweyyzdcjkbg|vzunqerkttcctnxzmfot/);
});
