// Minimal static server that applies a Cloudflare Pages `_headers` file the way
// Pages does: rules in file order, repeated headers joined with ", ", "! Name"
// detaches what earlier rules added. Used to test /tp under its real CSP.
import http from 'node:http';
import {readFileSync,existsSync,statSync} from 'node:fs';
import {join,extname,normalize,resolve} from 'node:path';

const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
 '.css':'text/css','.json':'application/json','.wasm':'application/wasm','.pdf':'application/pdf','.png':'image/png',
 '.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.txt':'text/plain'};

export function parseHeaders(text){
 const rules=[];let cur=null;
 for(const line of text.split('\n')){
  if(!line.trim()||line.trim().startsWith('#'))continue;
  if(!/^\s/.test(line)){
   const pattern=line.trim().replace(/[.+?^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*');
   cur={re:new RegExp('^'+pattern+'$'),ops:[]};rules.push(cur);continue;
  }
  const t=line.trim();
  if(t.startsWith('!'))cur.ops.push({del:t.slice(1).trim().toLowerCase()});
  else{const i=t.indexOf(':');cur.ops.push({name:t.slice(0,i).trim().toLowerCase(),value:t.slice(i+1).trim()})}
 }
 return rules;
}
export function headersFor(rules,path){
 const h={};
 for(const r of rules)if(r.re.test(path))for(const op of r.ops){
  if(op.del)delete h[op.del];else h[op.name]=h[op.name]?h[op.name]+', '+op.value:op.value;
 }
 return h;
}
export function serve(root,{port=0,mounts={}}={}){
 root=resolve(root);
 const headersFile=join(root,'_headers');
 const rules=existsSync(headersFile)?parseHeaders(readFileSync(headersFile,'utf8')):[];
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://local');let p=decodeURIComponent(url.pathname),base=root,rel=p;
  for(const [prefix,dir] of Object.entries(mounts))if(p.startsWith(prefix)){base=resolve(dir);rel=p.slice(prefix.length-1)}
  let file=normalize(join(base,rel));
  if(!file.startsWith(base)){res.writeHead(403);return res.end()}
  if(existsSync(file)&&statSync(file).isDirectory()){
   if(!p.endsWith('/')){res.writeHead(308,{Location:p+'/'});return res.end()}
   file=join(file,'index.html');
  }
  const h=base===root?headersFor(rules,p):{};
  if(!existsSync(file)||statSync(file).isDirectory()){res.writeHead(404,{...h,'content-type':'text/plain'});return res.end('404')}
  h['content-type']=TYPES[extname(file).toLowerCase()]||'application/octet-stream';
  res.writeHead(200,h);res.end(readFileSync(file));
 });
 return new Promise(ok=>server.listen(port,'127.0.0.1',()=>ok({server,url:'http://127.0.0.1:'+server.address().port})));
}

if(import.meta.url===`file://${process.argv[1]}`){
 const [root,port='8787']=process.argv.slice(2);
 serve(root,{port:+port}).then(({url})=>console.log('serving',root,'at',url));
}
