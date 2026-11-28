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
 assert.match(html,/\/tp\/boot\.js/);
 assert.match(read('docs/tp/boot.js'),/\/tp\/app\.js/);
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

test('R2 quota accounts for replacement, deletion and simultaneous uploads', async (t)=>{
 const source=read('functions/tp/_files/[[path]].js');
 const {onRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const id='10000000-0000-0000-0000-000000000001';
 const user='10000000-0000-0000-0000-000000000002';
 const group='10000000-0000-0000-0000-000000000003';
 const old=group+'/'+id+'/cccd_front';
 const lock='_tp/quota-write-lock';
 const objects=new Map([['existing',9_499_999_980],[old,10]]);
 t.mock.method(globalThis,'fetch',async url=>{
   if(url.includes('/auth/'))return Response.json({id:user});
   if(url.includes('tp_members'))return Response.json([{role:'leader'}]);
   return Response.json([{group_id:group,status:'connected',created_by:user}]);
 });
 const bucket={
   async put(key,body,options){
     if(options.onlyIf?.get('If-None-Match')==='*'&&objects.has(key))return null;
     objects.set(key,body.length);
     return {key};
   },
   async list({cursor}){
     const entries=[...objects].map(([key,size])=>({key,size}));
     return cursor?{objects:entries.slice(1),truncated:false}
       :{objects:entries.slice(0,1),truncated:true,cursor:'next'};
   },
   async delete(key){objects.delete(key)}
 };
 const png=size=>{
   const bytes=new Uint8Array(size);
   bytes.set([137,80,78,71,13,10,26,10]);
   return bytes;
 };
 const call=(method,kind,size)=>onRequest({
   request:new Request('https://preview.example/tp/_files/'+id+'/'+kind,{
     method,headers:{Authorization:'Bearer test'},body:size?png(size):undefined
   }),
   params:{path:[id,kind]},
   env:{TP_DOCUMENTS:bucket,TP_SUPABASE_PUBLISHABLE_KEY:'fixture'}
 });
 assert.equal((await call('PUT','cccd_front',20)).status,204);
 assert.equal(objects.get(old),20);
 const full=await call('PUT','cccd_back',8);
 assert.equal(full.status,507);
 assert.deepEqual(await full.json(),{code:'storage_quota_exceeded'});
 assert.equal((await call('DELETE','cccd_front')).status,204);
 const responses=await Promise.all([call('PUT','cccd_front',12),call('PUT','cccd_back',12)]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[204,409]);
 const blockedKind=responses[0].status===409?'cccd_front':'cccd_back';
 assert.equal((await call('PUT',blockedKind,12)).status,507);
 assert.equal(objects.has(lock),false);
});

test('MySign R2 routes enforce inherited school access and attachment types', async (t)=>{
 const source=read('functions/tp/_files/[[path]].js');
 const {onRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const id='10000000-0000-0000-0000-000000000001';
 const user='10000000-0000-0000-0000-000000000002';
 const group='10000000-0000-0000-0000-000000000003';
 let schoolVisible=true;
 const objects=new Map();
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.includes('/auth/'))return Response.json({id:user});
  if(url.includes('tp_members'))return Response.json([{role:'collaborator'}]);
  if(!schoolVisible)return Response.json([]);
  const school={group_id:group,created_by:user};
  if(url.includes('tp_mysign_teachers')){
   assert.match(url,/!inner/);
   return Response.json([{school}]);
  }
  assert.match(url,/tp_mysign_schools/);
  return Response.json([school]);
 });
 const bucket={
  async put(key,body,options){objects.set(key,{body,httpMetadata:options.httpMetadata});return {key}},
  async list(){return {objects:[...objects].map(([key,file])=>({key,size:file.body.length})),truncated:false}},
  async get(key){return objects.get(key)},
  async delete(key){objects.delete(key)}
 };
 const call=(method,entity,slot,body)=>onRequest({
  request:new Request('https://preview.example/',{method,headers:{Authorization:'Bearer fixture'},body}),
  params:{path:[entity,id,slot]},env:{TP_DOCUMENTS:bucket,TP_SUPABASE_PUBLISHABLE_KEY:'fixture'}
 });
 const pdf=new TextEncoder().encode('%PDF-1.6');
 const png=new Uint8Array([137,80,78,71,13,10,26,10,0]);
 assert.equal((await call('PUT','school','phu_luc',pdf)).status,204);
 assert.equal((await call('PUT','school','phu_luc',png)).status,415);
 const large=new Uint8Array(2000001);large.set(pdf);assert.equal((await call('PUT','school','phu_luc',large)).status,413);
 assert.equal((await call('PUT','teacher','cccd_front',pdf)).status,415);
 assert.equal((await call('PUT','teacher','cccd_front',png)).status,204);
 assert.equal((await call('PUT','teacher','qd_ht',png)).status,404);
 assert(objects.has(group+'/mysign/school/'+id+'/phu_luc'));
 assert(objects.has(group+'/mysign/teacher/'+id+'/cccd_front'));
 schoolVisible=false;
 assert.equal((await call('GET','teacher','cccd_front')).status,404);
 assert.equal((await call('DELETE','school','phu_luc')).status,404);
 schoolVisible=true;
 assert.equal((await call('DELETE','school','phu_luc')).status,204);
 assert.equal((await call('GET','school','phu_luc')).status,404);
 assert.equal((await call('GET','teacher','cccd_front')).status,200);
});

test('temporary password API checks the gate and role and forces new credentials without mail',async t=>{
 const source=read('functions/tp/_password.js');
 const {onRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const leader='10000000-0000-0000-0000-000000000001';
 const ctv='10000000-0000-0000-0000-000000000002';
 const group='10000000-0000-0000-0000-000000000003';
 const calls=[];
 let installed=true;
 let pending=false;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.endsWith('/auth/v1/user')){
   const id=options.headers.Authorization==='Bearer leader'?leader:ctv;
   return Response.json({id,email:'fixture@example.test',app_metadata:{tp_password_reset_required:id===ctv&&pending}});
  }
  if(url.includes('tp_password_gate_installed'))return installed?Response.json(true):new Response(null,{status:404});
  if(url.includes('role=eq.leader'))return Response.json(url.includes(leader)?[{group_id:group}]:[]);
  if(url.includes('role=eq.collaborator')){
   assert.match(url,new RegExp(group));
   return Response.json(url.includes(ctv)?[{user_id:ctv}]:[]);
  }
  if(url.includes('/auth/v1/token')){
   assert.equal(JSON.parse(options.body).password,'temporary-fixture');
   return Response.json({user:{id:ctv,app_metadata:{tp_password_reset_required:pending}}});
  }
  assert(url.endsWith('/auth/v1/admin/users/'+ctv));
  assert.equal(options.headers.apikey,'sb_secret_fixture');
  const submitted=JSON.parse(options.body);
  calls.push(submitted);
  pending=submitted.app_metadata.tp_password_reset_required===true;
  return Response.json({});
 });
 const call=(token,body,origin='https://test.example')=>onRequest({
  request:new Request('https://test.example/tp/_password',{
   method:'POST',headers:{Authorization:'Bearer '+token,Origin:origin,'Content-Type':'application/json'},
   body:JSON.stringify(body)
  }),
  env:{TP_SUPABASE_PUBLISHABLE_KEY:'fixture',TP_SUPABASE_AUTH_ADMIN_KEY:'sb_secret_fixture'}
 });
 const issue={action:'issue',memberId:ctv,password:'temporary-fixture'};
 installed=false;
 assert.equal((await call('leader',issue)).status,503);
 installed=true;
 assert.equal((await call('leader',issue,'https://other.example')).status,403);
 assert.equal((await call('ctv',{...issue,memberId:leader})).status,403);
 assert.equal((await call('leader',{...issue,memberId:group})).status,404);
 assert.equal((await call('leader',issue)).status,200);
 assert.deepEqual(calls[0],{password:'temporary-fixture',app_metadata:{tp_password_reset_required:true}});
 assert.equal((await call('ctv',{action:'rotate',temporary:'temporary-fixture',password:'temporary-fixture'})).status,400);
 assert.equal((await call('ctv',{action:'rotate',temporary:'temporary-fixture',password:'replacement-fixture'})).status,200);
 assert.equal(calls[1].app_metadata.tp_password_reset_required,null);
 assert(!Number.isNaN(Date.parse(calls[1].app_metadata.tp_password_changed_after)));
 assert.equal(calls.length,2);
});

