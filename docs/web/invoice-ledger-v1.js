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
const columns=[['index','#',52],['symbol','Ký hiệu',126],['number','Số HĐ',115],['date','Ngày lập',118],['seller','Thông tin người bán',330],['type','Loại HĐ',146],['net','Chưa thuế',124],['tax','Tiền thuế',116],['total','Thanh toán',150],['expense','Loại chi phí',145],['menu','',58]];
let api,scope='',meta=Object.create(null),filters={},widths={},showTags=false,showExpense=false,dialogTarget=null,draftTags=[],initialFit=false;
const element=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const btn=(text,cls,handler)=>{const b=element('button',text,cls);b.type='button';if(handler)b.addEventListener('click',handler);return b};
const normalized=v=>String(v??'').toLocaleLowerCase('vi-VN').trim();
const money=v=>v===undefined||v===null||v===''?'—':Number.isFinite(Number(v))?Number(v).toLocaleString('vi-VN'):'—';
const date=r=>{const s=String(r.tdlap||r.nlap||'');if(/^\d{1,2}\/\d{1,2}\/\d{4}/.test(s))return s.slice(0,10);const d=new Date(s);return Number.isFinite(d.getTime())?d.toLocaleDateString('vi-VN'):'—'};
const type=r=>window.HDDT?.TTHAI?.[r.tthai]||'—';
const activeCols=()=>columns.filter(c=>c[0]!=='expense'||showExpense);
const scopeId=()=>{const u=api?.app()?.getAccount?.()?.id,m=api?.app()?.getMst?.()||api?.currentMst();return u&&m?'autotax-ledger-v1:'+u+':'+m:''};
function ensureScope(){
 const next=scopeId();if(next===scope)return;
 scope=next;meta=Object.create(null);filters={};
 for(const input of $('atLedgerHead').querySelectorAll('input[type=search]'))input.value='';
 if(scope)try{const v=JSON.parse(localStorage.getItem(scope)||'{}');if(v&&typeof v==='object'&&!Array.isArray(v))Object.assign(meta,v)}catch{}
}
function saveMeta(){if(!scope||scope!==scopeId())return false;try{localStorage.setItem(scope,JSON.stringify(meta));return true}catch(e){api.app()?.show('Không lưu được phân loại: '+e.message);return false}}
function record(r){const v=meta[api.keyOf(r)];return v&&typeof v==='object'?v:{}}
function update(r,value){const k=api.keyOf(r),old=meta[k];meta[k]={...record(r),...value};if(saveMeta())return true;if(old===undefined)delete meta[k];else meta[k]=old;return false}
const values=r=>({symbol:r.khhdon,number:r.shdon,date:date(r),seller:r.nbten,mst:r.nbmst,type:type(r),net:money(r.tgtcthue),tax:money(r.tgtthue),total:money(r.tgtttbso),expense:record(r).expense||''});
function filter(list){ensureScope();return list.filter(r=>{const v=values(r);return Object.entries(filters).every(([k,q])=>!q||normalized(v[k]).includes(normalized(q)))})}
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
  if(k==='seller')wrap.append(inputFilter('seller','Tên'),inputFilter('mst','MST'));
  else if(!['index','menu'].includes(k)){
   const i=inputFilter(k,title);i.hidden=!filters[k];const toggle=btn('','at-ledger-link at-ledger-funnel',()=>{i.hidden=!i.hidden;if(!i.hidden)i.focus();else{i.value='';delete filters[k];api.refresh()}});toggle.setAttribute('aria-label','Bộ lọc '+title);wrap.append(toggle,i);
  }
  cell.append(wrap);search.append(cell);
 }
 head.append(titles,search);
 table.style.width=activeCols().reduce((n,[k,,w])=>n+(widths[k]||w),0)+'px';
}
function chip(text,color,handler,cls=''){const b=btn(text,'at-ledger-chip '+cls,handler);if(color)b.style.setProperty('--chip',color);return b}
function openExpense(r){ensureScope();dialogTarget={row:r,scope};const select=$('atLedgerExpenseSelect');select.value=record(r).expense||'';expenseText();$('atLedgerExpenseDialog').showModal()}
function expenseText(){const value=$('atLedgerExpenseSelect').value;$('atLedgerExpenseConfirm').textContent=value?'Gắn loại chi phí “'+value+'” cho 1 hóa đơn?':'Bỏ loại chi phí của hóa đơn?'}
function openTags(r){ensureScope();dialogTarget={row:r,scope};draftTags=(Array.isArray(record(r).tags)?record(r).tags:[]).filter(t=>tags.some(x=>x[0]===t));drawTags();$('atLedgerTagDialog').showModal()}
function drawTags(){
 const a=$('atLedgerCurrentTags'),b=$('atLedgerAvailableTags');a.replaceChildren();b.replaceChildren();
 if(!draftTags.length)a.append(element('span','Chưa gắn tag'));
 for(const name of draftTags){const t=tags.find(x=>x[0]===name);a.append(chip(name+' ×',t[1],()=>{draftTags=draftTags.filter(x=>x!==name);drawTags()}))}
 for(const [name,color] of tags)if(!draftTags.includes(name))b.append(chip(name,color,()=>{draftTags.push(name);drawTags()}));
}
function link(text,data,key,cls=''){const b=btn(text,'at-ledger-link '+cls);b.dataset[data]=key;return b}
async function xml(row,button){
 const a=api.app();if(!a||a.busy()||window.AutoTaxTier?.free_only)return;
 const requestScope=scopeId();button.disabled=true;
 try{
  const detail=await a.fetchDetail(row);if(!requestScope||requestScope!==scopeId())throw Error('Tài khoản hoặc MST đã thay đổi.');const file=Object.entries(detail?.files||{}).find(([name])=>/\.xml$/i.test(name));
  if(!file)throw Error('Chưa có XML gốc của hóa đơn này.');
  const filename=[row.nbmst,row.khhdon,row.shdon].map(x=>String(x||'').replace(/[^\w-]/g,'_')).join('_')+'.xml';
  await a.saveFile('xml/'+filename,file[1],'application/xml');
  a.show('Đã tải XML hóa đơn '+row.shdon,true);
 }catch(e){a.show('Không tải được XML: '+e.message)}finally{button.disabled=false}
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
  td(r.khhdon||'—','at-ledger-center').append(link('Tra cứu','issuerPopup',key,'at-ledger-lookup'));
  td(String(r.shdon||'—'),'at-ledger-center').append(link('Xem','previewPdf',key));
  td(date(r),'at-ledger-center');
  td((r.nbten||'—')+(r.nbmst?' ('+r.nbmst+')':''));
  const status=td(type(r),'at-ledger-center');const xb=btn('XML','at-ledger-link at-ledger-xml',()=>void xml(r,xb));status.append(xb);
  td(money(r.tgtcthue),'at-ledger-num');td(money(r.tgtthue),'at-ledger-num');
  const total=td(money(r.tgtttbso),'at-ledger-num');
  if(showTags){const bar=element('div',undefined,'at-ledger-tagbar');const selected=(Array.isArray(record(r).tags)?record(r).tags:[]).filter(t=>tags.some(x=>x[0]===t));if(selected.length){const first=tags.find(t=>t[0]===selected[0]);bar.append(chip(first[0],first[1],()=>openTags(r)));if(selected.length>1)bar.append(chip('+'+(selected.length-1),null,()=>openTags(r),'at-ledger-gray'))}else bar.append(chip('Gắn tag',null,()=>openTags(r),'at-ledger-gray'));total.append(bar)}
  if(showExpense)td(undefined,'at-ledger-center').append(chip(record(r).expense||'Chọn',null,()=>openExpense(r),'at-ledger-expense'));
  const menu=element('div',undefined,'at-ledger-row-menu'),summary=btn('⋮','at-ledger-more'),actions=element('div',undefined,'at-ledger-menu at-ledger-row-popover');summary.setAttribute('aria-label','Thao tác hóa đơn');
  actions.setAttribute('popover','auto');
  summary.addEventListener('click',()=>{if(actions.matches(':popover-open')){actions.hidePopover();return}actions.showPopover();const rect=summary.getBoundingClientRect(),w=actions.offsetWidth,h=actions.offsetHeight;actions.style.left=Math.max(4,Math.min(innerWidth-w-4,rect.right-w))+'px';actions.style.top=Math.max(4,Math.min(innerHeight-h-4,rect.bottom+4))+'px'});
  actions.addEventListener('click',e=>{if(e.target.closest('button')&&actions.matches(':popover-open'))actions.hidePopover()});
  actions.append(link('Chi tiết','detail',key),link('Xem PDF','previewPdf',key),link('Tính hợp lệ','audit',key),link('PDF gốc','issuerPopup',key));
  const imported=element('input');imported.type='checkbox';imported.className='invoice-imported';imported.dataset.imported=ctx.importedKey(r);imported.checked=ctx.imported.has(imported.dataset.imported);const label=element('label','Đã nhập ');label.append(imported);actions.append(label);menu.append(summary,actions);td().append(menu);body.append(tr);
 });
}
function reset(){filters={};for(const i of $('atLedgerHead').querySelectorAll('input[type=search]')){i.value='';if(i.parentElement.querySelector('.at-ledger-funnel'))i.hidden=true}ensureScope()}
function init(callbacks){
 api=callbacks;ensureScope();buildHeader();
 // Header nodes remain stable so existing WebResults sorting/selection listeners survive.
 const expenseCol=()=>{const existing=$('atLedgerCols').querySelector('[data-column="expense"]');if(!showExpense&&existing){const index=[...$('atLedgerCols').children].indexOf(existing);existing.remove();for(const tr of $('atLedgerHead').rows)tr.cells[index].remove();delete filters.expense}
 else if(showExpense&&!existing){const [k,title,w]=columns.find(x=>x[0]==='expense');const col=element('col');col.dataset.column=k;col.style.width=(widths[k]||w)+'px';$('atLedgerCols').insertBefore(col,$('atLedgerCols').lastElementChild);const th=element('th',title);resizeHandle(th,k,w);const tr=$('atLedgerHead').rows[0];tr.insertBefore(th,tr.lastElementChild);const f=element('th'),wrap=element('div',undefined,'at-ledger-filter');wrap.append(inputFilter(k,title));f.append(wrap);const row=$('atLedgerHead').rows[1];row.insertBefore(f,row.lastElementChild)}
 table.style.width=activeCols().reduce((n,[k,,w])=>n+(widths[k]||w),0)+'px';api.refresh()};
 $('atLedgerTagsToggle').addEventListener('change',e=>{showTags=e.target.checked;api.refresh()});
 $('atLedgerExpenseToggle').addEventListener('change',e=>{showExpense=e.target.checked;expenseCol()});
 const select=$('atLedgerExpenseSelect');for(const name of ['',...expenses]){const o=element('option',name||'Bỏ loại chi phí');o.value=name;select.append(o)}
 select.addEventListener('change',expenseText);
 $('atLedgerExpenseSave').addEventListener('click',()=>{if(dialogTarget?.scope===scopeId()&&update(dialogTarget.row,{expense:select.value})){$('atLedgerExpenseDialog').close();api.refresh()}});
 $('atLedgerTagSave').addEventListener('click',()=>{if(dialogTarget?.scope===scopeId()&&update(dialogTarget.row,{tags:[...draftTags]})){$('atLedgerTagDialog').close();api.refresh()}});
 for(const b of document.querySelectorAll('[data-ledger-close]'))b.addEventListener('click',()=>$(b.dataset.ledgerClose).close());
 $('atLedgerAudit').addEventListener('click',()=>{const selected=api.selected();if(selected.length!==1)return api.app()?.show('Chọn đúng 1 hóa đơn để kiểm tra tính hợp lệ.');$('atLedgerActions').open=false;window.WebAudit?.open(selected[0])});
 document.addEventListener('click',e=>{if(!$('atLedgerActions').contains(e.target))$('atLedgerActions').open=false});
}
window.AutoTaxInvoiceLedger={init,filter,render,reset};
})();
