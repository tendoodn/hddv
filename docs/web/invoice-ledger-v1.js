/* Canonical full-Web ledger. No invoice source or quota changes. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const table=$('atLedgerTable');if(!table)return;
const tags=[
 ['Hóa đơn chiết khấu','#e68b00'],['Hóa đơn nội bộ','#008e69'],['Hóa đơn dịch vụ','#8251df'],['Hóa đơn hàng nhập khẩu','#2469dc'],
 ['Hóa đơn hàng trong nước','#df3e43'],['Hóa đơn hàng hóa','#d73688'],['Chưa thanh toán','#6157dc'],['Đã thanh toán','#008f85']
];
const expenses=['Tiếp khách','Lưu trú','Tiếp thị, quảng cáo','Phí gửi xe','Chi phí tài chính','Phí đường bộ','Bảo hiểm','Thuê mặt bằng','Xăng, dầu','Điện','Nước','Viễn thông','Bưu phí','Không phân loại'];
const columns=[['index','#',52],['invoiceType','Loại hóa đơn',158],['symbol','Ký hiệu',126],['number','Số HĐ',115],['date','Ngày lập',118],['seller','Thông tin người bán',330],['type','Trạng thái',146],['net','Chưa thuế',124],['tax','Tiền thuế',116],['total','Thanh toán',150],['expense','Loại chi phí',145],['import','Nhập hàng',180],['menu','',58]];
let api,scope='',meta=Object.create(null),filters={},widths={},showTags=false,showExpense=false,showImport=false,showInvoiceType=false,dialogTarget=null,draftTags=[],initialFit=false;
const element=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const btn=(text,cls,handler)=>{const b=element('button',text,cls);b.type='button';if(handler)b.addEventListener('click',handler);return b};
const normalized=v=>String(v??'').toLocaleLowerCase('vi-VN').trim();
const money=v=>v===undefined||v===null||v===''?'—':Number.isFinite(Number(v))?Number(v).toLocaleString('vi-VN'):'—';
const date=r=>{const day=api?.app()?.getIssueDay?.(r);return day?day.split('-').reverse().join('/'):'—';};
const signed=r=>{const day=api?.app()?.getSignedDay?.(r);return day?day.split('-').reverse().join('/'):'—';};
const type=r=>window.HDDT?.TTHAI?.[r.tthai]||'—';
const fromCloud=r=>r?.savedSource==='cloud'||(()=>{const d=api?.app()?.peekDetail?.(r)?.diagnostics;return d?.xml==='cloud_restored'||/^[a-f0-9]{64}$/.test(d?.cloudSha256||'');})();
const invoiceTypeNames=Object.freeze({'1':'Hóa đơn GTGT','2':'Hóa đơn bán hàng','3':'Hóa đơn bán tài sản công','4':'Hóa đơn bán hàng dự trữ quốc gia','5':'Tem, vé và hóa đơn điện tử khác','6':'Phiếu xuất kho','7':'Hóa đơn thương mại điện tử','8':'Hóa đơn GTGT tích hợp biên lai','9':'Hóa đơn bán hàng tích hợp biên lai'});
const invoiceType=r=>invoiceTypeNames[String(r.khmshdon??'').trim()]||'Chưa xác định';
const invoiceTypeFilter=()=>choiceFilter('invoiceType','Loại hóa đơn',Object.values(invoiceTypeNames).map(x=>[x,x]).concat([['Chưa xác định','Chưa xác định']]));
const invoiceTypes=['Hóa đơn mới','Hóa đơn thay thế','Hóa đơn điều chỉnh','Hóa đơn đã bị thay thế','Hóa đơn đã bị xóa bỏ/hủy bỏ','Hóa đơn đã bị điều chỉnh'];
const normalizedType=s=>{const n=normalized(s);return /xóa bỏ|hủy bỏ|huỷ bỏ/.test(n)?invoiceTypes[4]:invoiceTypes.find(x=>normalized(x)===n)||s};
const dateRelation=r=>date(r)==='—'||signed(r)==='—'?'':date(r)===signed(r)?'same':'different';
const activeCols=()=>columns.filter(c=>(c[0]!=='invoiceType'||showInvoiceType)&&(c[0]!=='expense'||showExpense)&&(c[0]!=='import'||showImport));
const scopeId=()=>{const u=api?.app()?.getAccount?.()?.id,m=api?.currentMst()||api?.app()?.getMst?.();return u&&m?'autotax-ledger-v1:'+u+':'+m:''};
function ensureScope(){
 const next=scopeId();if(next===scope)return;
 scope=next;meta=Object.create(null);filters={};updateDateRangeLabel();
 for(const b of $('atLedgerHead').querySelectorAll('.is-filtered'))b.classList.remove('is-filtered');
 for(const input of $('atLedgerHead').querySelectorAll('input[type=search]'))input.value='';
 if(scope)try{const v=JSON.parse(localStorage.getItem(scope)||'{}');if(v&&typeof v==='object'&&!Array.isArray(v))Object.assign(meta,v)}catch{}
}
function saveMeta(){if(!scope||scope!==scopeId())return false;try{localStorage.setItem(scope,JSON.stringify(meta));return true}catch(e){api.app()?.show('Không lưu được phân loại: '+e.message);return false}}
function record(r){const v=meta[api.keyOf(r)];return v&&typeof v==='object'?v:{}}
function update(r,value){const k=api.keyOf(r),old=meta[k];meta[k]={...record(r),...value};if(saveMeta())return true;if(old===undefined)delete meta[k];else meta[k]=old;return false}
const values=r=>({symbol:r.khhdon,number:r.shdon,date:date(r),seller:r.nbten,mst:r.nbmst,type:normalizedType(type(r)),invoiceType:invoiceType(r),net:money(r.tgtcthue),tax:money(r.tgtthue),total:money(r.tgtttbso),expense:record(r).expense||''});
const amountFields={net:'tgtcthue',tax:'tgtthue',total:'tgtttbso'};
function numericMatch(value,condition){
 if(!condition||condition.value==='')return true;
 if(value===null||value===undefined||value==='')return false;
 const a=Number(value),b=Number(condition.value);if(!Number.isFinite(a)||!Number.isFinite(b))return false;
 switch(condition.op){case '=':return a===b;case '>':return a>b;case '≥':return a>=b;case '<':return a<b;case '≤':return a<=b;default:return false}
}
function filter(list){ensureScope();return list.filter(r=>{const v=values(r);return Object.entries(filters).every(([k,q])=>{
 if(Object.hasOwn(amountFields,k))return numericMatch(r[amountFields[k]],q);
 if(k==='dateRelation')return !q||dateRelation(r)===q;
 if(k==='displayDate'){const day=api?.app()?.getIssueDay?.(r);return !!day&&day>=q.from&&day<=q.to;}
 if(Array.isArray(q))return !q.length||q.includes(v[k]||'');
 return !q||normalized(v[k]).includes(normalized(q));
})})}
function resize(key,value){
 widths[key]=Math.max(46,Math.min(1000,Math.round(value)));
 const c=$('atLedgerCols').querySelector('[data-column="'+key+'"]');if(c)c.style.width=widths[key]+'px';
 table.style.width=activeCols().reduce((n,[k,,w])=>n+(widths[k]||w),0)+'px';
}
function resizeHandle(th,key,w){
 const handle=element('span',undefined,'at-ledger-resize');handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');handle.setAttribute('aria-label','Đổi độ rộng '+key);
 handle.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();const x=e.clientX,start=th.getBoundingClientRect().width;handle.setPointerCapture(e.pointerId);const move=m=>resize(key,start+m.clientX-x);const done=()=>{handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',done);handle.removeEventListener('pointercancel',done)};handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',done);handle.addEventListener('pointercancel',done)});
 handle.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();resize(key,(widths[key]||w)+(e.key==='ArrowRight'?10:-10))});th.append(handle);
}
function inputFilter(k,placeholder){
 const i=element('input');i.type='search';i.placeholder=placeholder;i.setAttribute('aria-label','Lọc '+placeholder);i.value=filters[k]||'';
 i.addEventListener('input',()=>{filters[k]=i.value;api.refresh()});return i;
}
let activePopover=null;
function viewportBounds(){
 const vv=window.visualViewport;
 return {left:vv?.offsetLeft||0,top:vv?.offsetTop||0,width:vv?.width||innerWidth,height:vv?.height||innerHeight};
}
function popupPosition(anchor,box,view){
 const minX=view.left+4,minY=view.top+4;
 return {x:Math.max(minX,Math.min(view.left+view.width-box.width-4,anchor.right-box.width)),
  y:Math.max(minY,Math.min(view.top+view.height-box.height-4,anchor.top))};
}
function placePopover(){
 if(!activePopover)return;
 const {popup,anchor}=activePopover;
 if(!popup.isConnected||!anchor.isConnected||!popup.matches(':popover-open')){activePopover=null;return}
 const view=viewportBounds(),r=anchor.getBoundingClientRect();
 if(r.bottom<view.top||r.top>view.top+view.height||r.right<view.left||r.left>view.left+view.width){popup.hidePopover();activePopover=null;return}
 const box=popup.getBoundingClientRect();
 const column=anchor.closest('th');
 const col=column?.getBoundingClientRect();
 const isChoice=popup.classList.contains('at-ledger-choice-pop');
 const anchorRect=isChoice&&col?{right:(col.left+col.right+box.width)/2,top:r.bottom+5}:popup.classList.contains('at-ledger-toolbar-pop')?{right:r.right,top:r.bottom+5}:r;
 const pos=popupPosition(anchorRect,box,view);
 popup.style.setProperty('--at-ledger-pop-x',pos.x+'px');
 popup.style.setProperty('--at-ledger-pop-y',pos.y+'px');
}
function anchorPopup(popup,anchor){
 if(popup.matches(':popover-open')){popup.hidePopover();activePopover=null;return}
 popup.showPopover();activePopover={popup,anchor};placePopover();
}
function amountFilter(k,title){
 const wrap=element('div',undefined,'at-ledger-filter');
 const pop=element('div',undefined,'at-ledger-amount-pop');pop.setAttribute('popover','auto');
 const op=element('select');op.setAttribute('aria-label','Phép so sánh '+title);
 for(const text of ['=','>','≥','<','≤']){const o=element('option',text);o.value=text;op.append(o)}
 const value=element('input');value.type='number';value.step='any';value.placeholder='Nhập số…';value.setAttribute('aria-label',title);
 const trigger=btn('','at-ledger-link at-ledger-funnel',()=>{op.value=filters[k]?.op||'=';value.value=filters[k]?.value||'';anchorPopup(pop,trigger);if(pop.matches(':popover-open'))value.focus()});
 trigger.setAttribute('aria-label','Bộ lọc '+title);
 const apply=()=>{if(value.value==='')delete filters[k];else if(value.validity.valid&&Number.isFinite(value.valueAsNumber))filters[k]={op:op.value,value:value.value};else return;trigger.classList.toggle('is-filtered',!!filters[k]);api.refresh()};
 op.addEventListener('change',apply);value.addEventListener('input',apply);
 value.addEventListener('keydown',e=>{if(e.key==='Enter'){apply();pop.hidePopover()}});
 pop.append(op,value);wrap.append(trigger,pop);return wrap;
}
function choiceFilter(k,title,options,{single=false,compact=false}={}){
 const wrap=element('div',undefined,'at-ledger-filter'),pop=element('div',undefined,'at-ledger-choice-pop'+(compact?' is-compact':''));
 pop.setAttribute('popover','auto');
 const trigger=btn('','at-ledger-link at-ledger-funnel',()=>{
  for(const input of pop.querySelectorAll('input'))input.checked=single?filters[k]===input.value:(filters[k]||[]).includes(input.value);
  anchorPopup(pop,trigger);
 });
 trigger.setAttribute('aria-label','Bộ lọc '+title);
 for(const [value,label] of options){
  const line=element('label',undefined,'at-ledger-choice'),input=element('input');input.type='checkbox';input.name='at-ledger-choice-'+k;input.value=value;
  line.append(input,element('span',label));pop.append(line);
  input.addEventListener('change',()=>{if(single){if(input.checked)filters[k]=value;else delete filters[k];for(const other of pop.querySelectorAll('input'))if(other!==input)other.checked=false;pop.hidePopover()}else{const picked=[...pop.querySelectorAll('input:checked')].map(x=>x.value);if(picked.length)filters[k]=picked;else delete filters[k]}trigger.classList.toggle('is-filtered',!!filters[k]);api.refresh()});
 }
 wrap.append(trigger,pop);return wrap;
}
const expenseFilter=()=>choiceFilter('expense','Loại chi phí',[['','Chưa phân loại'],...expenses.map(x=>[x,x])],{compact:true});
function buildHeader(){
 const cg=$('atLedgerCols'),head=$('atLedgerHead');cg.replaceChildren();head.replaceChildren();
 const titles=element('tr'),search=element('tr');
 for(const [k,title,w] of activeCols()){
  const col=element('col');col.dataset.column=k;col.style.width=(widths[k]||w)+'px';cg.append(col);
  const th=element('th');th.scope='col';
  if(k==='index'){th.append(element('span','# '));const box=element('input');box.type='checkbox';box.id='selectAllInvoices';box.title='Chọn trang hiện tại';box.setAttribute('aria-label',box.title);th.append(box)}
  else if(k==='date'){const b=btn('Ngày lập ↓','at-ledger-link');b.id='sortInvoiceDate';th.append(b)}
  else th.append(element('span',title));
  resizeHandle(th,k,w);titles.append(th);
  const cell=element('th'),wrap=element('div',undefined,'at-ledger-filter');
  if(Object.hasOwn(amountFields,k)){cell.append(amountFilter(k,title));search.append(cell);continue}
  if(k==='invoiceType'){cell.append(invoiceTypeFilter());search.append(cell);continue}
  if(k==='type'){cell.append(choiceFilter('type',title,invoiceTypes.map(x=>[x,x])));search.append(cell);continue}
  if(k==='date'){cell.append(choiceFilter('dateRelation','Ngày lập',[['different','Ngày lập khác ngày ký'],['same','Ngày lập trùng ngày ký']],{single:true}));search.append(cell);continue}
  if(k==='expense'){cell.append(expenseFilter());search.append(cell);continue}
  if(k==='seller')wrap.append(inputFilter('seller','Tên'),inputFilter('mst','MST'));
  else if(!['index','menu','import'].includes(k)){
   const i=inputFilter(k,title);i.hidden=!filters[k];const toggle=btn('','at-ledger-link at-ledger-funnel',()=>{i.hidden=!i.hidden;if(!i.hidden)i.focus();else{i.value='';delete filters[k];api.refresh()}});toggle.setAttribute('aria-label','Bộ lọc '+title);wrap.append(toggle,i);
  }
  cell.append(wrap);search.append(cell);
 }
 head.append(titles,search);
 table.style.width=activeCols().reduce((n,[k,,w])=>n+(widths[k]||w),0)+'px';
}
function chip(text,color,handler,cls=''){const b=btn(text,'at-ledger-chip '+cls,handler);if(color)b.style.setProperty('--chip',color);return b}
function targetRows(input){return Array.isArray(input)?input:[input]}
function openExpense(r){ensureScope();const rows=targetRows(r);if(!rows.length)return api.app()?.show('Chưa có hóa đơn để phân loại.');dialogTarget={rows,scope};const select=$('atLedgerExpenseSelect');select.value=rows.length===1?record(rows[0]).expense||'':'';$('atLedgerExpenseCount').textContent='Đã chọn '+rows.length+' hóa đơn';expenseText();$('atLedgerExpenseDialog').showModal()}
function expenseText(){const value=$('atLedgerExpenseSelect').value,count=dialogTarget?.rows?.length||1;$('atLedgerExpenseConfirm').textContent=value?'Gắn loại chi phí “'+value+'” cho '+count+' hóa đơn?':'Bỏ loại chi phí của '+count+' hóa đơn?'}
let bulkTagInitial=[],bulkTagClear=false;
const existingTags=r=>(Array.isArray(record(r).tags)?record(r).tags:[]).filter(t=>tags.some(x=>x[0]===t));
function openTags(r){ensureScope();const rows=targetRows(r);if(!rows.length)return api.app()?.show('Chưa có hóa đơn để phân loại.');dialogTarget={rows,scope};bulkTagInitial=existingTags(rows[0]).filter(t=>rows.every(row=>existingTags(row).includes(t)));bulkTagClear=false;draftTags=[...bulkTagInitial];drawTags();$('atLedgerTagTitle').textContent=rows.length===1?'Tag hóa đơn':'Tag hóa đơn ('+rows.length+')';$('atLedgerTagDialog').showModal()}
function applyClassification(changes){
 if(!dialogTarget?.rows?.length||dialogTarget.scope!==scopeId())return false;
 const old=new Map();for(const row of dialogTarget.rows){const key=api.keyOf(row);old.set(key,meta[key]);meta[key]={...record(row),...changes(row)}}
 if(saveMeta())return true;
 for(const [key,value] of old)if(value===undefined)delete meta[key];else meta[key]=value;return false;
}
function drawTags(){
 const a=$('atLedgerCurrentTags'),b=$('atLedgerAvailableTags');a.replaceChildren();b.replaceChildren();
 if(!draftTags.length)a.append(element('span','Chưa gắn tag'));
 for(const name of draftTags){const t=tags.find(x=>x[0]===name);a.append(chip(name+' ×',t[1],()=>{draftTags=draftTags.filter(x=>x!==name);drawTags()}))}
 for(const [name,color] of tags)if(!draftTags.includes(name))b.append(chip(name,color,()=>{draftTags.push(name);drawTags()}));
}
function link(text,data,key,cls=''){const b=btn(text,'at-ledger-link '+cls);b.dataset[data]=key;return b}
const originalXml=d=>d?.xml instanceof Uint8Array&&d.xml.length?d.xml:null;
const xmlFailed=(r,d)=>window.AutoTaxManualXml?.missing(r,d)===true;
function comingSoon(title){if(window.AutoTaxRequirePaid?.()===false)return;$('atLedgerComingTitle').textContent=title;$('atLedgerComingText').textContent='Tính năng đang phát triển.';$('atLedgerComingSoon').showModal()}
async function rowTask(row,button,kind){
 const a=api.app();if(!a||a.busy()||window.AutoTaxRequirePaid?.()===false)return;
 button.disabled=true;
 try{if(kind==='sync')await a.resyncInvoice(row);else await a.exportInvoicePair(row)}
 catch(e){a.show(e.message||String(e))}
 finally{button.disabled=false;api.redraw()}
}
async function xml(row,button){
 const a=api.app();if(!a||a.busy()||window.AutoTaxRequirePaid?.()===false)return;
 const requestScope=scopeId();button.disabled=true;
 try{
  const detail=await a.fetchDetail(row);if(!requestScope||requestScope!==scopeId())throw Error('Tài khoản hoặc MST đã thay đổi.');const file=originalXml(detail);
  if(!file)throw Error('Chưa có XML gốc của hóa đơn này.');
  const filename=[row.nbmst,row.khhdon,row.shdon].map(x=>String(x||'').replace(/[^\w-]/g,'_')).join('_')+'.xml';
  await a.saveFile('xml/'+filename,file,'application/xml');
  a.show('Đã tải XML hóa đơn '+row.shdon,true);
 }catch(e){a.show('Không tải được XML: '+e.message)}finally{button.disabled=false;api.redraw()}
}
function render(rows,ctx){
 ensureScope();
 if(!initialFit&&table.parentElement.clientWidth>0){initialFit=true;const extra=table.parentElement.clientWidth-activeCols().reduce((n,[k,,w])=>n+(widths[k]||w),0);if(extra>0)resize('seller',(widths.seller||330)+extra)}
 const body=$('resultRows');body.replaceChildren();
 if(!rows.length){const tr=element('tr'),td=element('td','Không có hóa đơn trong bộ lọc hiển thị.');td.colSpan=activeCols().length;tr.append(td);body.append(tr);return}
 rows.forEach((r,i)=>{
  const key=ctx.keyOf(r),tr=element('tr');tr.dataset.key=key;
  const td=(text,cls)=>{const c=element('td',text,cls);tr.append(c);return c};
  const n=td(String(ctx.offset+i+1),'at-ledger-center');const check=element('input');check.type='checkbox';check.className='invoice-select';check.dataset.key=key;check.checked=ctx.checked.has(key);check.setAttribute('aria-label','Chọn hóa đơn '+r.shdon);n.append(element('br'),check);
  if(showInvoiceType)td(invoiceType(r),'at-ledger-center');
  td(r.khhdon||'—','at-ledger-center').append(link('Tra cứu','issuerPopup',key,'at-ledger-lookup'));
  td(String(r.shdon||'—'),'at-ledger-center').append(link('Xem','previewPdf',key));
  const day=td(date(r),'at-ledger-center');day.append(element('small','Ký: '+signed(r),'at-ledger-sign-day'));if(xmlFailed(r,api.app()?.peekDetail(r))){const retry=chip('HĐ thiếu XML','#c80029',()=>void rowTask(r,retry,'sync'));day.append(element('br'),retry)}else{const label=window.AutoTaxManualXml?.blockedLabel(r,api.app()?.peekDetail(r));if(label)day.append(element('br'),element('small',label,'at-ledger-sign-day'));}
  const seller=r.taxPlaceholder?td((r.sellerName||'—')+(r.nbmst?' ('+r.nbmst+')':'')):
   td(r.cloudPlaceholder?r.nbten:(r.nbten||'—')+(r.nbmst?' ('+r.nbmst+')':''),r.cloudPlaceholder?'at-ledger-cloud-unsynced':undefined);
  // Quick-scan rows (symbol + number + seller, XML missing): warning + red tag that runs "Tra cứu" for the period.
  if(r.taxPlaceholder){seller.append(element('br'),element('span',r.nbten,'at-ledger-cloud-unsynced'));const load=chip('HĐ thiếu XML','#c80029',()=>{if(api.app()?.busy?.())return;document.getElementById('searchBtn')?.click()});seller.append(element('br'),load)}
  const status=td(type(r),'at-ledger-center');const xb=btn('XML','at-ledger-link at-ledger-xml',()=>void xml(r,xb));status.append(xb);if(xmlFailed(r,api.app()?.peekDetail(r)))status.append(window.AutoTaxManualXml.uploadButton(r));if(fromCloud(r)){const cloudMark=element('span','☁','at-ledger-cloud');cloudMark.title='XML lấy từ Cloud';cloudMark.setAttribute('aria-label','XML lấy từ Cloud');status.append(cloudMark)}
  td(money(r.tgtcthue),'at-ledger-num');td(money(r.tgtthue),'at-ledger-num');
  const total=td(money(r.tgtttbso),'at-ledger-num');
  if(showTags){const bar=element('div',undefined,'at-ledger-tagbar');const selected=(Array.isArray(record(r).tags)?record(r).tags:[]).filter(t=>tags.some(x=>x[0]===t));if(selected.length){const first=tags.find(t=>t[0]===selected[0]);bar.append(chip(first[0],first[1],()=>openTags(r)));if(selected.length>1)bar.append(chip('+'+(selected.length-1),null,()=>openTags(r),'at-ledger-gray'))}else bar.append(chip('Gắn tag',null,()=>openTags(r),'at-ledger-gray'));total.append(bar)}
  if(showExpense)td(undefined,'at-ledger-center').append(chip(record(r).expense||'Chọn',null,()=>openExpense(r),'at-ledger-expense'));
  if(showImport){const importedCell=td(undefined,'at-ledger-center');const imported=ctx.imported.has(ctx.importedKey(r));importedCell.append(chip(imported?'Đã nhập':'Nhập hàng',null,()=>comingSoon('Nhập hàng'),'at-ledger-expense'));if(imported)importedCell.append(chip('Xóa',null,()=>comingSoon('Nhập hàng'),'at-ledger-expense at-ledger-import-delete'))}
  const menu=element('div',undefined,'at-ledger-row-menu'),summary=btn('⋮','at-ledger-more'),actions=element('div',undefined,'at-ledger-menu at-ledger-row-popover');summary.setAttribute('aria-label','Thao tác hóa đơn');
  actions.setAttribute('popover','auto');
  summary.addEventListener('click',()=>anchorPopup(actions,summary));
  actions.addEventListener('click',e=>{if(e.target.closest('button')&&actions.matches(':popover-open'))actions.hidePopover()});
  const sync=btn('Đồng bộ lại hóa đơn','at-ledger-link',()=>void rowTask(r,sync,'sync')),pair=btn('Tải PDF+XML','at-ledger-link',()=>void rowTask(r,pair,'pair'));
  actions.append(sync,link('Chi tiết','detail',key),link('Tính hợp lệ','audit',key),pair,btn('Gắn tag','at-ledger-link',()=>openTags(r)),btn('Phân loại chi phí','at-ledger-link',()=>openExpense(r)));menu.append(summary,actions);td().append(menu);body.append(tr);
 });
}
function updateDateRangeLabel(){const b=$('atLedgerDateRange');if(!b)return;const q=filters.displayDate;const vn=d=>d.split('-').reverse().join('/');b.textContent=q?vn(q.from)+' – '+vn(q.to):'Tất cả ngày';}
function setDisplayDate(from,to){ensureScope();if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to)return false;filters.displayDate={from,to};updateDateRangeLabel();api.refresh();return true;}
function getDisplayDate(){ensureScope();return filters.displayDate?{...filters.displayDate}:null;}
function reset(){filters={};updateDateRangeLabel();if(activePopover?.popup.matches(':popover-open'))activePopover.popup.hidePopover();activePopover=null;for(const i of $('atLedgerHead').querySelectorAll('.at-ledger-choice-pop input'))i.checked=false;for(const b of $('atLedgerHead').querySelectorAll('.at-ledger-funnel.is-filtered'))b.classList.remove('is-filtered');for(const i of $('atLedgerHead').querySelectorAll('input[type=search]')){i.value='';if(i.parentElement.querySelector('.at-ledger-funnel'))i.hidden=true}ensureScope()}
let excelDraft=[],excelHeaders=[],excelOwner='',excelDrag=null;
const configKey=()=>{const id=api?.app()?.getAccount?.()?.id;return id?'autotax-excel-detail-v2:'+id:''};
function savedExcelColumns(){
 const key=configKey();if(!key)return null;
 try{const saved=JSON.parse(localStorage.getItem(key)||'null');if(!Array.isArray(saved))return null;const previous=[0,1,2,3,4,5,6,7,8,9,10,13,14,19,20,21,31,33,34,35,36,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61];const headers=window.Report?.detailHeaders?.()||[];if(saved.length===45&&saved.every((x,i)=>x.id===previous[i]&&[headers[x.id],x.id===5?'Ngày người bán ký số':x.id===38?'Đơn vị tính':headers[x.id]].includes(x.name)))return null;return saved.map(x=>({...x,name:x.id===5&&x.name==='Ngày người bán ký số'?'Ngày ký':x.id===38&&x.name==='Đơn vị tính'?'ĐVT':x.name}));}catch{return null}
}
function allExcel(){return window.Report.detailFullColumns()}
function defaultExcel(){return window.Report.detailDefaultColumns()}
function cleanExcel(raw){const seen=new Set();return (Array.isArray(raw)?raw:defaultExcel()).filter(x=>Number.isInteger(x?.id)&&x.id>=0&&x.id<excelHeaders.length&&!seen.has(x.id)&&seen.add(x.id)).map(x=>({id:x.id,name:String(x.name||excelHeaders[x.id]).trim().slice(0,200)||excelHeaders[x.id]}))}
function syncExcelViewport(){
 const dialog=$('atLedgerExcelDialog'),v=viewportBounds();
 dialog.style.setProperty('--autotax-pdf-vw',v.width+'px');
 dialog.style.setProperty('--autotax-pdf-vh',v.height+'px');
 dialog.style.setProperty('--autotax-pdf-center-x',(v.left+v.width/2)+'px');
 dialog.style.setProperty('--autotax-pdf-center-y',(v.top+v.height/2)+'px');
}
async function openExcel(){
 if(window.AutoTaxRequirePaid?.()===false)return;
 try{await window.AutoTaxHeavy.ensureExport('excel');excelHeaders=window.Report.detailHeaders();excelOwner=configKey();if(!excelOwner)throw Error('Cần đăng nhập.');
 excelDraft=cleanExcel(savedExcelColumns());$('atExcelSearch').value='';drawExcel();syncExcelViewport();$('atLedgerExcelDialog').showModal()}
 catch(e){api.app()?.show('Không mở được cấu hình Excel: '+e.message)}
}
function moveExcel(id,before=null){
 const existing=excelDraft.find(x=>x.id===id)||{id,name:excelHeaders[id]};excelDraft=excelDraft.filter(x=>x.id!==id);
 const pos=before===null?-1:excelDraft.findIndex(x=>x.id===before);if(pos<0)excelDraft.push(existing);else excelDraft.splice(pos,0,existing);drawExcel();
}
function drawExcel(){
 const selected=$('atExcelSelected'),available=$('atExcelUnselected'),q=normalized($('atExcelSearch').value);
 const leftScroll=available.scrollTop,rightScroll=selected.scrollTop;
 selected.replaceChildren();available.replaceChildren();
 $('atExcelCount').textContent='Đã chọn '+excelDraft.length+'/'+excelHeaders.length+' cột · áp dụng Chi tiết mua vào và Chi tiết bán ra';
 $('atExcelSelectedTitle').textContent='CỘT ĐÃ CHỌN ('+excelDraft.length+')';$('atExcelUnselectedTitle').textContent='CỘT CHƯA CHỌN ('+(excelHeaders.length-excelDraft.length)+')';$('atExcelSave').disabled=!excelDraft.length;
 for(const {id,name} of allExcel()){
  if(excelDraft.some(x=>x.id===id)||!normalized(name).includes(q))continue;
  const item=btn(name+'  +','at-excel-item',()=>moveExcel(id));item.title=name;item.draggable=true;item.addEventListener('dragstart',e=>{excelDrag=id;e.dataTransfer.setData('text/plain',String(id))});available.append(item);
 }
 if(!available.children.length)available.append(element('p',excelDraft.length===excelHeaders.length?'Tất cả cột đã được chọn':'Không có cột phù hợp'));
 for(const x of excelDraft){
  if(!normalized(x.name+' '+excelHeaders[x.id]).includes(q))continue;
  const row=element('div',undefined,'at-excel-item');row.draggable=true;row.dataset.columnId=String(x.id);
  const name=element('input');name.value=x.name;name.readOnly=true;name.setAttribute('aria-label','Tên cột '+excelHeaders[x.id]);
  name.addEventListener('dblclick',()=>{name.readOnly=false;name.select()});name.addEventListener('blur',()=>{x.name=name.value.trim().slice(0,200)||excelHeaders[x.id];name.value=x.name;name.readOnly=true});name.addEventListener('keydown',e=>{if(e.key==='Enter')name.blur()});
  row.addEventListener('dragstart',e=>{if(!name.readOnly){e.preventDefault();return}excelDrag=x.id;e.dataTransfer.setData('text/plain',String(x.id))});row.addEventListener('dragover',e=>e.preventDefault());row.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();if(excelDrag!==null&&excelDrag!==x.id)moveExcel(excelDrag,x.id);excelDrag=null});
  const shift=delta=>{const i=excelDraft.indexOf(x),to=i+delta;if(to>=0&&to<excelDraft.length){[excelDraft[i],excelDraft[to]]=[excelDraft[to],excelDraft[i]];drawExcel()}};
  const up=btn('↑','',()=>shift(-1)),down=btn('↓','',()=>shift(1)),remove=btn('×','',()=>{excelDraft=excelDraft.filter(y=>y.id!==x.id);drawExcel()});up.setAttribute('aria-label','Dịch cột lên');down.setAttribute('aria-label','Dịch cột xuống');remove.setAttribute('aria-label','Bỏ chọn '+x.name);
  row.append(element('span',String(excelDraft.indexOf(x)+1).padStart(2,'0'),'at-excel-num'),element('span','⠿','at-excel-grip'),name,up,down,remove);selected.append(row);
 }
 available.scrollTop=leftScroll;selected.scrollTop=rightScroll;
}
function bindExcel(){
 $('atExcelSearch').addEventListener('input',drawExcel);
 $('atExcelAll').addEventListener('click',()=>{for(const x of allExcel())if(!excelDraft.some(y=>y.id===x.id))excelDraft.push(x);drawExcel()});
 $('atExcelNone').addEventListener('click',()=>{excelDraft=[];drawExcel()});
 $('atExcelDefault').addEventListener('click',()=>{excelDraft=defaultExcel();drawExcel()});
 $('atExcelSelected').addEventListener('dragover',e=>e.preventDefault());$('atExcelSelected').addEventListener('drop',e=>{e.preventDefault();if(excelDrag!==null)moveExcel(excelDrag);excelDrag=null});
 $('atExcelUnselected').addEventListener('dragover',e=>e.preventDefault());$('atExcelUnselected').addEventListener('drop',e=>{e.preventDefault();if(excelDrag!==null){excelDraft=excelDraft.filter(x=>x.id!==excelDrag);drawExcel()}excelDrag=null});
 $('atExcelSave').addEventListener('click',()=>{if(!excelDraft.length||!excelOwner||excelOwner!==configKey())return;try{localStorage.setItem(excelOwner,JSON.stringify(cleanExcel(excelDraft)));$('atLedgerExcelDialog').close()}catch(e){api.app()?.show('Không lưu được cấu hình Excel: '+e.message)}});
}
function init(callbacks){
 api=callbacks;ensureScope();buildHeader();
 // Header nodes remain stable so existing WebResults sorting/selection listeners survive.
 const optionalCol=(key,enabled)=>{const existing=$('atLedgerCols').querySelector('[data-column="'+key+'"]');if(!enabled&&existing){const index=[...$('atLedgerCols').children].indexOf(existing);existing.remove();for(const tr of $('atLedgerHead').rows)tr.cells[index].remove();delete filters[key]}
 else if(enabled&&!existing){const [k,title,w]=columns.find(x=>x[0]===key);const col=element('col');col.dataset.column=k;col.style.width=(widths[k]||w)+'px';const next=key==='invoiceType'?$('atLedgerCols').querySelector('[data-column="symbol"]'):key==='expense'?$('atLedgerCols').querySelector('[data-column="import"]')||$('atLedgerCols').lastElementChild:$('atLedgerCols').lastElementChild;const index=[...$('atLedgerCols').children].indexOf(next);$('atLedgerCols').insertBefore(col,next);const th=element('th',title);resizeHandle(th,k,w);const tr=$('atLedgerHead').rows[0];tr.insertBefore(th,tr.cells[index]);const f=element('th'),wrap=element('div',undefined,'at-ledger-filter');if(k==='expense')f.append(expenseFilter());else if(k==='invoiceType')f.append(invoiceTypeFilter());else f.append(wrap);const row=$('atLedgerHead').rows[1];row.insertBefore(f,row.cells[index])}
 table.style.width=activeCols().reduce((n,[k,,w])=>n+(widths[k]||w),0)+'px';api.refresh()};
 $('atLedgerInvoiceTypeToggle').addEventListener('change',e=>{showInvoiceType=e.target.checked;optionalCol('invoiceType',showInvoiceType)});
 $('atLedgerTagsToggle').addEventListener('change',e=>{showTags=e.target.checked;api.refresh()});
 $('atLedgerExpenseToggle').addEventListener('change',e=>{showExpense=e.target.checked;optionalCol('expense',showExpense)});
 const select=$('atLedgerExpenseSelect');for(const name of ['',...expenses]){const o=element('option',name||'Bỏ loại chi phí');o.value=name;select.append(o)}
 select.addEventListener('change',expenseText);
 $('atLedgerExpenseSave').addEventListener('click',()=>{if(applyClassification(()=>({expense:select.value}))){$('atLedgerExpenseDialog').close();api.refresh()}});
 $('atLedgerTagSave').addEventListener('click',()=>{if(applyClassification(row=>({tags:bulkTagClear||dialogTarget.rows.length===1?[...draftTags]:[...new Set([...existingTags(row).filter(t=>!bulkTagInitial.includes(t)||draftTags.includes(t)),...draftTags])]}))){$('atLedgerTagDialog').close();api.refresh()}});
 for(const b of document.querySelectorAll('[data-ledger-close]'))b.addEventListener('click',()=>$(b.dataset.ledgerClose).close());
 $('atLedgerImportToggle').addEventListener('change',e=>{showImport=e.target.checked;optionalCol('import',showImport)});
 $('atLedgerExcelConfig').addEventListener('click',()=>{ $('atLedgerSettings').open=false;void openExcel() });
 $('atLedgerClearTags').addEventListener('click',()=>{bulkTagClear=true;draftTags=[];drawTags()});
 $('atLedgerClearFilters').addEventListener('click',()=>{reset();api.refresh()});
 $('atLedgerBulkExpense').addEventListener('click',()=>{const picked=api.picked();$('atLedgerActions').open=false;if(!Array.isArray(picked)||picked.length===0){api.app()?.show('Vui lòng chọn ít nhất 1 hóa đơn trước.');return;}if(!showExpense){$('atLedgerExpenseToggle').checked=true;showExpense=true;optionalCol('expense',true)}openExpense(picked)});
 $('atLedgerBulkTags').addEventListener('click',()=>{const picked=api.picked();$('atLedgerActions').open=false;if(!Array.isArray(picked)||picked.length===0){api.app()?.show('Vui lòng chọn ít nhất 1 hóa đơn trước.');return;}if(!showTags){$('atLedgerTagsToggle').checked=true;showTags=true;api.refresh()}openTags(picked)});
 $('exportPdfXmlPairs').addEventListener('click',async()=>{if(api.app()?.busy()||window.AutoTaxRequirePaid?.()===false)return;$('atLedgerActions').open=false;try{await api.app().exportInvoicePairs(api.picked())}catch(e){api.app()?.show(e.message||String(e))}});
 for(const id of ['exportExcel','exportExcelExpense','exportExcelFull'])$(id).addEventListener('click',()=>{$('atLedgerExcelMenu').open=false});
 bindExcel();
 const viewportChanged=()=>{placePopover();if($('atLedgerExcelDialog').open)syncExcelViewport()};
 window.addEventListener('resize',viewportChanged,{passive:true});window.addEventListener('scroll',viewportChanged,{passive:true,capture:true});
 window.visualViewport?.addEventListener('resize',viewportChanged,{passive:true});window.visualViewport?.addEventListener('scroll',viewportChanged,{passive:true});
 let redrawPending=false;document.addEventListener('autotax-invoice-detail-changed',()=>{if(redrawPending)return;redrawPending=true;requestAnimationFrame(()=>{redrawPending=false;api.redraw()})});
 for(const id of ['atLedgerExcelMenu','atLedgerActions','atLedgerSettings']){
  const details=$(id),summary=details.querySelector('summary'),popup=details.querySelector('.at-ledger-toolbar-pop');
  summary.addEventListener('click',e=>{e.preventDefault();if(details.open){details.open=false;if(popup.matches(':popover-open'))popup.hidePopover();return}
   for(const otherId of ['atLedgerExcelMenu','atLedgerActions','atLedgerSettings'])if(otherId!==id)$(otherId).open=false;
   if(id==='atLedgerExcelMenu'&&(api.app()?.busy()||window.AutoTaxRequirePaid?.()===false))return;
   details.open=true;anchorPopup(popup,summary)
  });
  details.addEventListener('toggle',()=>{if(!details.open&&popup.matches(':popover-open'))popup.hidePopover()});
  popup.addEventListener('toggle',()=>{if(!popup.matches(':popover-open'))details.open=false});
 }
}

function isExpense(row){ensureScope();const value=record(row).expense;return !!value&&value!=='Không phân loại';}
window.AutoTaxInvoiceLedger={init,filter,render,reset,savedExcelColumns,setDisplayDate,getDisplayDate,isExpense};
})();
