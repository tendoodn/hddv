#!/usr/bin/env node
// Read-only static inventory for the AutoTax HTML/CSS/JS migration.
// No network, modifications, credential logging or deletion.
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {resolve,join,relative,extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const site=join(root,'docs');
const collected=[];
function walk(dir){
 for(const ent of readdirSync(dir,{withFileTypes:true})){
  const abs=join(dir,ent.name);
  if(ent.isDirectory())walk(abs);
  else if(ent.isFile()&&/\.(?:html?|css|m?js)$/i.test(ent.name))collected.push(abs);
 }
}
walk(site);
const sha=s=>createHash('sha256').update(s).digest('hex');
const records=[],embeddedCss=new Map();
for(const filename of collected){
 const data=readFileSync(filename,'utf8'),rel=relative(root,filename).replace(/\\/g,'/');
 const ext=extname(filename).toLowerCase(), record={file:rel,bytes:Buffer.byteLength(data)};
 if(ext==='.html'||ext==='.htm'){
  const styles=[...data.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
  record.style_blocks=styles.length;
  record.embedded_css_bytes=styles.reduce((n,m)=>n+Buffer.byteLength(m[1]),0);
  record.inline_style_attributes=(data.match(/\sstyle\s*=/gi)||[]).length;
  record.inline_scripts=(data.match(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)||[]).length;
  record.remote_script_tags=(data.match(/<script[^>]+src\s*=\s*["']https?:\/\//gi)||[]).length;
  record.remote_stylesheet_tags=(data.match(/<link[^>]+href\s*=\s*["']https?:\/\//gi)||[]).length;
  record.legacy_tailwind_play_cdn=/cdn\.tailwindcss\.com|@tailwindcss\/browser/.test(data);
  record.framework_script_refs=(data.match(/<script[^>]+src\s*=\s*["'][^"']*(?:react|vue|bootstrap)[^"']*["']/gi)||[]).length;
  for(const [,style] of styles){
   const key=sha(style);
   if(!embeddedCss.has(key))embeddedCss.set(key,{bytes:Buffer.byteLength(style),files:[]});
   embeddedCss.get(key).files.push(rel);
  }
 }
 records.push(record);
}
const sorted=records.sort((a,b)=>b.bytes-a.bytes);
const styles=[...embeddedCss].filter(([,e])=>e.files.length>1)
 .map(([hash,e])=>({sha256:hash.slice(0,12),bytes:e.bytes,occurrences:e.files.length,files:e.files}))
 .sort((a,b)=>b.bytes*(b.occurrences-1)-a.bytes*(a.occurrences-1));
const summary={
 total_files:records.length,
 html_files:records.filter(x=>x.file.endsWith('.html')).length,
 css_files:records.filter(x=>x.file.endsWith('.css')).length,
 js_files:records.filter(x=>/\.(?:m?js)$/.test(x.file)).length,
 inline_css_bytes:records.reduce((n,x)=>n+(x.embedded_css_bytes||0),0),
 inline_style_attributes:records.reduce((n,x)=>n+(x.inline_style_attributes||0),0),
 remote_script_tags:records.reduce((n,x)=>n+(x.remote_script_tags||0),0),
 legacy_tailwind_play_cdn_files:records.filter(x=>x.legacy_tailwind_play_cdn).map(x=>x.file),
 duplicated_style_blocks:styles.slice(0,15),
 largest_files:sorted.slice(0,18)
};
console.log(JSON.stringify(summary,null,2));