test('comparison PDF reads documents only through the per-record leader/CTV check', async (t)=>{
 const source=read('functions/tp/_files/[[path]].js');
 const {onRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const id='10000000-0000-0000-0000-000000000011';
 const owner='10000000-0000-0000-0000-000000000012',other='10000000-0000-0000-0000-000000000013';
 const group='10000000-0000-0000-0000-000000000014';
 let user=owner,role='collaborator';
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.includes('/auth/'))return Response.json({id:user});
  if(url.includes('tp_members'))return Response.json(role?[{role}]:[]);
  return Response.json([{group_id:group,status:'connected',created_by:owner}]);
 });
 const png=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3]);
 const objects=new Map([[group+'/'+id+'/cccd_front',{body:png,httpMetadata:{contentType:'image/png'}}]]);
 const bucket={async get(key){return objects.get(key)||null},async list(){return {objects:[],truncated:false}}};
 const get=kind=>onRequest({request:new Request('https://preview.example/',{method:'GET',headers:{Authorization:'Bearer fixture'}}),
  params:{path:[id,kind]},env:{TP_DOCUMENTS:bucket,TP_SUPABASE_PUBLISHABLE_KEY:'fixture'}});
 assert.equal((await get('cccd_front')).status,200,'CTV reads own record');
 user=other;
 assert.equal((await get('cccd_front')).status,403,'CTV cannot read another member record');
 role='leader';
 assert.equal((await get('cccd_front')).status,200,'leader reads any record of the group');
 role=null;
 assert.equal((await get('cccd_front')).status,403,'non-member is refused');
 role='leader';
 assert.equal((await get('cccd_back')).status,404,'missing image is reported as missing');
 const documents=read('docs/tp/documents.js');
 assert.match(documents,/async function exportComparison[\s\S]*?r2\(r,'GET',key\)[\s\S]*?storage\(\)\.download\(path\(r,key\)\)/);
});

test('TP scanner libraries are self-hosted, pinned and integrity-checked', async ()=>{
 const {createHash}=await import('node:crypto');
 const manifest=JSON.parse(read('docs/tp/vendor/SHA256SUMS.json')).files;
 assert.deepEqual(Object.keys(manifest).sort(),['opencv-4.12.0-csp1.js','opencv-LICENSE.txt','pdf-lib-1.17.1/LICENSE.txt','pdf-lib-1.17.1/pdf-lib.min.js','pdfjs-4.6.82/LICENSE.txt','pdfjs-4.6.82/pdf.mjs','pdfjs-4.6.82/pdf.worker.mjs']);
 for(const [file,info] of Object.entries(manifest)){
  const bytes=readFileSync(resolve(root,'docs/tp/vendor',file));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),info.sha256,file);
 }
 const opencv=read('docs/tp/vendor/opencv-4.12.0-csp1.js');
 assert.doesNotMatch(opencv,/new Function|new_\(Function/);
 assert.match(opencv,/OpenCV.js 4\.12\.0/);
 for(const file of ['docs/tp/comparison.js','docs/tp/opencv-scanner.js','docs/tp/scan-worker.js','docs/tp/signature.js','docs/tp/settings.js','docs/pdf/opencv-addon.js','docs/pdf/prelude.js']){
  const code=read(file);
  assert.doesNotMatch(code,/https?:\/\/(?!local)/,'no remote URL in '+file);
  assert.doesNotMatch(code,/console\.(log|info|debug|warn)\(/,'no logging in '+file);
 }
 assert.match(read('docs/tp/scan-worker.js'),/importScripts\('\/tp\/vendor\/opencv-4\.12\.0-csp1\.js'\)/);
 assert.match(read('docs/tp/comparison.js'),/'\/tp\/vendor\/pdfjs-4\.6\.82\/'/);
 const comparison=read('docs/tp/comparison.js');
 assert.doesNotMatch(comparison,/ctx\.filter/,'grey copy without canvas filters');
 assert.match(comparison,/PDF_BUDGET=1000\*1000/,'each comparison PDF is bounded by 1 MB');
 assert.match(comparison,/qrSurvives[\s\S]*r\.hash===hash/,'QR must survive compression');
 assert.match(comparison,/signer\.has&&signer\.on/,'signature only when ticked');
});

test('comparison signature: only its owner, a TP member, can read or replace it', async (t)=>{
 const source=read('functions/tp/_files/[[path]].js');
 const {onRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const me='20000000-0000-0000-0000-000000000001',other='20000000-0000-0000-0000-000000000002';
 let user=me,member=true;
 t.mock.method(globalThis,'fetch',async url=>{
  if(url.includes('/auth/'))return Response.json({id:user});
  if(url.includes('tp_members'))return Response.json(member?[{role:'collaborator'}]:[]);
  throw Error('unexpected lookup '+url);
 });
 const objects=new Map();
 const bucket={async get(k){return objects.get(k)||null},async head(k){return objects.get(k)||null},
  async put(k,v){if(k==='_tp/quota-write-lock'){if(objects.has(k))return null;objects.set(k,{});return {}}objects.set(k,{body:v,httpMetadata:{contentType:'image/png'}});return {}},
  async delete(k){for(const x of [].concat(k))objects.delete(x)},async list(){return {objects:[],truncated:false}}};
 const call=(method,id,body)=>onRequest({request:new Request('https://preview.example/',{method,headers:{Authorization:'Bearer fixture'},body}),
  params:{path:['profile',id,'signature']},env:{TP_DOCUMENTS:bucket,TP_SUPABASE_PUBLISHABLE_KEY:'fixture'}});
 const png=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3,4]);
 assert.equal((await call('GET',me)).status,404,'no signature yet');
 assert.equal((await call('PUT',me,png)).status,204,'member stores own signature');
 assert.ok(objects.has('profile/'+me+'/signature'),'stored under profile/<user>/signature');
 assert.equal((await call('GET',me)).status,200,'owner reads it');
 user=other;
 assert.equal((await call('GET',me)).status,403,'another member (even a leader) cannot read it');
 assert.equal((await call('PUT',me,png)).status,403,'nor replace it');
 user=me;member=false;
 assert.equal((await call('GET',me)).status,403,'not a TP member');
 member=true;
 assert.equal((await call('PUT',me,new TextEncoder().encode('%PDF-1.4 x'))).status,415,'PDF is not a signature');
 assert.equal((await call('PUT',me,new Uint8Array(2*1024*1024+16).fill(1))).status,413,'2 MB limit');
 assert.equal((await call('DELETE',me)).status,204,'owner deletes it');
 assert.equal((await call('GET',me)).status,404);
});

