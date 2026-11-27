#!/usr/bin/env node
// AutoTax Cloudflare Pages branch-aware safety switch.
// Cloudflare Pages production branch is GitHub main; other branches are previews.
// Every other branch, unknown branch or local build remains STAGING/noindex.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
export const RELEASE_BRANCH='main';
export const modeForBranch=branch=>branch===RELEASE_BRANCH?'production':'staging';

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const branch=String(process.env.CF_PAGES_BRANCH||'');
 const mode=modeForBranch(branch);
 console.log('AutoTax Cloudflare Pages mode:',mode,'for branch:',branch||'(local)');
 const pilot=branch==='feature/cloud-xml-sync'&&process.env.AUTOTAX_CLOUD_XML_STAGING==='1';
 const release=branch===RELEASE_BRANCH&&process.env.AUTOTAX_CLOUD_XML_PRODUCTION==='1';
 const result=spawnSync(process.execPath,['cloudflare/pages/build.mjs','--mode='+mode,
  ...(pilot?['--cloud-xml-staging']:[]),...(release?['--cloud-xml-production']:[])],{
   cwd:resolve(dirname(fileURLToPath(import.meta.url)),'../..'),
   stdio:'inherit',
   env:process.env
 });
 if(result.error)throw result.error;
 process.exit(result.status===null?1:result.status);
}

// R126 production redeploy request: PDF Offline deployment is managed separately.
