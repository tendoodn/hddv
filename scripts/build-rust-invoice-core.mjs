#!/usr/bin/env node
// Independent Rust/WASM lab build. Not part of Cloudflare production build.
import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,statSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const manifest=resolve(root,'rust/invoice-core/Cargo.toml');
const source=resolve(root,'rust/invoice-core/target/wasm32-unknown-unknown/release/autotax_invoice_core.wasm');
const target=resolve(root,'docs/rust-lab/pkg/autotax_invoice_core.wasm');

const cmd=process.platform==='win32'?'cargo.exe':'cargo';
const result=spawnSync(cmd,['build','--manifest-path',manifest,'--release','--target','wasm32-unknown-unknown'],{
  cwd:root,stdio:'inherit'
});
if(result.error || result.status!==0) {
  console.error('Rust WASM build failed. Install Rust, then run: rustup target add wasm32-unknown-unknown');
  process.exit(result.status||1);
}
if(!existsSync(source))throw Error('Rust output missing: '+source);
mkdirSync(dirname(target),{recursive:true});
copyFileSync(source,target);
console.log('Rust WASM lab built: '+target+' ('+statSync(target).size+' bytes)');
console.log('Run the existing Cloudflare staging build, then test /rust-lab/ or ?autotax_rust=1.');
