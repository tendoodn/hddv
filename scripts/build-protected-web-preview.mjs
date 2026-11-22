#!/usr/bin/env node
/**
 * Create ISOLATED Cloudflare staging / Rust WASM QA ZIP.
 * The regular docs/ files, official Cloudflare Pages project, and main branch are unchanged.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const wasm=path.join(root,'rust','protected-core','pkg');
const source=path.join(root,'.cloudflare-pages-dist');
const outputDir=path.join(root,'dist','protected-rust-web');
const jsName='autotax_protected_core.js',wasmName='autotax_protected_core_bg.wasm';
for(const f of [jsName,wasmName])assert(fs.statSync(path.join(wasm,f)).size>1000,'Missing compiled WASM asset '+f);
const built=spawnSync(process.execPath,[path.join(root,'cloudflare','pages','build.mjs'),'--mode=staging'],
 {cwd:root,encoding:'utf8',timeout:120000});
assert.equal(built.status,0,'Cloudflare staging build failed: '+built.stderr+'\n'+built.stdout);
const stage=fs.mkdtempSync(path.join(os.tmpdir(),'autotax-web-protected-'));
try{
 fs.cpSync(source,stage,{recursive:true});
 const dest=path.join(stage,'protected','pkg');
 fs.mkdirSync(dest,{recursive:true});
 for(const f of [jsName,wasmName])fs.copyFileSync(path.join(wasm,f),path.join(dest,f));
 fs.copyFileSync(path.join(root,'scripts','protected-web-bridge.mjs'),
  path.join(stage,'protected','bridge.mjs'));
 const home=path.join(stage,'index.html');
 let html=fs.readFileSync(home,'utf8');
 assert(/<\/head>/i.test(html),'Missing home HEAD');
 html=html.replace(/<\/head>/i,'<script type="module" src="/protected/bridge.mjs"></script>\n</head>');
 fs.writeFileSync(home,html);
 const archive=path.join(stage,'web','issuer-archive.js');
 let code=fs.readFileSync(archive,'utf8');
 const pdf='const isPdf=x=>x?.length>=5&&x[0]===37&&x[1]===80&&x[2]===68&&x[3]===70&&x[4]===45;';
 assert(code.includes(pdf),'Issuer PDF guard changed; refuse to patch');
 code=code.replace(pdf,'const isPdf=x=>globalThis.AutoTaxProtectedCore?.pdfSignatureValid?.(x)??(x?.length>=5&&x[0]===37&&x[1]===80&&x[2]===68&&x[3]===70&&x[4]===45);');
 const local='function crc32(bytes){\n  let crc=0xffffffff;';
 assert(code.includes(local),'Issuer ZIP CRC32 routine changed; refuse to patch');
 code=code.replace(local,'function crc32(bytes){\n  const rust=globalThis.AutoTaxProtectedCore?.checksum?.(bytes);\n  if(Number.isInteger(rust))return rust>>>0;\n  let crc=0xffffffff;');
 fs.writeFileSync(archive,code);
 const entries=[];
 function walk(dir,prefix=''){
  for(const f of fs.readdirSync(dir,{withFileTypes:true})){
   const rel=prefix?prefix+'/'+f.name:f.name;
   if(f.isSymbolicLink())throw Error('Symlinks forbidden');
   if(f.isDirectory())walk(path.join(dir,f.name),rel);
   else if(f.isFile()){
    if(/\.(?:zip|crx|pem|p12|pfx|key|map)$/i.test(rel))throw Error('Forbidden artifact: '+rel);
    const raw=fs.readFileSync(path.join(dir,f.name));
    assert(raw.byteLength>0,'Empty staged file '+rel);
    if(/\.(?:html|js|mjs|json|css)$/i.test(rel))
     assert(!/sb_secret_[A-Za-z0-9_-]{15,}/.test(raw.toString()),'Server secret exposed: '+rel);
    if(/\.(?:js|mjs)$/i.test(rel)){
     const checked=spawnSync(process.execPath,['--check',path.join(dir,f.name)],{encoding:'utf8',timeout:15000});
     assert.equal(checked.status,0,'JavaScript syntax error '+rel+': '+checked.stderr);
    }
    entries.push(rel);
   }
  }
 }
 walk(stage);
 assert(!entries.some(f=>f.startsWith('user/')),'Retired /user route is forbidden');
 entries.sort();
 fs.mkdirSync(outputDir,{recursive:true});
 const filename='AutoTax_Web_Protected_Rust_1.3.0.1.PR1_staging.zip';
 const zip=path.join(outputDir,filename);
 const py=[
 'import json,sys,pathlib,zipfile',
 'src=pathlib.Path(sys.argv[1]);dst=pathlib.Path(sys.argv[2]);paths=json.loads(sys.argv[3])',
 'with zipfile.ZipFile(dst,"w",zipfile.ZIP_DEFLATED,compresslevel=9) as z:',
 ' for f in paths:',
 '  info=zipfile.ZipInfo(f,(2020,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED',
 '  info.external_attr=0o644<<16;z.writestr(info,(src/f).read_bytes())',
 'with zipfile.ZipFile(dst) as z:',
 ' assert z.testzip() is None',
 ' assert set(z.namelist())==set(paths)'
 ].join('\n');
 const result=spawnSync('python3',['-c',py,stage,zip,JSON.stringify(entries)],
  {encoding:'utf8',timeout:120000});
 assert.equal(result.status,0,'ZIP failed: '+result.stderr);
 const report={channel:'staging-only',live:false,containsRustWasm:true,files:entries.length,
  sha256:crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex'),
  file:filename};
 fs.writeFileSync(zip+'.sha256.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report,null,2));
 console.log('Not deployed. Main Cloudflare Pages build is not changed.');
}finally{fs.rmSync(stage,{recursive:true,force:true})}
