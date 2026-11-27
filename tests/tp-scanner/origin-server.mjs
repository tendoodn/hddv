// Runs cloudflare/tp-standalone/origin.mjs (the Worker that serves the official
// TP Office on the studioken66 account) behind a local HTTP server, the way the
// tp-office-gateway Worker calls it: every request carries X-TP-Origin-Token.
// Static assets come from cloudflare/tp-standalone/dist (node build.mjs).
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync,statSync,readFileSync} from 'node:fs';
import {extname,resolve,join,normalize} from 'node:path';
import origin from '../../cloudflare/tp-standalone/origin.mjs';

const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
 '.css':'text/css; charset=utf-8','.json':'application/json','.wasm':'application/wasm','.pdf':'application/pdf','.png':'image/png',
 '.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8'};
const TOKEN='local-test-origin-token';

// Test-only stand-ins: Supabase Auth/REST answers for one leader and one record,
// and an empty R2 bucket, so /tp/_files exercises the real authorisation path.
const SUPABASE='https://qzqpsnbdyyginlplhacd.supabase.co';
const realFetch=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const u=String(input instanceof Request?input.url:input);
 if(!u.startsWith(SUPABASE))return realFetch(input,init);
 if(u.includes('/auth/v1/user'))return Response.json({id:'00000000-0000-4000-8000-0000000000aa'});
 if(u.includes('tp_members'))return Response.json([{role:'leader'}]);
 if(u.includes('tp_records'))return Response.json([{group_id:'00000000-0000-4000-8000-0000000000bb',status:'pending',created_by:'00000000-0000-4000-8000-0000000000aa'}]);
 return Response.json([]);
};
// In-memory R2 stand-in (starts empty): enough for conditional lock writes and signatures.
function memoryBucket(){
 const objects=new Map();
 const entry=(key,v)=>({key,size:v.bytes.byteLength,httpMetadata:v.httpMetadata,get body(){return new Blob([v.bytes]).stream()}});
 return {
  async get(key){const v=objects.get(key);return v?entry(key,v):null},
  async head(key){const v=objects.get(key);return v?entry(key,v):null},
  async list(){return {objects:[...objects].map(([key,v])=>({key,size:v.bytes.byteLength})),truncated:false}},
  async put(key,value,options={}){
   if(options.onlyIf&&new Headers(options.onlyIf).get('If-None-Match')==='*'&&objects.has(key))return null;
   const bytes=typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(value);
   objects.set(key,{bytes,httpMetadata:options.httpMetadata});return {key};
  },
  async delete(keys){for(const key of [].concat(keys))objects.delete(key)}
 };
}

export function serveOrigin(dist,{port=0,mounts={}}={}){
 dist=resolve(dist);
 const env={
  TP_ORIGIN_TOKEN:TOKEN,
  TP_PUBLIC_ORIGIN:'http://127.0.0.1',
  TP_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_local_test_only',
  TP_DOCUMENTS:memoryBucket(),
  ASSETS:{async fetch(input){
   const req=input instanceof Request?input:new Request(input);
   const file=resolve(dist,'.'+decodeURIComponent(new URL(req.url).pathname));
   if(!file.startsWith(dist)||!existsSync(file)||statSync(file).isDirectory())return new Response(null,{status:404});
   const body=await readFile(file);
   return new Response(req.method==='HEAD'?null:body,{headers:{'Content-Type':TYPES[extname(file).toLowerCase()]||'application/octet-stream'}});
  }}
 };
 const server=http.createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,'http://127.0.0.1');
   for(const [prefix,dir] of Object.entries(mounts)){
    if(!url.pathname.startsWith(prefix))continue;
    const base=resolve(dir),file=normalize(join(base,decodeURIComponent(url.pathname.slice(prefix.length-1))));
    if(!file.startsWith(base)||!existsSync(file)){res.writeHead(404);return res.end()}
    res.writeHead(200,{'content-type':TYPES[extname(file).toLowerCase()]||'application/octet-stream'});return res.end(readFileSync(file));
   }
   const headers=new Headers();
   for(const [k,v] of Object.entries(req.headers))if(typeof v==='string')headers.set(k,v);
   headers.set('X-TP-Origin-Token',TOKEN);
   const chunks=[];for await(const c of req)chunks.push(c);
   const request=new Request(new URL(url.pathname+url.search,env.TP_PUBLIC_ORIGIN),{method:req.method,headers,
    body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
   const response=await origin.fetch(request,env);
   const out={};response.headers.forEach((v,k)=>{out[k]=v});
   res.writeHead(response.status,out);
   res.end(response.body?Buffer.from(await response.arrayBuffer()):undefined);
  }catch(e){res.writeHead(500,{'content-type':'text/plain'});res.end('origin error')}
 });
 return new Promise(ok=>server.listen(port,'127.0.0.1',()=>{
  env.TP_PUBLIC_ORIGIN='http://127.0.0.1:'+server.address().port;
  ok({server,url:env.TP_PUBLIC_ORIGIN});
 }));
}
