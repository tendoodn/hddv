/* Manual Tax XML repair: accept only the selected invoice; preserve original bytes. */
(()=>{'use strict';
const MAX_XML=5*1024*1024,MAX_ZIP=32*1024*1024;
const text=v=>String(v??'').trim();
const mst=v=>text(v).replace(/^(\d{10})-(\d{3})$/,'$1$2');
const validMst=v=>/^(?:\d{10}|\d{12}|\d{13})$/.test(v);
const serial=v=>/^\d{1,8}$/.test(text(v))?text(v).replace(/^0+(?=\d)/,''):null;
const series=v=>text(v).toUpperCase();
const day=v=>/^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/.exec(text(v))?.[1]||'';
const equalBytes=(a,b)=>a instanceof Uint8Array&&b instanceof Uint8Array&&a.length===b.length&&a.every((v,i)=>v===b[i]);
function matches(scope,row,head,signedDay=''){
 if(!scope?.userId||!validMst(scope.mst)||!head||!row||!['sold','purchase'].includes(row.kind)||!['hddt','mtt'].includes(row.form))return false;
 const s=series(row.khhdon),seller=mst(row.nbmst),buyer=mst(row.nmmst),n=serial(row.shdon),type=text(row.khmshdon);
 if(!/^[CK]\d{2}[TDLMNBGHX][A-Z]{2}$/.test(s)||(s[3]==='M')!==(row.form==='mtt')||!n||!/^[1-9]$/.test(type)||!validMst(seller)||(buyer&&!validMst(buyer))||(row.kind==='sold'?seller:buyer)!==scope.mst)return false;
 if(series(head.khhdon)!==s||serial(head.shdon)!==n||text(head.khmshdon)!==type||mst(head.nbmst)!==seller||mst(head.nmmst)!==buyer)return false;
 const expected=day(signedDay),actual=day(head.seller?.time)||day(head.signatureTime);
 return !expected||expected===actual;
}
function structure(xml){
 const doc=new DOMParser().parseFromString(xml,'application/xml'),root=doc.documentElement;
 if(doc.doctype||doc.querySelector('parsererror')||root?.localName!=='HDon')return false;
 const children=(node,name)=>Array.from(node?.children||[]).filter(el=>el.localName===name);
 const data=children(root,'DLHDon');
 if(data.length!==1||children(data[0],'TTChung').length!==1||children(data[0],'NDHDon').length!==1||doc.getElementsByTagNameNS('*','DLHDon').length!==1)return false;
 const info=children(data[0],'NDHDon')[0],common=children(data[0],'TTChung')[0];
 if(doc.getElementsByTagNameNS('*','TTChung')[0]!==common)return false;
 for(const tag of ['NBan','NMua','TToan']){const nodes=children(info,tag);if(nodes.length!==1||doc.getElementsByTagNameNS('*',tag)[0]!==nodes[0])return false;}
 return true;
}
async function select(bytes,name,scope,row,{zip=globalThis.Zip?.readZip,decode=globalThis.HDDT?.decodeXmlBytes,parse=globalThis.HDDT?.invoiceFromXml,validate=structure,signedDay='',current=()=>true}={}){
 const check=()=>{if(!current())throw Error('Phiên tra cứu đã thay đổi.');};
 check();if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>MAX_ZIP)throw Error('Tệp rỗng hoặc vượt 32 MB.');
 const isZip=/\.zip$/i.test(name);if(!isZip&&!/\.xml$/i.test(name))throw Error('Chỉ nhận tệp XML hoặc ZIP.');
 if(typeof decode!=='function'||typeof parse!=='function')throw Error('Bộ đọc XML chưa sẵn sàng.');
 let entries;
 if(isZip){if(typeof zip!=='function')throw Error('Bộ đọc ZIP chưa sẵn sàng.');entries=Object.entries(await zip(bytes,{maxEntries:64,maxTotalBytes:MAX_ZIP})).filter(([n])=>/\.xml$/i.test(n));}
 else entries=[[name,bytes]];
 check();if(!entries.length)throw Error('ZIP không chứa tệp XML.');
 const found=[];
 for(const [,raw] of entries){
  check();if(!(raw instanceof Uint8Array)||!raw.length||raw.length>MAX_XML)continue;
  try{
   const xml=decode(raw);if(/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)||!validate(xml))continue;
   const parsed=parse(xml);if(!matches(scope,row,parsed?.head,signedDay))continue;
   if(!found.some(d=>equalBytes(d.xml,raw)))found.push({...parsed,source:'xml',xml:raw.slice(),diagnostics:{xml:'manual_uploaded'}});
  }catch{/* Ignore invalid or unrelated members, never execute archive content. */}
 }
 check();if(!found.length)throw Error('Không tìm thấy XML hợp lệ khớp hóa đơn đang chọn (mẫu số, ký hiệu, số, MST hai bên và ngày ký nếu có).');
 if(found.length!==1)throw Error('ZIP chứa nhiều bản XML khác nhau của cùng hóa đơn. Hãy chọn riêng XML cần tải lên.');
 return found[0];
}
// A blocked Cloud/local read is not evidence that the Tax portal lacks XML.
function failureKind(state,attempted=false){
 const code=String(state||'');
 if(code==='not_applicable')return 'none';
 if(/^cloud_(?:denied|identity_unavailable|integrity|source_changed)/.test(code))return 'cloud_blocked';
 if(code.startsWith('cloud_'))return 'cloud_error';
 if(code.startsWith('local_'))return 'local_error';
 if(/^HTTP_(?:401|403)$/.test(code))return 'permission';
 if(!attempted)return 'unknown';
 return ['pdf_only','no_matching_invoice_xml'].includes(code)?'tax_missing':'tax_error';
}
function missing(row,d){
 if(!row||row.taxPlaceholder||row.cloudPlaceholder||Number(row.ttxly)===6||d?.diagnostics?.xml==='not_applicable'||d?.xmlCached||d?.xml?.length)return false;
 const state=d?.diagnostics?.xml,blocked=failureKind(state);
 if(['cloud_blocked','cloud_error','local_error','permission'].includes(blocked))return false;
 if(row.xmlFailure)return ['tax_missing','tax_error'].includes(row.xmlFailure);
 return row.xmlMissing===true||failureKind(state,true)==='tax_missing';
}
function blockedLabel(row,d){
 if(!row||row.taxPlaceholder||row.cloudPlaceholder||Number(row.ttxly)===6||d?.xmlCached||d?.xml?.length)return '';
 if(!row.xmlFailure&&!d?.error&&!d?.diagnostics?.xml)return '';
 if(missing(row,d))return '';
 const kind=row.xmlFailure||failureKind(d?.diagnostics?.xml);
 return ({cloud_blocked:'Lỗi quyền / định danh Cloud',cloud_error:'Lỗi kết nối Cloud',local_error:'Lỗi kho XML cục bộ',permission:'Lỗi quyền tra cứu',unknown:'Chưa xác định lỗi XML'})[kind]||'';
}
// Local, bounded, allowlisted diagnostic metadata. Never retain raw responses,
// identifiers, header strings, errors, tokens, filenames or invoice content.
const TRACE_STAGES=new Set(['cloud_identity','cloud_lookup','cloud_hit','cloud_miss','cloud_not_enrolled','cloud_error','local_hit','local_miss','local_blocked','tax_requested','tax_response','tax_archive','tax_zip','tax_xml_match','tax_xml_mismatch','tax_parse_error','tax_request_error','local_saved','local_unsaved','gateway_request','gateway_response','gateway_error']);
const TRACE_ROUTES=new Set(['web','pages','beta']);
const TRACE_REGIONS=new Set(['ap-southeast-1','ap-northeast-1','ap-southeast-2']);
const TRACE_TYPES=new Set(['zip','xml','pdf','json','html','other']);
const TRACE_OUTCOMES=new Set(['unknown','cached','saved','unsaved','not_applicable','tax_missing','tax_error','cloud_blocked','cloud_error','local_error','permission','none']);
function markFailure(row,state,attempted){
 const kind=failureKind(state,attempted);row.xmlFailure=kind;
 if(kind==='tax_missing'||kind==='tax_error')row.xmlMissing=true;else delete row.xmlMissing;
 return kind;
}
function diagnostic(row,position){
 let started=false;const events=[];
 const form=['hddt','mtt'].includes(row?.form)?row.form:'unknown';
 const status=Number(row?.ttxly),ttxly=row?.ttxly!=null&&row.ttxly!==''&&Number.isSafeInteger(status)&&status>=0&&status<=99?status:null;
 const trace=(stage,data={})=>{
  if(stage==='tax_requested')started=true;
  if(!TRACE_STAGES.has(stage)||events.length>=24)return;
  const entry={stage};
  if(Number.isInteger(data?.status)&&data.status>=100&&data.status<=599)entry.status=data.status;
  if(Number.isSafeInteger(data?.bytes)&&data.bytes>=0)entry.bytes=data.bytes;
  if(Number.isSafeInteger(data?.entries)&&data.entries>=0&&data.entries<=65535)entry.entries=data.entries;
  if(TRACE_TYPES.has(data?.type))entry.type=data.type;
  if(TRACE_ROUTES.has(data?.route))entry.route=data.route;
  if(entry.route==='web'&&TRACE_REGIONS.has(data?.region))entry.region=data.region;
  events.push(entry);
 };
 return {trace,attempted:()=>started,finish:outcome=>({position:Number.isSafeInteger(position)&&position>0?position:null,form,ttxly,outcome:TRACE_OUTCOMES.has(outcome)?outcome:'unknown',events:events.map(e=>({...e}))})};
}
// Observe the existing request without changing its response or retry policy.
async function observeGateway(route,region,send,trace){
 const record=(stage,status)=>{try{trace?.(stage,{route,region,status})}catch{}};
 record('gateway_request');
 try{const response=await send();record('gateway_response',response.status);return response;}
 catch(error){record('gateway_error');throw error;}
}
// Re-apply the allowlist at export. Do not export account or invoice identifiers.
function diagnosticReport(rows){
 const entries=[];
 for(const row of Array.isArray(rows)?rows.slice(0,500):[]){
  if(!row||!Number.isSafeInteger(row.position)||row.position<1)continue;
  const d=diagnostic(row,row.position);
  for(const event of Array.isArray(row.events)?row.events.slice(0,24):[])d.trace(event?.stage,event);
  entries.push(d.finish(row.outcome));
 }
 entries.sort((a,b)=>a.position-b.position);
 return {schema:1,source:'AutoTax Web XML',coverage:'bounded',rows:entries};
}
async function exportDiagnostics(app=globalThis.WebInvoiceApp){
 if(!app||app.busy()||globalThis.AutoTaxPaidReady?.()!==true)return false;
 const report=diagnosticReport(app.getXmlDiagnostics());
 if(!report.rows.length)return false;
 await app.download('AutoTax_XML_Diagnostic.json',JSON.stringify(report,null,2),'application/json');
 return true;
}
function quantity(v){return v===null||v===undefined||v===''||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('vi-VN',{maximumFractionDigits:20});}
const el=(tag,value)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;return n;};
function modal(title){
 const d=el('dialog');d.className='at-query-dialog at-query-small';d.style.cssText='width:min(540px,calc(100% - 24px));max-height:90vh;overflow:auto;border:2px solid #c80029;border-radius:12px;padding:20px';
 const h=el('h2',title);h.style.color='#c80029';d.append(h);d.setAttribute('aria-label',title);d.addEventListener('close',()=>d.remove(),{once:true});return d;
}
function portal(){const a=el('a','https://hoadondientu.gdt.gov.vn/');a.href=a.textContent;a.target='_blank';a.rel='noopener noreferrer';return a;}
function button(label,action){const b=el('button',label);b.type='button';b.className='outline';b.addEventListener('click',action);return b;}
function open(row){
 const app=globalThis.WebInvoiceApp;if(!app||app.busy()||globalThis.AutoTaxRequirePaid?.()===false||!missing(row,app.peekDetail(row)))return;
 const signed=app.getSignedDay(row),display=signed?signed.split('-').reverse().join('/'):'chưa xác định';
 const d=modal('Lỗi XML!!!'),p=el('p');p.append('Anh/chị vào ',portal(),' tải về XML của hóa đơn số '+text(row.khhdon)+' '+text(row.shdon)+' vào ngày '+display+'. Sau đó chọn tải lên tại đây XML vừa tải về từ Cổng Thuế.');
 const status=el('p','Chấp nhận tệp .xml hoặc .zip chứa XML.');status.setAttribute('role','status');
 const f=el('input');f.type='file';f.accept='.xml,.zip,application/xml,application/zip';f.hidden=true;
 const up=button('Tải lên',()=>f.click()),close=button('Đóng',()=>d.close());up.className='at-query-primary';
 const actions=el('div');actions.className='at-query-actions';actions.append(up,close);
 let working=false;d.addEventListener('cancel',e=>{if(working)e.preventDefault();});
 f.addEventListener('change',async()=>{const file=f.files?.[0];if(!file||working)return;working=true;up.disabled=close.disabled=true;status.textContent='Đang kiểm tra và lưu XML…';
  try{const message=await app.importManualXml(row,file,signed);status.textContent=message;status.style.color='';}
  catch(e){status.textContent=e.message||'Không lưu được XML.';status.style.color='#c80029';}
  finally{working=false;close.disabled=false;up.disabled=!missing(row,app.peekDetail(row));f.value='';}
 });
 d.append(p,status,f,actions);document.body.append(d);d.showModal();
}
function warningRows(items,app){
 const seen=new Set(),list=[];
 for(const row of Array.isArray(items)?items:[]){
  if(!missing(row,app.peekDetail(row)))continue;
  const key=JSON.stringify([row.kind,row.form,row.khmshdon,series(row.khhdon),serial(row.shdon),mst(row.nbmst),mst(row.nmmst)]);
  if(seen.has(key))continue;seen.add(key);
  list.push({symbol:text(row.khhdon)||'—',number:text(row.shdon)||'—',unit:text(row.nbten)||text(row.nbmst)||'—',issued:day(app.getIssueDay(row)),signed:day(app.getSignedDay(row)),amount:row.tgtttbso===null||row.tgtttbso===undefined||row.tgtttbso===''||!Number.isFinite(Number(row.tgtttbso))?'—':Number(row.tgtttbso).toLocaleString('vi-VN',{maximumFractionDigits:20})});
 }
 return list;
}
function warningPage(list,index){
 const pages=Math.max(1,Math.ceil(list.length/10)),page=Math.max(0,Math.min(pages-1,Number.isInteger(index)?index:0));
 return {page,pages,start:page*10,end:Math.min(list.length,(page+1)*10),rows:list.slice(page*10,(page+1)*10)};
}
function warn(items,app=globalThis.WebInvoiceApp){
 if(!app||document.querySelector('[data-at-xml-warning]'))return;
 const list=warningRows(items,app);if(!list.length)return;
 const d=modal('Có '+list.length+' hóa đơn lỗi XML!!!');d.dataset.atXmlWarning='1';d.style.width='min(1060px,calc(100% - 24px))';
 const p=el('p');p.append('Anh/chị vào ',portal(),' tải về XML và chọn tải lên XML tại hóa đơn lỗi tương ứng, hóa đơn lỗi được gắn tag đỏ thiếu XML.');
 const wrap=el('div');wrap.className='table-wrap';wrap.style.overflowX='auto';
 const table=el('table'),head=el('thead'),titles=el('tr'),body=el('tbody');table.setAttribute('aria-label','Danh sách hóa đơn lỗi XML');table.style.width='100%';
 for(const label of ['Ký hiệu','Số HĐ','Tên đơn vị','Ngày lập','Ngày ký','Số tiền']){const th=el('th',label);th.scope='col';titles.append(th);}head.append(titles);table.append(head,body);wrap.append(table);
 let page=0;const label=el('span');label.setAttribute('aria-live','polite');
 const prev=button('Trang trước',()=>draw(page-1)),next=button('Trang sau',()=>draw(page+1));
 const nav=el('div');nav.className='at-query-actions';nav.style.cssText='display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px';nav.append(prev,label,next);
 function draw(index){const view=warningPage(list,index);page=view.page;body.replaceChildren();
  for(const item of view.rows){const tr=el('tr');for(const value of [item.symbol,item.number,item.unit,item.issued?item.issued.split('-').reverse().join('/'):'Chưa xác định',item.signed?item.signed.split('-').reverse().join('/'):'Chưa xác định',item.amount])tr.append(el('td',value));body.append(tr);}
  label.textContent=(view.start+1)+'–'+view.end+'/'+list.length+' · Trang '+(page+1)+'/'+view.pages;prev.disabled=page===0;next.disabled=page===view.pages-1;
 }
 const actions=el('div');actions.className='at-query-actions';actions.append(button('Đóng',()=>d.close()));d.append(p,wrap,nav,actions);draw(0);document.body.append(d);d.showModal();
}
function uploadButton(row){const b=button('Tải Lên XML từ TCT',()=>open(row));b.className='at-ledger-link';b.style.cssText='display:block;color:#c80029;white-space:normal;font-weight:600;margin:4px auto 0';return b;}
globalThis.AutoTaxManualXml=Object.freeze({select,matches,equalBytes,missing,blockedLabel,failureKind,markFailure,diagnostic,observeGateway,diagnosticReport,exportDiagnostics,quantity,open,warn,warningRows,warningPage,uploadButton,MAX_ZIP});
})();
