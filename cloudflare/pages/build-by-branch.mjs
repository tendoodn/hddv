#!/usr/bin/env node
// AutoTax Cloudflare Pages branch-aware safety switch.
// The only production branch is an explicitly reviewed release branch.
// Every other branch, unknown branch or local build remains STAGING/noindex.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
export const RELEASE_BRANCH='release/autotax-pages-production-20261111';
export const modeForBranch=branch=>branch===RELEASE_BRANCH?'production':'staging';

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const branch=String(process.env.CF_PAGES_BRANCH||'');
 const mode=modeForBranch(branch);
 console.log('AutoTax Cloudflare Pages mode:',mode,'for branch:',branch||'(local)');
 const result=spawnSync(process.execPath,['cloudflare/pages/build.mjs','--mode='+mode],{
   cwd:resolve(dirname(fileURLToPath(import.meta.url)),'../..'),
   stdio:'inherit',
   env:process.env
 });
 if(result.error)throw result.error;
 process.exit(result.status===null?1:result.status);
}