test('PDF nhanh is generated from /pdf with local libraries and the TP add-on', async ()=>{
 const {transformPdfPage}=await import('../tp-standalone/pdf-nhanh.mjs');
 const addon={'prelude.js':read('docs/pdf/prelude.js'),'tp-addon.css':read('docs/pdf/tp-addon.css'),'opencv-addon.js':read('docs/pdf/opencv-addon.js')};
 const files=transformPdfPage(read('docs/pdf/index.html'),addon);
 const html=files['index.html'];
 assert.doesNotMatch(html,/<script>(?!<\/script>)|\son(click|change|input)="/,'no inline script or handler (CSP)');
 assert.doesNotMatch(html+files['app.js'],/https?:\/\/(?!www\.w3)/,'no CDN');
 assert.match(files['app.js'],/PDFLIB_URL='\/tp\/vendor\/pdf-lib-1\.17\.1\/pdf-lib\.min\.js'/);
 assert.match(files['app.js'],/let SIGN=PUBLIC_PDF_SIGN;/,'public PDF default signature');
 assert.match(files['tp-embedded.mjs'],/let SIGN=TP_NO_SIGN;/,'TP uses member signature only');
 assert.doesNotMatch(files['tp-embedded.mjs'],/PUBLIC_PDF_SIGN/);
 assert.match(addon['opencv-addon.js'],/await autoCropDocument\(input/);
 assert.match(files['tp-embedded.mjs'],/Thêm chữ ký/);
 assert.match(files['tp-embedded.mjs'],/addEventListener\('click',openSignature\)/);
 assert.doesNotMatch(addon['opencv-addon.js'],/tp-banner|tpSignNote|tpAuto/);
 assert.match(files['app.js'],/blob\.size>TP_PDF_BUDGET/);
 assert.match(files['app.js'],/boundMergedPdf/);
 assert.doesNotMatch(addon['opencv-addon.js'],/localStorage|auth-token|Đăng nhập TP Office/);
 assert.match(files['app.js'],/blob\.size<=TP_PDF_BUDGET/);
 assert.ok(html.indexOf('prelude.js')<html.indexOf('jszip.js')&&html.indexOf('app.js')<html.indexOf('opencv-addon.js'));
 // The /pdf code itself is otherwise unchanged.
 assert.match(files['app.js'],/async function buildPdfNative\(r\)/);
 assert.doesNotMatch(files['app.js'],/openCropEditor|function cropOne|Chọn vùng cắt/);
 assert.match(addon['opencv-addon.js'],/function manual\(/);
});

test('TP record table merges status/date and CCCD sides; mobile uses compact record cards',()=>{
 const app=read('docs/tp/app.js'),css=read('docs/tp/style.css'),comparison=read('docs/tp/comparison.js');
 assert.match(app,/record-table/);assert.match(app,/record-cccd/);assert.match(app,/view\('cccd_front','CCCD mặt trước','CCCD MT'\)\+view\('cccd_back','CCCD mặt sau','CCCD MS'\)/);
 assert.match(app,/record-status[\s\S]*r\.connected_at/);assert.match(css,/\.record-table tr\{display:grid/);
 assert.match(comparison,/Trước xử lý \(ảnh gốc\)/);assert.match(comparison,/Sau xử lý/);assert.match(comparison,/beforeFigure\.hidden=!wideReview\.matches/);
});
test('TP document preview shares replacement and close actions across record and MySign files',()=>{
 const html=read('docs/tp/index.html'),doc=read('docs/tp/documents.js'),app=read('docs/tp/app.js'),css=read('docs/tp/style.css');
 const preview=html.match(/<dialog id="documentPreview"[\s\S]*?<\/dialog>/)[0];
 assert.match(preview,/id="replacePreview">Thay thế<\/button>/);
 assert.match(preview,/id="closePreview">Đóng<\/button>/);
 assert.equal((preview.match(/<button\b/g)||[]).length,3);assert.match(preview,/id="cropPreview"/);
 assert.match(doc,/documentTypes=r=>r\.entity\?MYSIGN_FILES/);
 assert.match(doc,/!canReplace\(r,kind\)/);assert.match(doc,/previewTarget\?\.request!==request/);
 assert.match(doc,/await writeFile\(r,kind,file,contentType\)/);
 assert.match(doc,/await view\(r,kind\)/);
 assert.doesNotMatch(app.match(/function row\(r\)\{[\s\S]*?\n\}/)[0],/data-action="documents"/);
 assert.match(css,/grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
});

test('Customer records accept either identifier and selected package retains ownership checks',()=>{
 const app=read('docs/tp/app.js'),html=read('docs/tp/index.html'),migration=read('supabase/tp/20261127084100_tp_optional_customer_identifiers.sql');
 for(const name of ['mst','cccd'])assert.doesNotMatch(html.match(new RegExp('<input name="'+name+'"[^>]*>'))[0],/\brequired\b/);
 assert.match(app,/if\(!contractOnly&&!payload\.mst&&!payload\.cccd\)/);
 assert.match(app,/mst:get\('mst'\)\|\|null/);assert.match(app,/cccd:get\('cccd'\)\|\|null/);
 assert.match(app,/r\.group_id!==state\.group\?\.id/);assert.match(app,/!isLeader\(\)&&r\.created_by!==state\.user\?\.id/);
 assert.match(app,/\['mst','cccd','phone','buyer_name'\]/);assert.match(app,/if\(packageFor\)void selectCustomer\(packageFor\)/);
 assert.match(migration,/mst drop not null/);assert.match(migration,/cccd drop not null/);assert.match(migration,/check \(mst is not null or cccd is not null\)/);
 assert.doesNotMatch(migration,/disable row level security|drop policy/i);
});
test('Reuse documents from the selected customer, only write to the new record, honor new file overrides',async()=>{
 const source=read('docs/tp/documents.js').replace(/^import .*$/gm,'').replace(/^export /gm,'');
 const factory=new Function('document','window','fetch','URL','Blob','buildComparison','downloadComparison',source+'\nreturn createDocumentManager;');
 const elements=new Map(),inputs=new Map(),reads=[],writes=[];
 const element=()=>({value:'',files:[],textContent:'',querySelectorAll(){return []}});
 const form={elements:{namedItem(n){if(!inputs.has(n))inputs.set(n,element());return inputs.get(n)}}};
 const document={getElementById(n){if(n==='recordForm')return form;if(!elements.has(n))elements.set(n,element());return elements.get(n)},createElement:()=>element()};
 const blob=()=>new Blob([Uint8Array.of(137,80,78,71,13,10,26,10,0,0)],{type:'image/png'});
 const fetch=async(url,opt)=>{if(opt.method==='PUT'){writes.push(url);return {ok:true}}reads.push(url);return {ok:true,json:async()=>['cccd_front','cccd_back','gpkd'],blob:async()=>blob()}};
 const storage={list:async()=>({data:[]}),download:async()=>({data:null,error:true})};
 const manager=factory(document,{TP_CONFIG:{r2Enabled:true}},fetch,{},Blob,()=>{},()=>{})({getDb:()=>({storage:{from:()=>storage},auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}}),isEditable:()=>true,toast:()=>{},fail:()=>{},confirmBox:()=>{}});
 const old={id:'old',group_id:'g'};assert.equal(await manager.selectReuse(old),3);
 const files=await manager.prepare(old);assert.equal(files.length,3);
 await manager.upload({id:'new',group_id:'g'},files);
 assert.deepEqual(writes,['/tp/_files/new/cccd_front','/tp/_files/new/cccd_back','/tp/_files/new/gpkd']);
 inputs.get('cccd_front_file').files=[blob()];
 const start=reads.length;assert.equal((await manager.prepare(old)).length,3);
 assert.ok(reads.slice(start).every(url=>!url.endsWith('cccd_front')));
 manager.resetReuse();await assert.rejects(manager.prepare(old));
});

test('One customer group retains all packages and supports a CCCD-only customer',async()=>{
 const {customerGroups}=await import('data:text/javascript;base64,'+Buffer.from(read('docs/tp/customers.js')).toString('base64'));
 const rows=[{id:'b',group_id:'g',cccd:'111111111111',mst:'2222222222',created_at:'2026-02-01',amount:2},{id:'a',group_id:'g',cccd:'111111111111',created_at:'2026-01-01',amount:1},{id:'c',group_id:'g',mst:'2222222222',created_at:'2026-03-01',amount:3},{id:'d',group_id:'g',cccd:'333333333333',amount:4},{id:'e',group_id:'other',cccd:'111111111111',amount:5}];
 const groups=customerGroups(rows);assert.equal(groups.length,3);const g=groups.find(g=>g.root.id==='a');assert.equal(g.items.length,3);assert.equal(g.items.reduce((n,r)=>n+r.amount,0),6);
 const app=read('docs/tp/app.js'),doc=read('docs/tp/documents.js'),sql=read('supabase/tp/20261127090000_tp_customer_source_guard.sql');
 assert.match(app,/payload\.customer_source_id=reuseCustomer\.id/);
 assert.match(app,/async function selectCustomer\(r\)/);assert.match(app,/await documents\.selectReuse\(r\)/);
 assert.match(app,/id="debtCustomer"/);assert.match(app,/id="debtSearch"/);
 assert.match(doc,/async function selectReuse\(r\)/);
 assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/src\.created_by is distinct from uid/);assert.match(sql,/errcode='23505'/);
});


test('TP registration cards share the same layout on desktop and phone',()=>{
 const css=read('docs/tp/style.css'),app=read('docs/tp/app.js');
 const common=css.slice(css.indexOf('/* Shared registration cards:'),css.indexOf('@media(max-width:780px)',css.indexOf('/* Shared registration cards:')));
 assert.match(common,/\.record-table\{display:block;min-width:0/);
 assert.match(common,/\.record-table tbody\{display:grid;grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,420px\),1fr\)\)/);
 assert.match(common,/\.record-table tr\{display:grid;grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
 assert.match(common,/\.record-status\{grid-row:5;grid-column:1\/4\}/);
 assert.match(common,/\.record-actions\{grid-row:5;grid-column:4\/7\}/);
 assert.match(css,/@media\(max-width:780px\)\{\.record-table tbody\{grid-template-columns:minmax\(0,1fr\)\}/);
 assert.match(app,/class="filters tax-filters"/);
});

test('Scanner review displays both photos on desktop but hides original on mobile',()=>{
 const source=read('docs/tp/comparison.js');
 assert.match(source,/matchMedia\('\(min-width:781px\)'\)/);
 assert.match(source,/beforeFigure\.hidden=!wideReview\.matches/);
 assert.match(source,/wideReview\.matches\?'repeat\(2,minmax\(0,1fr\)\)':'minmax\(0,1fr\)'/);
 assert.match(source,/ctx\.drawImage\(source,0,0,before\.width,before\.height\)/);
 assert.match(source,/wideReview\.removeEventListener\('change',updateReviewLayout\)/);
});

test('TP pagination caps all records at ten after filtering and clamps page',()=>{
 const app=read('docs/tp/app.js');
 const code=app.slice(app.indexOf('const PAGE_SIZE=10;'),app.indexOf('function paginate('));
 const pageSlice=new Function(code+';return pageSlice')();
 const rows=Array.from({length:23},(_,i)=>i+1);
 assert.deepEqual(pageSlice(rows,1).items,rows.slice(0,10));
 assert.deepEqual(pageSlice(rows,2).items,rows.slice(10,20));
 assert.deepEqual(pageSlice(rows,99).items,[21,22,23]);
 assert.equal(pageSlice(rows.filter(x=>x<=3),3).current,1);
 assert.equal(pageSlice([],4).items.length,0);
 assert.match(app,/matched=new Set\(filtered\(\).map/);
 assert.match(app,/refreshTaxPage\(true\)/);
 assert.match(app,/paginate\(ordered\.flatMap/);
 assert.match(app,/paginate\(rows,'debt'\)/);
});

test('TP saved crop uses R2 metadata, ETag guard, silent export and flat contracts',()=>{
 const api=read('functions/tp/_files/[[path]].js'),doc=read('docs/tp/documents.js'),scan=read('docs/tp/comparison.js'),app=read('docs/tp/app.js');
 assert.match(api,/previous\.httpEtag!==expected/);assert.match(api,/customMetadata:scanned\?\{scan:'v1'\}:\{\}/);
 assert.match(doc,/const silent=prepared\.every\(Boolean\)/);assert.match(doc,/try\{signature=await getSignature\(\)/);
 assert.match(doc,/await writeFile\(r,kinds\[i\],file,'image\/png',\{scanned:true,etag:etags\[i\]\}\)/);
 assert.match(scan,/if\(prepared\[i\]\)/);assert.match(scan,/onScanned\(i,await losslessBlob\(output\)\)/);
 assert.match(app,/class="tax-contract-row"/);assert.match(app,/shown\.map\(contractMarkup\)/);assert.doesNotMatch(app,/<details class="tax-contract"/);
});

test('R2 crop marker follows the actual object and stale crop is rejected',async t=>{
 const source=read('functions/tp/_files/[[path]].js');
 const {onRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const id='10000000-0000-0000-0000-000000000001',user='10000000-0000-0000-0000-000000000002',group='10000000-0000-0000-0000-000000000003';
 let editable=true,seq=0;
 t.mock.method(globalThis,'fetch',async url=>url.includes('/auth/')?Response.json({id:user}):url.includes('tp_members')?Response.json([{role:editable?'leader':'collaborator'}]):Response.json([{group_id:group,status:'connected',created_by:user}]));
 const objects=new Map(),bucket={
  async put(key,body,options){if(options.onlyIf&&objects.has(key))return null;const object={key,size:body.length,body,httpMetadata:options.httpMetadata,customMetadata:options.customMetadata,httpEtag:'"'+(++seq)+'"'};objects.set(key,object);return object},
  async get(key){return objects.get(key)},async head(key){return objects.get(key)},
  async list(){return {objects:[...objects.values()],truncated:false}},async delete(key){objects.delete(key)}
 };
 const call=(method,headers={})=>onRequest({request:new Request('https://test.example/tp/_files/'+id+'/cccd_front',{method,headers:{Authorization:'Bearer fixture',...headers},body:method==='PUT'?Uint8Array.of(137,80,78,71,13,10,26,10,1,2):undefined}),params:{path:[id,'cccd_front']},env:{TP_DOCUMENTS:bucket,TP_SUPABASE_PUBLISHABLE_KEY:'fixture'}});
 assert.equal((await call('PUT')).status,204);const raw=await call('GET'),etag=raw.headers.get('ETag');
 assert.equal(raw.headers.get('X-TP-Scan-State'),'raw');
 assert.equal((await call('PUT',{'X-TP-Scan-State':'v1','If-Match':etag})).status,204);
 assert.equal((await call('GET')).headers.get('X-TP-Scan-State'),'v1');
 assert.equal((await call('PUT',{'X-TP-Scan-State':'v1','If-Match':etag})).status,412);
 assert.equal((await call('GET')).headers.get('X-TP-Scan-State'),'v1');
 assert.equal((await call('PUT')).status,204);
 assert.equal((await call('GET')).headers.get('X-TP-Scan-State'),'raw');
 editable=false;assert.equal((await call('PUT',{'X-TP-Scan-State':'v1','If-Match':(await call('GET')).headers.get('ETag')})).status,403);
 assert.equal(objects.has('_tp/quota-write-lock'),false);
});

test('TP only keeps customer-group view and direct export uses own configured signature',()=>{
 const app=read('docs/tp/app.js'),html=read('docs/tp/index.html'),doc=read('docs/tp/documents.js'),cmp=read('docs/tp/comparison.js'),settings=read('docs/tp/settings.js');
 assert.doesNotMatch(app,/function records\(|recordPage\(|refreshRecordPage|recordSearch|recordList|Hồ sơ đăng ký/);
 assert.doesNotMatch(html,/data-view="records"/);
 assert.match(app,/class="filters tax-filters"/);assert.match(app,/matched=new Set\(filtered\(\).map/);
 assert.match(app,/getSignature:\(\)=>signature.get\(\{fresh:true\}\)/);
 assert.match(doc,/try\{signature=await getSignature\(\)/);
 assert.match(doc,/Chưa có chữ ký — vào Cấu hình chữ ký/);
 assert.match(cmp,/const signer=signature\?\{has:true,on:true\}/);
 assert.match(cmp,/signed=silent\?true:await confirmSignature\(\)/);
 assert.match(settings,/Cấu hình chữ ký/);
});

test('TP restores persisted session before revealing sign-in',()=>{
 const app=read('docs/tp/app.js'),html=read('docs/tp/index.html');
 assert.match(html,/<section id="authPage" class="auth-page" hidden>/);
 assert.doesNotMatch(html,/id="sessionBoot"/);assert.match(app,/auth.getSession\(\)/);assert.match(app,/persistSession:true,autoRefreshToken:true/);assert.match(app,/app.inert=true/);
 assert.match(app,/generation===reloadGeneration/);assert.match(app,/if\(event==='SIGNED_IN'&&\(session\?\.user\?\.id===state.user\?\.id\|\|bootBusy\)\)return/);
 assert.doesNotMatch(app,/name="tp-contract"|details\.tax-contract/);
 assert.match(app,/sessionStorage.getItem\('tp-office-view:'/);
});

test('TP desktop record cards have five columns while mobile grid stays intact',()=>{
 const css=read('docs/tp/style.css'),desktop=css.slice(css.indexOf('/* Desktop: five aligned columns'));
 assert.match(desktop,/@media\(min-width:781px\)/);
 for(const [selector,col,row] of [
  ['.record-buyer','1','1'],['td[data-label="MST"]','1','2'],
  ['td[data-label="Gói"]','2','1'],['td[data-label="Giá trị"]','2','2'],['td[data-label="Công nợ"]','2','3'],
  ['.record-cccd','3','1/3'],['td[data-label="GPKD"]','3','3'],
  ['.record-pdf','4','1/4'],['.record-status','5','1/3'],['.record-actions','5','3']
 ])assert.ok(desktop.includes('.record-table '+selector+'{grid-column:'+col+';grid-row:'+row+'}'),selector);
 assert.match(css,/\.record-table \.document-cell::before\{display:none\}/);
 assert.match(css,/\.record-table tr\{display:grid;grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
});

test('TP account controls are in the sidebar without legacy header or toggle',()=>{
 const html=read('docs/tp/index.html'),app=read('docs/tp/app.js'),css=read('docs/tp/style.css');
 const sidebar=html.slice(html.indexOf('<aside class="sidebar"'),html.indexOf('</aside>'));
 for(const id of ['userEmail','roleTag','changePassword','logoutBtn']){
  assert.ok(sidebar.includes('id="'+id+'"'));
  assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
 }
 assert.doesNotMatch(html,/id="toggleSidebar"|class="topbar"/);
 assert.doesNotMatch(app,/toggleSidebar|sidebar-collapsed|currentLocation|\$\('welcome'\)/);
 assert.doesNotMatch(css,/\.topbar|\.sidebar-collapsed|\.top-actions|\.top-email/);
 assert.match(css,/grid-template-areas:"logo" "email" "role"/);
 assert.match(css,/\.tp-mobile-header\{display:grid;grid-template-columns:38px minmax\(0,1fr\) auto/);
});

test('TP document cells use compact clickable labels on both screen sizes',()=>{
 const app=read('docs/tp/app.js'),css=read('docs/tp/style.css');
 const row=app.slice(app.indexOf('function row(r)'),app.indexOf('const table='));
 assert.match(row,/view\('cccd_front','CCCD mặt trước','CCCD MT'\)\+view\('cccd_back','CCCD mặt sau','CCCD MS'\)/);
 assert.match(row,/view\('gpkd','GPKD','Xem<br>GPKD'\)/);
 assert.match(row,/>PDF CCCD<\/button>/);assert.match(row,/>PDF GPKD<\/button>/);
 assert.match(css,/\.record-table \.document-cell::before\{display:none\}/);
 assert.doesNotMatch(css,/\.record-pdf::before\{content:/);
});

test('TP AutoTax-style sidebar uses one controller, icon rail and mobile drawer',()=>{
 const app=read('docs/tp/app.js'),html=read('docs/tp/index.html'),css=read('docs/tp/style.css');
 for(const id of ['tpSidebarEdge','tpSidebarTrigger','tpSidebarBackdrop','mobileUserEmail','mobileLogout'])assert.ok(html.includes('id="'+id+'"'));
 assert.match(app,/side\.inert=mobile&&!open/);assert.match(app,/localStorage\.setItem\('tp-office-sidebar'/);
 assert.match(app,/sidebarMedia\.addEventListener\('change'/);assert.match(app,/if\(sidebarMedia\.matches\)setSidebarExpanded\(false,\{restoreFocus:true\}\)/);
 assert.match(css,/--tp-rail-width:60px/);assert.match(css,/translateX\(-101%\)/);
 assert.match(css,/\.app-page\[data-sidebar="expanded"\] \.sidebar\{transform:translateX\(0\)/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});

test('TP restore exposes retry feedback without showing unverified data',()=>{
 const html=read('docs/tp/index.html'),app=read('docs/tp/app.js'),css=read('docs/tp/style.css');
 assert.doesNotMatch(html,/sessionBoot|sessionStatus|sessionRetry|Đang khôi phục phiên đăng nhập/);
 assert.doesNotMatch(app,/sessionBoot|sessionStatus|sessionRetry/);
 assert.doesNotMatch(css,/\.session-boot/);
 assert.match(app,/function showPendingShell\(\)/);
 assert.match(app,/app\.inert=true/);
 assert.match(app,/auth.getSession\(\)/);assert.match(app,/auth.getUser\(\)/);
 assert.match(app,/bootStatus\('Không tải được dữ liệu\. Kiểm tra mạng và thử lại\.',true\)/);
 assert.match(app,/persistSession:true,autoRefreshToken:true/);
});

test('TP sidebar uses an ultra-thin scrollbar and attaches edge control',()=>{
 const css=read('docs/tp/style.css'),app=read('docs/tp/app.js');
 assert.match(css,/\.sidebar\{position:sticky;top:0;width:100%;min-width:0;[^}]*overflow-y:auto;[^}]*scrollbar-width:auto;scrollbar-gutter:auto/);
 assert.match(css,/\.sidebar::-webkit-scrollbar\{width:\.5px;height:\.5px\}/);
 assert.match(css,/\.sidebar::-webkit-scrollbar-track\{background:transparent\}/);
 assert.match(css,/scrollbar-width:thin;scrollbar-color:#8295b5 transparent/);
 assert.match(css,/left:calc\(var\(--tp-side-edge\) - 4px\)/);
 assert.match(css,/left:calc\(var\(--tp-drawer-width\) - 4px\)/);
 assert.match(app,/view\('cccd_front','CCCD mặt trước','CCCD MT'\)/);
 assert.match(app,/view\('cccd_back','CCCD mặt sau','CCCD MS'\)/);
});

test('TP customer card has one shared document header and non-expandable contract rows',()=>{
 const app=read('docs/tp/app.js'),html=read('docs/tp/index.html'),css=read('docs/tp/style.css');
 assert.match(app,/customerHeaderMarkup\(\{root,mst,cccd\}\)/);
 assert.match(app,/class="tax-contract-list"/);assert.match(app,/class="tax-contract-row"/);
 assert.doesNotMatch(app,/<details class="tax-contract"/);
 assert.match(app,/required\.every\(k=>available\.has\(k\)\)/);
 assert.match(app,/Xóa toàn bộ hồ sơ/);assert.match(app,/current\.items\.map\(r=>r\.id\+':'\+r\.updated_at\)/);
 assert.match(html,/<div id="contractFields" class="field-grid">[\s\S]*?Dịch vụ[\s\S]*?id="collectorWrap"[\s\S]*?<details id="customerInfo" class="customer-info record-section"/);
 assert.match(html,/<summary>Thông tin khách hàng<\/summary>/);
 assert.match(app,/\$\('customerInfo'\)\.contains\(ev\.target\)/);
 assert.match(css,/\.tax-customer-header\{display:grid;grid-template-columns:/);
 assert.match(css,/\.tax-contract-row\{display:grid;grid-template-columns:/);
});

test('TP admin grants group creation only through guarded server RPC',()=>{
 const app=read('docs/tp/app.js'),sql=read('supabase/tp/20261128073000_tp_admin_leader_grants.sql');
 assert.match(app,/rpc\('tp_admin_status'\)/);assert.match(app,/rpc\('tp_admin_accounts'\)/);assert.match(app,/rpc\('tp_admin_grant_leader'/);
 assert.match(app,/if\(!state.canCreateGroup\)return/);
 assert.match(sql,/if not tp_private.is_tp_admin\(\) then raise exception 'Admin only'/);
 assert.match(sql,/if not tp_private.can_create_group\(\) then raise exception/);
 assert.match(sql,/revoke all on tp_private.tp_admins,tp_private.tp_leader_grants from public,anon,authenticated/);
 assert.match(sql,/Account already belongs to a group/);
});

test('TP payment and handover separate customer debt from collected cash',()=>{
 const app=read('docs/tp/app.js'),sql=read('supabase/tp/20261128080000_tp_payments_and_handovers.sql'),html=read('docs/tp/index.html');
 assert.match(app,/taxAction\('payment',r.id,'Thanh toán'\)/);
 assert.match(app,/tp_record_payment/);assert.match(app,/tp_request_handover/);assert.match(app,/tp_decide_handover/);
 assert.match(app,/Tổng tiền CTV đã thu/);assert.match(app,/Còn phải bàn giao/);
 assert.match(html,/id="moneyAmount"/);assert.match(html,/id="moneyAll"/);
 assert.match(sql,/p_amount>r.amount-r.paid_amount/);
 assert.match(sql,/p_amount>available-reserved/);
 assert.match(sql,/actor.role='leader' then perform tp_private.post_handover/);
 assert.match(sql,/order by created_at,id for update/);
 assert.match(sql,/revoke all on tp_private.tp_money_permits from public,anon,authenticated/);
 assert.match(sql,/p.actor=auth.uid\(\)/);
});

test('TP PDF nhanh mounts the entire /pdf application directly, without iframe',async()=>{
 const {transformPdfPage}=await import('../tp-standalone/pdf-nhanh.mjs');
 const addon={'prelude.js':read('docs/pdf/prelude.js'),'tp-addon.css':read('docs/pdf/tp-addon.css'),'opencv-addon.js':read('docs/pdf/opencv-addon.js')};
 const files=transformPdfPage(read('docs/pdf/index.html'),addon),module=files['tp-embedded.mjs'];
 assert.match(module,/export function mountPdfNhanh/);
 assert.match(module,/attachShadow/);assert.match(module,/async function buildPdfNative/);
 assert.match(module,/function manual\(/);assert.match(module,/getSignature\(\)/);
 assert.match(module,/lifetime.abort\(\)/);
 assert.doesNotMatch(read('docs/tp/settings.js'),/createElement\('iframe'\)|contentWindow/);
 assert.match(read('docs/tp/settings.js'),/mountPdfNhanh\(target/);
});

test('TP native PDF artifacts are served by both TP builds',()=>{
 const worker=read('cloudflare/tp-standalone/build.mjs'),pages=read('cloudflare/pages/build.mjs'),settings=read('docs/tp/settings.js');
 assert.match(worker,/name\.startsWith\('tp-embedded'\) \? tp : pdfNhanh/);
 assert.match(pages,/name\.startsWith\('tp-embedded'\)\?join\(OUTPUT,'tp'\):dir/);
 assert.match(settings,/import\('\/tp\/tp-embedded\.mjs\?v=mysign34'\)/);
});

test('PDF nhanh QR names use both faces and original pixels, with guarded filename updates',()=>{
 const cv=read('docs/pdf/opencv-addon.js'),worker=read('docs/tp/scan-worker.js');
 assert.match(cv,/faces.flatMap\(o=>\[o\?\.data,original.get\(o\)\?\.data\]\)/);
 assert.match(cv,/r.name===initialName/);
 assert.match(cv,/r.ocrRequestId===id/);
 assert.match(cv,/Đọc lại QR/);
 assert.match(worker,/new BarcodeDetector/);
 assert.match(worker,/function qrHolderName/);
});

test('TP retired customer lookup UI is absent while source documents remain reusable',()=>{
 const html=read('docs/tp/index.html'),app=read('docs/tp/app.js'),docs=read('docs/tp/documents.js'),css=read('docs/tp/style.css');
 for(const source of [html,app,docs,css])assert.doesNotMatch(source,/customerLookup|customerResults|reuseDocumentsDialog|reuseDocumentList|customer-reuse-summary/);
 assert.match(app,/await documents\.selectReuse\(r\)/);
 assert.match(app,/payload\.customer_source_id=reuseCustomer\.id/);
 assert.match(docs,/function resetReuse\(\)/);
});

test('TP CCCD printed name and MRZ local OCR fallback',async()=>{
 const {parseFrontName,parseMrzName,chooseOcrName}=new Function(read('docs/tp/cccd-name-ocr.js').replace(/^export /gm,'')+';return {parseFrontName,parseMrzName,chooseOcrName}')();
 assert.equal(parseFrontName('Họ và tên / Full name\nNGUYỄN VĂN MẪU\nNgày sinh / Date of birth'),'NGUYỄN VĂN MẪU');
 assert.equal(parseMrzName('NGUYEN<<VAN<MAU<<<<<<<<'),'NGUYEN VAN MAU');
 assert.equal(chooseOcrName('NGUYỄN VĂN MẪU','NGUYEN VAN MAU').name,'NGUYỄN VĂN MẪU');
 assert.equal(chooseOcrName('NGUYỄN VĂN MẪU','TRAN VAN MAU').conflict,true);
 assert.equal(parseMrzName('123456789012<<<<<<<<'),'');
});

test('TP shared create/edit form and guarded local identity fill',()=>{
 const html=read('docs/tp/index.html'),app=read('docs/tp/app.js'),ocr=read('docs/tp/cccd-name-ocr.js');
 assert.match(html,/<header class="dialog-top record-title-row">[\s\S]*?id="closeRecord"[\s\S]*?<\/header>/);
 assert.ok(html.indexOf('id="contractCard"')<html.indexOf('id="customerDocuments"'));
 assert.ok(html.indexOf('id="customerDocuments"')<html.indexOf('id="customerInfo"'));
 assert.match(html,/class="field-grid customer-identity-grid">[\s\S]*?name="buyer_name"[\s\S]*?name="phone"[\s\S]*?name="cccd"[\s\S]*?name="mst"/);
 assert.match(app,/\$\('customerDocuments'\)\.open=showCustomer&&!record/);
 assert.match(app,/name\.value===oldName/);
 assert.match(app,/number\.value===oldNumber/);
 assert.match(app,/recordOcrController\?\.abort/);
 const parse=new Function(ocr.replace(/^export /gm,'')+';return parseFrontNumber')();
 assert.equal(parse('000000000000'),'000000000000');
 assert.equal(parse('00000000000'),'');
 assert.equal(parse('000000000000\n111111111111'),'');
});

test('TP connection date belongs to service card, not customer identity',()=>{
 const html=read('docs/tp/index.html'),app=read('docs/tp/app.js'),css=read('docs/tp/style.css');
 const service=html.slice(html.indexOf('id="contractCard"'),html.indexOf('id="customerDocuments"'));
 assert.match(service,/id="connectedWrap"/);
 assert.match(service,/id="handedWrap"/);
 assert.doesNotMatch(html.slice(html.indexOf('id="customerInfo"'),html.indexOf('</dialog>',html.indexOf('id="customerInfo"'))),/id="connectedWrap"|id="handedWrap"/);
 assert.match(app,/namedItem\('connected_at'\)\.disabled=!\(isLeader\(\)&&record\?\.status==='connected'\)/);
 assert.match(css,/#recordDialog #contractFields\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
});

test('TP record form uses three local scan slots, saves only confirmed crops',()=>{
 const html=read('docs/tp/index.html'),docs=read('docs/tp/documents.js'),app=read('docs/tp/app.js');
 assert.equal((html.match(/data-draft-action="crop"/g)||[]).length,3);
 assert.match(html,/data-draft-kind="cccd_front"/);
 assert.match(html,/data-draft-kind="cccd_back"/);
 assert.match(html,/data-draft-kind="gpkd"/);
 assert.match(docs,/cropDocument\(source,kind,\{signal:controller.signal\}\)/);
 assert.match(docs,/crop\?\.source===file\?crop.file:file/);
 assert.match(docs,/draftCrops.set\(kind,\{source,file\}\)/);
 assert.match(docs,/const file=draftFile\(x.kind\)/);
 assert.match(app,/documents.draftBusy\(\)/);
 assert.match(app,/documents.resetDraft\(\)/);
});

test('TP name OCR: targeted name lines, verified MRZ identity number, scan after crop',()=>{
 const src=read('docs/tp/cccd-name-ocr.js'),app=read('docs/tp/app.js'),docs=read('docs/tp/documents.js');
 const p=new Function(src.replace(/^export /gm,'')+';return {parseNameLine,parseMrzNumber,parseFrontNumber}')();
 assert.equal(p.parseNameLine('NGUYỄN VĂN MẪU'),'NGUYỄN VĂN MẪU');
 assert.equal(p.parseNameLine('NGÀY SINH'),'');
 assert.equal(p.parseNameLine('NGUYỄN VĂN MẪU\nNGÀY SINH'),'');
 assert.equal(p.parseMrzNumber('IDVNM0000000000000000000000<<0'),'000000000000');
 assert.equal(p.parseMrzNumber('IDVNM0000000001000000000000<<0'),'');
 assert.match(app,/documents\.draftFile/);
 assert.match(docs,/onDraftChanged\(kind\)/);
 assert.match(src,/rejectPending/);
});

test('TP attachment selection automatically straightens before OCR',()=>{
 const docs=read('docs/tp/documents.js'),cmp=read('docs/tp/comparison.js'),app=read('docs/tp/app.js');
 assert.match(docs,/autoDraft\(item.kind\)/);
 assert.match(docs,/autoCropDocument\(source,kind,\{signal:controller.signal\}\)/);
 assert.match(docs,/autoQueue=autoQueue.catch/);
 assert.match(docs,/autoJobs.size>0/);
 assert.match(cmp,/scanner.detect\(pixels\(small\),scanKind\)/);
 assert.match(cmp,/scanner.scan\(pixels\(source\),corners/);
 assert.match(cmp,/result.qr.hash!==originalQr.hash/);
 assert.match(app,/OCR sẽ tự đọc sau khi cắt/);
 assert.doesNotMatch(app,/addEventListener\('change',scheduleRecordOcr\)/);
});

test('TP PDF filenames use spaces only where specified',()=>{
 const source=read('docs/tp/comparison.js');
 const start=source.indexOf('export function pdfFileName('),end=source.indexOf('export function downloadComparison(',start);
 const name=new Function(source.slice(start,end).replace('export ','')+'\nreturn pdfFileName;')();
 assert.equal(name('Trường Tiểu học Nguyễn Du','phu_luc'),'pl truong tieu hoc nguyen du.pdf');
 assert.equal(name('Trường Tiểu học Nguyễn Du','phieu_yeu_cau'),'pyc truong tieu hoc nguyen du.pdf');
 assert.equal(name('Trường Tiểu học Nguyễn Du','qd_ht'),'qdht truong tieu hoc nguyen du.pdf');
 assert.equal(name('Đặng Văn An','gpkd'),'gpkd dangvanan.pdf');
 assert.equal(name('Đặng Văn An','cccd'),'dangvanan.pdf');
 assert.match(source,/MAX_PDF_BYTES=1990000/);
});
test('TP MySign teacher uses local crop, OCR, both sides and PDF download without phone',()=>{
 const source=read('docs/tp/mysign.js');
 assert.doesNotMatch(source,/name="phone"|teacher\.phone/);
 assert.match(source,/autoCropDocument\(original,doc.kind/);
 assert.match(source,/readCccdIdentity\(sources,valid/);
 assert.match(source,/!draft\.files\[0\]\|\|!draft\.files\[1\]/);
 assert.match(source,/Tải PDF CCCD/);
});

test('TP customer header has four desktop groups and three mobile rows',()=>{
 const app=read('docs/tp/app.js'),css=read('docs/tp/style.css'),html=read('docs/tp/index.html');
 for(const group of ['tax-customer-identity','tax-document-links','tax-pdf-links','tax-edit-links'])assert.ok(app.includes(group));
 assert.match(css,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
 assert.match(css,/\.tax-pdf-links button:nth-child\(2\)\{grid-column:4;grid-row:2\}/);
 assert.match(css,/\.tax-edit-links button:nth-child\(2\)\{grid-column:2\/4;grid-row:3/);
 assert.match(html,/id="closeRecord" aria-label="Đóng">Đóng/);
 assert.match(app,/customerDocuments'\)\.hidden=!showCustomer/);
 assert.match(app,/if\(contractOnly\)\{for\(const k of \['mst','phone','cccd','buyer_name','notes'\]\)delete payload\[k\]\}/);
});
test('TP school workspace supports ordered multiple pages and private preview',()=>{
 const app=read('docs/tp/mysign.js'),css=read('docs/tp/style.css'),pdf=read('docs/tp/school-pdf.js'),api=read('functions/tp/_files/[[path]].js');
 for(const label of ['Thêm trường','Xóa trường','Tải lên giấy tờ','Tải PDF hoàn chỉnh'])assert.ok(app.includes(label));
 assert.match(css,/\.school-page-grid\{display:grid;grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
 assert.match(css,/\.school-page-grid\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(pdf,/autoCropDocument\(file,'gpkd'/);
 assert.match(pdf,/out\.copyPages\(src,\[p\.index\]\)/);
 assert.match(pdf,/compressUploadedPdf\(new Blob/);
 assert.match(pdf,/documents\.getSchoolPdf/);
 assert.match(pdf,/a\.download=pdfFileName\(name,kind\)/);
 assert.match(api,/school_has_teachers/);
});

test('TP customer-only creation is separate from real packages',()=>{
 const app=read('docs/tp/app.js'),sql=read('supabase/tp/20261128104856_tp_customer_only_records.sql');
 assert.match(app,/function openRecord\(id,\{customerOnly=!id,packageFor=null\}=\{\}\)/);
 assert.match(app,/contractCard'\)\.hidden=showCustomer/);
 assert.match(app,/product:null,duration_years:null,invoice_quantity:null,amount:0,paid_amount:0/);
 assert.match(app,/shown\.filter\(r=>r\.product\)\.map\(contractMarkup\)/);
 assert.match(app,/openRecord\(null,\{packageFor:r\}\)/);
 assert.match(sql,/product drop not null/);
 assert.match(sql,/amount=0 and paid_amount=0 and handed_amount=0/);
});
test('TP silent startup has a bounded connection and error-only retry notice',()=>{
 const app=read('docs/tp/app.js'),html=read('docs/tp/index.html'),boot=read('docs/tp/boot.js');
 assert.match(html,/id="tpBootRetry"/);
 assert.match(boot,/import\('\/tp\/app.js\?v=clean38'\)/);
 assert.match(app,/if\(!state.user&&bootBusy\)return/);
 assert.match(app,/bounded\(state.db.auth.getSession\(\)\)/);
 assert.match(app,/const \[adminRes,memberRes\]=await Promise.all/);
});
test('TP school pages have the shared OpenCV editor and recoverable originals',()=>{
 const pdf=read('docs/tp/school-pdf.js');
 assert.match(pdf,/btn\('OpenCV','btn sm'\)/);
 assert.match(pdf,/await cropDocument\(image,'gpkd'/);
 assert.match(pdf,/await autoCropDocument\(file,'gpkd'/);
 assert.match(pdf,/original:p.original\|\|p/);
 assert.match(pdf,/PDF đã ký số/);
});

test('TP normal startup never displays the connection banner',()=>{
 const html=read('docs/tp/index.html'),app=read('docs/tp/app.js'),boot=read('docs/tp/boot.js');
 assert.match(html,/id="tpBoot"[^>]*data-pending="true" hidden/);
 assert.doesNotMatch(html,/Đang tải ứng dụng…/);
 assert.doesNotMatch(app,/Đang kết nối TP Office/);
 assert.match(boot,/function showFailure/);
 assert.match(app,/function finishBoot/);
});

test('TP customer and teacher forms use one local identity reader',()=>{
 const shared=read('docs/tp/cccd-identity.js'),app=read('docs/tp/app.js'),teacher=read('docs/tp/mysign.js');
 for(const source of [app,teacher]){
  assert.match(source,/readCccdIdentity\(sources,valid,controller\.signal/);
  assert.doesNotMatch(source,/scanner\.qrName\(/);
 }
 assert.match(shared,/scanner\.qrName\(/);
 assert.match(shared,/recognizeCccdName\(sources,valid,signal/);
 assert.match(shared,/scanner\?\.close\(\)/);
 assert.match(shared,/conflict:true/);
});
