// Strict structural validator. Does not verify digital signatures or tax status.
import { SaxesParser } from './vendor/saxes/saxes.ts';
import { MAX_XML_BYTES,invoiceIdentity } from './policy.mjs';
import { cloudDeployment } from './deployment.mjs';
const MST=/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/;
const SERIES=/^[CK][0-9]{2}[TDLMNBGHX][A-Z]{2}$/;
const MAX_DEPTH=64, MAX_ELEMENTS=100000, MAX_ATTRIBUTES=64;
const base='HDon/DLHDon/', tt=base+'TTChung/', nd=base+'NDHDon/';
const containers=new Set(['HDon','HDon/DLHDon',base+'TTChung',base+'NDHDon',nd+'NBan',nd+'NMua',nd+'TToan',nd+'DSHHDVu']);
const leaves=new Map([[tt+'KHMSHDon','khmshdon'],[tt+'KHHDon','khhdon'],[tt+'SHDon','shdon'],[tt+'NLap','nlap'],[nd+'NBan/MST','nbmst'],[nd+'NMua/MST','nmmst']]);
const invalid=()=>{throw Error('invalid_xml')};
function normalizeMst(s){s=s.trim();return /^[0-9]{10}-[0-9]{3}$/.test(s)?s.replace('-',''):s}
function validDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s}
export function deriveInvoice(bytes,mst){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>MAX_XML_BYTES||typeof mst!=='string'||!MST.test(mst))invalid();
 const input=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 // Reject DTD/entity declarations before handing the document to the parser.
 if(/<!\s*(?:DOCTYPE|ENTITY)/i.test(input))invalid();
 const seen=new Set(), values=Object.create(null), stack=[];
 let count=0;
 const parser=new SaxesParser({xmlns:true,fragment:false,defaultXMLVersion:'1.0',forceXMLVersion:true});
 parser.on('error',invalid);
 parser.on('doctype',invalid);
 parser.on('processinginstruction',invalid);
 parser.on('xmldecl',d=>{if(d.version!=='1.0'||(d.encoding&&!/^utf-8$/i.test(d.encoding)))invalid()});
 parser.on('opentag',tag=>{
  if(++count>MAX_ELEMENTS||stack.length>=MAX_DEPTH||Object.keys(tag.attributes).length>MAX_ATTRIBUTES)invalid();
  const parent=stack.at(-1);if(parent?.leaf)invalid();
  const path=parent?parent.path+'/'+tag.local:tag.local;
  // Treat namespaced signature subtrees as opaque. Never match identity fields by local name alone.
  const eligible=(!parent||parent.eligible)&&tag.uri===''&&tag.prefix==='';
  if(!parent&&(!eligible||tag.local!=='HDon'))invalid();
  if(containers.has(path)||leaves.has(path)){if(!eligible||seen.has(path))invalid();seen.add(path)}
  const leaf=eligible?leaves.get(path):undefined;
  stack.push({path,eligible,leaf,text:''});
 });
 const addText=s=>{const top=stack.at(-1);if(top?.leaf){top.text+=s;if(top.text.length>256)invalid()}};
 parser.on('text',addText);parser.on('cdata',addText);
 parser.on('closetag',()=>{const top=stack.pop();if(top?.leaf)values[top.leaf]=top.text.trim()});
 parser.write(input).close();
 for(const p of ['HDon','HDon/DLHDon',base+'TTChung',base+'NDHDon',nd+'NBan',nd+'TToan'])if(!seen.has(p))invalid();
 if(!/^[1-9]$/.test(values.khmshdon||'')||!SERIES.test(values.khhdon||'')||!/^[0-9]{1,8}$/.test(values.shdon||'')||!validDate(values.nlap||''))invalid();
 const nbmst=normalizeMst(values.nbmst||''), nmmst=normalizeMst(values.nmmst||'');
 if(!MST.test(nbmst)||(nmmst&&!MST.test(nmmst)))invalid();
 // Do not guess direction for a self-invoice or when neither party matches.
 if((nbmst===mst)===(nmmst===mst))invalid();
 const row={kind:nbmst===mst?'sold':'purchase',form:values.khhdon[3]==='M'?'mtt':'hddt',khmshdon:values.khmshdon,khhdon:values.khhdon,shdon:values.shdon,nbmst,nmmst};
 invoiceIdentity(row);return row;
}
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function readBounded(stream){
 if(!stream)invalid();const reader=stream.getReader(),chunks=[];let n=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>MAX_XML_BYTES){await reader.cancel();invalid()}chunks.push(value)}}finally{reader.releaseLock()}
 const out=new Uint8Array(n);let i=0;for(const chunk of chunks){out.set(chunk,i);i+=chunk.byteLength}return out;
}
export default {async fetch(req,env){
 const deployment=cloudDeployment(env.CLOUD_ENVIRONMENT);
 if(!deployment||env.XML_VALIDATOR_ENABLED!==deployment.approval)return json({error:'validator_disabled'},503);
 if(req.method!=='POST'||new URL(req.url).pathname!==deployment.pathPrefix+'/validate')return json({error:'not_found'},404);
 if(!/^application\/xml(?:;|$)/i.test(req.headers.get('Content-Type')||'')||req.headers.get('Content-Encoding'))return json({error:'invalid_content_type'},415);
 try{return json(deriveInvoice(await readBounded(req.body),req.headers.get('X-AutoTax-MST')||''))}catch{return json({error:'invalid_xml'},400)}
}};
