/* Web result selection, invoice detail viewer and MISA/Tendoo stock import UI.
   Reads canonical invoice rows and source-detail engine from WebInvoiceApp.
   Does not alter server entitlements, quota charging, or raw invoice files. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const money=n=>Number(n||0).toLocaleString('vi-VN')+' ₫';
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0};
const app=()=>window.WebInvoiceApp;
const keyOf=r=>String(r.key||[r.kind,r.form,r.khhdon,r.shdon,r.nbmst,r.nmmst].join('|'));
const IMPORTED_STORE='autotax_imported_invoices_v122';
const importedKey=r=>[r.kind||'',r.form||'',String(r.nbmst||'').replace(/\\D/g,''),String(r.nmmst||'').replace(/\\D/g,''),r.khhdon||'',String(r.shdon||''),String(r.tdlap||r.nlap||'').slice(0,10)].join('|');
const loadImported=()=>{try{const raw=JSON.parse(localStorage.getItem(IMPORTED_STORE)||'[]');return new Set(Array.isArray(raw)?raw.filter(x=>typeof x==='string').slice(-5000):[])}catch{return new Set()}};
const imported=loadImported();
function persistImported(){
 try{
  const items=[...imported];
  if(items.length>5000)items.splice(0,items.length-5000);
  localStorage.setItem(IMPORTED_STORE,JSON.stringify(items));
 }catch{}
}
const isActive=r=>![4,6].includes(Number(r.tthai));
// Compare invoice calendar dates, not Date.parse timestamps: local dd/mm/yyyy
// and ISO timestamps must yield the same inclusive range on mobile and desktop.
let dataset=[],checked=new Set(),visible=[],catalog=[],skuLinks={},pendingSku={},catalogKey='';
let dateSortAsc=false,visibleKind='all';
const RESULT_PAGE_SIZES=new Set([10,20,30]);
let resultPageSize=10;
let currentResultPage=1;
let stockPlatform='tendoo',mappingReady=false,catalogRestoreSeq=0,catalogFilename='',catalogMst='',activeMst='';
let stagedCatalog=null,mismatchCheckSeq=0,mismatchCheckTimer=null,mstChangeTimer=null;
const currentMst=()=>String($('mstFree')?$('mstFree').value:(app()?.getMst?.()||'')).replace(/\D/g,'');
const validMst=mst=>/^(?:\d{10}|\d{12}|\d{13})$/.test(mst);
function skuFeedback(message='',error=false){
 const node=$('stockSkuFeedback');node.textContent=message;node.hidden=!message;
 node.classList.toggle('error',!!error);
}
function updateSkuDialog(){
 const user=app()?.getAccount?.()?.id,mst=currentMst();
 const platform=stockPlatform==='misa'?'MISA':'Tendoo';
 const has=!!catalogFilename&&catalogMst===mst;
 const label=has?'Tài khoản này đã tải lên SKU':'Tài khoản này chưa tải lên SKU';
 $('stockSkuState').textContent=label+' · '+platform+' · MST '+(validMst(mst)?mst:'chưa chọn');
 const pending=stagedCatalog;
 $('stockSkuSelected').hidden=!pending;
 if(pending)$('stockSkuSelected').textContent='File mới: '+pending.file.name+' · '+pending.items.length+' mã hàng (bấm Lưu cấu hình để ghi đè)';
 $('stockSkuSave').disabled=!user||!validMst(mst)||!pending;
 $('stockSkuChoose').disabled=!user||!validMst(mst);
}
function openSkuConfig(){
 if(window.AutoTaxRequirePaid?.()===false)return;
 updateSkuDialog();skuFeedback();
 const dialog=$('stockSkuDialog');if(!dialog.open)dialog.showModal();
}
const cache=()=>window.AutoTaxWebStockCache;
const stockStatus=(text,error=false)=>{
 const el=$('stockStatus');el.textContent=text;el.classList.toggle('is-error',!!error);el.style.removeProperty('color');
};
const normalSku=product=>window.TendooImport.normalize(product.name);
let lastStats=null;
const alertPref='autotax_web_disable_k_popup_v1';
let committedStock='',committedIndustry='commerce',restoreOpeningStock=()=>{};
function bothKindsChecked(){
 const all=[...document.querySelectorAll('input[name="kind"]:checked')].map(x=>x.value);
 return all.includes('purchase')&&all.includes('sold');
}
function syncOpeningStock(){
 const on=bothKindsChecked(),wrap=$('openingStockControl');
 if(wrap.tagName!=='DIALOG'){wrap.hidden=!on;if(!on){$('openingStockEditor').hidden=true;$('openingStockToggle').setAttribute('aria-expanded','false')}}
 const first=$('fromDate').value;
 if(first&&/^\d{4}-\d{2}-\d{2}$/.test(first)){
  const [year,month,day]=first.split('-');
  $('openingStockHint').textContent='Gợi ý: nhập giá trị hàng còn tồn tại ngày '+day+'/'+month+'/'+year+
   ', tức ngày bắt đầu lấy hóa đơn.';
 }
}

const getPopupDisabled=()=>{try{return localStorage.getItem(alertPref)==='1'}catch{return false}};
const setPopupDisabled=value=>{try{localStorage.setItem(alertPref,value?'1':'0')}catch{}};
// The tax service may return ISO timestamps OR Vietnamese dd/mm/yyyy dates.
// Date.parse("06/11/2026") assumes MM/DD in Chrome and sorts November incorrectly.
const issueDay=row=>app()?.getIssueDay?.(row)||'';
const issueTime=row=>{const day=issueDay(row);return day?Date.parse(day+'T00:00:00Z'):Number.MAX_SAFE_INTEGER;};
const displayIssueDay=row=>{const day=issueDay(row);return day?day.split('-').reverse().join('/'):'—';};
function sortInvoiceRows(rows){
 return rows.map((row,index)=>({row,index,time:issueTime(row)}))
  .sort((a,b)=>(+(a.time===Number.MAX_SAFE_INTEGER)-+(b.time===Number.MAX_SAFE_INTEGER))||
   (dateSortAsc?(a.time-b.time||a.index-b.index):(b.time-a.time||a.index-b.index)))
  .map(x=>x.row);
}
function updateDateSortHeader(){
 const btn=$('sortInvoiceDate');if(!btn)return;
 btn.textContent=(window.AutoTaxInvoiceLedger?'Ngày lập ':'Ngày phát hành ')+(dateSortAsc?'↑':'↓');
 btn.title=dateSortAsc?'Đang xếp ngày xa nhất → gần nhất. Bấm để đảo.':
  'Đang xếp ngày gần nhất → xa nhất. Bấm để đảo.';
 btn.setAttribute('aria-sort',dateSortAsc?'ascending':'descending');
}
function filterRows(){
 const kind=visibleKind;
 const list=dataset.filter(row=>kind==='all'||row.kind===kind);
 return sortInvoiceRows(window.AutoTaxInvoiceLedger?.filter(list)||list);
}
function syncRows(){const selected=dataset.filter(r=>checked.has(keyOf(r)));return selected.length?selected:dataset.slice();}
function setKind(kind){if(!['all','purchase','sold'].includes(kind))return;visibleKind=kind;if($('visibleKind'))$('visibleKind').value=kind;currentResultPage=1;renderVisible();}
function pickedRows(){
 const shown=filterRows();
 // Selection is preferred whenever the user ticked at least one currently visible invoice.
 const selected=shown.filter(r=>checked.has(keyOf(r)));
 return selected.length?selected:shown;
}
function exportSuffix(){
 const kind=visibleKind;
 const amount=pickedRows().length<filterRows().length?
  '_da_chon_'+pickedRows().length:'';
 return (kind==='all'?'':'_'+kind)+amount;
}
function updateScope(){
 const shown=filterRows(),selected=shown.filter(r=>checked.has(keyOf(r))).length;
 const page=visible.map(keyOf);
 const selectAll=$('selectAllInvoices');
 if(selectAll){
  selectAll.checked=!!page.length&&page.every(k=>checked.has(k));
  selectAll.indeterminate=!!page.length&&page.some(k=>checked.has(k))&&!page.every(k=>checked.has(k));
 }
 if($('selectionCount'))$('selectionCount').textContent='Đã tick '+selected+'/'+shown.length+
  ' · sẽ xuất '+pickedRows().length+' hóa đơn ('+
  (selected?'đã tick':'toàn bộ đang hiển thị')+')';
}
function totals(list){
 // Single pass avoids repeated filter/reduce over long invoice searches.
 let buy=0,sold=0,vat=0,excluded=0;
 for(const row of list){
  if(!isActive(row)){excluded++;continue}
  const payment=num(row.tgtttbso);
  vat+=num(row.tgtthue);
  if(row.kind==='purchase')buy+=payment;
  else if(row.kind==='sold')sold+=payment;
 }
 return {buy,sold,vat,excluded};
}
function kAlert(stats,allowPopup=true){
 lastStats=stats;
 if($('openingStockControl').tagName==='DIALOG'&&!$('openingStockControl').open)restoreOpeningStock();
 const ready=bothKindsChecked()&&!!app()?.searchedBothKinds?.();
 const modalStock=$('openingStockControl').tagName==='DIALOG';
 const k=window.AutoTaxPeriodK?.calculate(stats.buy,stats.sold,modalStock?committedStock:$('openingStockInput').value);
 const industry=modalStock?committedIndustry:$('kIndustry').value;
 const threshold=window.AutoTaxPeriodK?.threshold(industry)||2;
 const warn=ready&&window.AutoTaxPeriodK?.shouldWarn(k,industry);
 $('kRatio').textContent=ready&&k?.value!==null&&Number.isFinite(k?.value)?k.value.toFixed(2):'—';
 $('kRatio').classList.toggle('warning',!!warn);
 $('kRatioSource').textContent=!ready?'Chỉ hiện khi tra cả Mua vào và Bán ra.':
  k?.mode==='invalid'?'Giá trị tồn đầu kỳ không hợp lệ.':
  'K = Bán ra / (Mua vào + Tồn đầu kỳ)';
 if(warn&&allowPopup&&!getPopupDisabled()){
  const txt='Bán ra: '+money(k.sales)+'; Mua vào: '+money(k.purchase)+
   '; Tồn đầu: '+money(k.stock)+'; K = '+k.value.toFixed(2)+
   '. Ngưỡng tham khảo '+(industry==='production'?'sản xuất':'thương mại')+
   ': K ≥ '+threshold+'. Chỉ số tham khảo, không phải kết luận vi phạm thuế.';
  $('kWarningText').textContent=txt;
  const dialog=$('kWarningDialog');
  if(!dialog.open)dialog.showModal();
 }
}
function render(list,warnings=[],options={}){
 syncOpeningStock();
 dataset=Array.isArray(list)?list.slice():[];
 if(!options.preserve){checked.clear();currentResultPage=1}
 visible=[];
 if(!options.preserve){visibleKind='all';if($('visibleKind'))$('visibleKind').value='all';}
 $('results').hidden=false;
 // Selection mode is automatic: checked visible rows, otherwise all filtered rows.
 const st=totals(dataset);
 $('purchaseTotal').textContent=money(st.buy);
 $('totalVat').textContent=money(st.vat);
 $('salesTotal').textContent=money(st.sold);
 $('resultSummary').textContent='Tìm thấy '+dataset.length+' hóa đơn · mua vào '+
  dataset.filter(r=>r.kind==='purchase').length+' · bán ra '+
  dataset.filter(r=>r.kind==='sold').length+
  (st.excluded?' · '+st.excluded+' HĐ hủy/thay thế không cộng tiền':'')+
  (warnings.length?' · có cảnh báo nguồn dữ liệu':'');
 if(options.partial)$('resultSummary').textContent='Đang nhận kết quả: '+dataset.length+
   ' hóa đơn đã xác nhận quyền; danh sách chưa đầy đủ…';
 renderVisible();
 document.dispatchEvent(new CustomEvent('autotax-lite-results'));
 if(!window.AutoTaxLite)kAlert(st,!options.partial);
}
// Batch authorized result updates into one DOM render per animation frame.
// Canonical quota authorization still happens in the shared Web search engine.
let pendingInvoiceRows=new Map(), pendingInvoiceFrame=0;
function cancelPendingInvoiceRender(){
 if(pendingInvoiceFrame)cancelAnimationFrame(pendingInvoiceFrame);
 pendingInvoiceFrame=0;pendingInvoiceRows.clear();
}
function append(batch){
 if(!Array.isArray(batch)||!batch.length)return;
 for(const row of batch)pendingInvoiceRows.set(keyOf(row),row);
 if(pendingInvoiceFrame)return;
 pendingInvoiceFrame=requestAnimationFrame(()=>{
  pendingInvoiceFrame=0;
  if(!pendingInvoiceRows.size)return;
  const merged=new Map(dataset.map(row=>[keyOf(row),row]));
  for(const [key,row] of pendingInvoiceRows)merged.set(key,row);
  pendingInvoiceRows.clear();
  render([...merged.values()],[],{preserve:true,partial:true});
 });
}
function finish(list,warnings=[]){
 cancelPendingInvoiceRender();
 // Do not lose the checked rows while the next pages were arriving.
 const allowed=new Set((list||[]).map(keyOf));
 for(const key of checked)if(!allowed.has(key))checked.delete(key);
 render(list,warnings,{preserve:true});
 if(!window.AutoTaxLite)scheduleMismatchCheck();
}
function resetForSearch(){
 cancelPendingInvoiceRender();
 dataset=[];visible=[];checked.clear();currentResultPage=1;lastStats=null;
 ++mismatchCheckSeq;clearTimeout(mismatchCheckTimer);$('stockMapBtn').hidden=true;(()=>{const b=$('stockCreateProductsBtn');if(b)b.hidden=true})();
 visibleKind='all';if($('visibleKind'))$('visibleKind').value='all';
 $('results').hidden=true;
 window.AutoTaxInvoiceLedger?.reset();
}
function renderVisible(){
 const filtered=filterRows(),totalPages=Math.max(1,Math.ceil(filtered.length/resultPageSize));
 currentResultPage=Math.max(1,Math.min(totalPages,currentResultPage));
 visible=filtered.slice((currentResultPage-1)*resultPageSize,currentResultPage*resultPageSize);
 // Keep seller names within three lines; widen only that column and allow
 // horizontal table scrolling rather than hiding long company names.
 if(!window.AutoTaxInvoiceLedger){
 const longest=visible.reduce((m,r)=>Math.max(m,String(r.nbten||r.nbmst||'').length),0);
 const sellerWidth=Math.max(290,Math.ceil(longest*9.2/2.7)+25);
 $('results')?.style.setProperty('--at-seller-col-width',sellerWidth+'px');
 }
 const prev=$('resultPagePrev'),next=$('resultPageNext'),label=$('resultPageInfo');
 if(prev)prev.disabled=currentResultPage<=1;
 if(next)next.disabled=currentResultPage>=totalPages;
 if(label)label.textContent='Trang '+currentResultPage+'/'+totalPages+' · '+filtered.length+' hóa đơn';
 const body=$('resultRows');body.replaceChildren();
 if(window.AutoTaxInvoiceLedger){
  window.AutoTaxInvoiceLedger.render(visible,{keyOf,checked,imported,importedKey,offset:(currentResultPage-1)*resultPageSize});
  updateScope();return;
 }
 if(!visible.length){
  const tr=document.createElement('tr'),td=document.createElement('td');
  td.colSpan=9;td.textContent='Không có hóa đơn trong bộ lọc hiển thị.';
  tr.append(td);body.append(tr);
 }
 for(const r of visible){
  const tr=document.createElement('tr');tr.dataset.key=keyOf(r);
  const choice=document.createElement('td'),checkbox=document.createElement('input');
  checkbox.type='checkbox';checkbox.className='invoice-select';
  checkbox.dataset.key=keyOf(r);checkbox.checked=checked.has(keyOf(r));
  checkbox.setAttribute('aria-label','Chọn hóa đơn '+(r.shdon||''));
  choice.append(checkbox);tr.append(choice);
  const partner=r.nbten||r.nbmst||'—'; // This column is explicitly the seller, including outbound invoices.
  const d=displayIssueDay(r);
  const values=[r.kind==='purchase'?'Mua vào':'Bán ra',d,
   [r.khhdon,r.shdon].filter(Boolean).join(' / '),partner||'—',
   money(r.tgtttbso),window.HDDT?.TTHAI?.[r.tthai]||'—'];
  values.forEach((value,i)=>{
   const td=document.createElement('td');
   if(i===3){td.className='autotax-partner-cell';const label=document.createElement('span');label.className='autotax-seller-text';label.textContent=value;label.title=value;td.append(label)}
   else td.textContent=value;
   if(i===4)td.className='money';tr.append(td);
  });
  const importedCell=document.createElement('td'),importedBox=document.createElement('input');
  importedBox.type='checkbox';importedBox.className='invoice-imported';
  importedBox.dataset.imported=importedKey(r);importedBox.checked=imported.has(importedBox.dataset.imported);
  importedBox.setAttribute('aria-label','Đánh dấu đã nhập hóa đơn '+(r.shdon||''));
  importedCell.className='invoice-imported-cell';importedCell.append(importedBox);
  tr.append(importedCell);
  const action=document.createElement('td'),actionGroup=document.createElement('div');
  actionGroup.className='invoice-row-actions';
  const button=document.createElement('button');button.type='button';
  button.className='table-detail-btn';button.dataset.detail=keyOf(r);
  button.textContent='Chi tiết';actionGroup.append(button);
  const preview=document.createElement('button');preview.type='button';
  preview.className='table-detail-btn table-pdf-preview-btn';preview.dataset.previewPdf=keyOf(r);
  preview.textContent='Xem PDF';actionGroup.append(preview);
  const audit=document.createElement('button');audit.type='button';
  audit.className='table-detail-btn table-audit-btn';audit.dataset.audit=keyOf(r);
  audit.textContent='Tính hợp lệ';actionGroup.append(audit);
  const issuer=document.createElement('button');issuer.type='button';
  issuer.className='table-detail-btn table-issuer-btn';
  issuer.dataset.issuerPopup=keyOf(r);issuer.textContent='PDF Gốc';actionGroup.append(issuer);
  action.append(actionGroup);tr.append(action);body.append(tr);
 }
 // All filtered rows remain available for ZIP/Excel export; only visible DOM is paged.
 updateScope();
}
function appendCells(row,values){
 for(const [i,v] of values.entries()){
  const td=document.createElement('td');td.textContent=String(v??'—');
  if(i>=7)td.className='money';row.append(td);
 }
}
function lineAmount(line){
 const pretax=line.thtien!==null&&line.thtien!==undefined?num(line.thtien):num(line.sl)*num(line.dgia);
 const stated=line.tthue===null||line.tthue===undefined?null:num(line.tthue);
 // Avoid guessing tax when the official line has no rate or the rate is nonstandard.
 const match=/(\d+(?:[.,]\d+)?)\s*%/.exec(String(line.tsuat||''));
 const inferred=match?Math.round(pretax*Number(match[1].replace(',','.'))/100):0;
 const tax=stated===null?inferred:stated;
 return {pretax,total:pretax+tax};
}
async function showDetail(row){
 const dlg=$('invoiceDetailDialog'),body=$('detailRows');
 body.replaceChildren();
 $('invoiceDetailTitle').textContent='Chi tiết hóa đơn '+String(row?.shdon||'');
 $('invoiceDetailMeta').textContent=[row?.khhdon,row?.tdlap,row?.nbmst].filter(Boolean).join(' · ');
 $('invoiceDetailStatus').textContent='Đang tải chi tiết từ cổng Thuế…';
 $('detailTax').textContent='—';$('detailTotal').textContent='—';
 if(!dlg.open)dlg.showModal();
 try{
  const detail=await app().fetchDetail(row);
  if(!dlg.open)return;
  const source=detail.head||{};
  const lookup=source.lookup||{},meta=$('invoiceDetailMeta');
  if(lookup.code)meta.append(' · Mã tra cứu: '+String(lookup.code));
  if(lookup.secretCode&&lookup.secretCode!==lookup.code)
   meta.append(' · Mã bảo mật: '+String(lookup.secretCode));
  if(lookup.link){
   try{
    const url=new URL(lookup.link);
    if(url.protocol==='https:'){
     const a=document.createElement('a');
     a.textContent='Mở link tra cứu nhà phát hành';
     a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';
     meta.append(' · ',a);
    }
   }catch{}
  }
  const sellerMst=String(source.nbmst||row.nbmst||'');
  const sellerName=source.nbten||row.nbten||'';
  const lines=(detail.lines||[]);
  for(const [i,line] of lines.entries()){
   const tr=document.createElement('tr'),m=lineAmount(line);
   appendCells(tr,[i+1,sellerMst,sellerName,line.ma||'—',line.ten||'—',
    line.dvt||'—',line.tsuat||'—',money(m.pretax),money(m.total)]);body.append(tr);
  }
  if(!lines.length){
   const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=9;
   td.textContent='Cổng Thuế chưa cung cấp dòng hàng hóa cho hóa đơn này.';tr.append(td);body.append(tr);
  }
  $('detailTax').textContent=money(source.tgtthue??row.tgtthue);
  $('detailTotal').textContent=money(source.tgtttbso??row.tgtttbso);
  $('invoiceDetailStatus').textContent='Đã đọc '+lines.length+' dòng hàng. Tổng tiền lấy từ dữ liệu hóa đơn, có thể bao gồm giảm giá hoặc phí ngoài dòng hàng.';
 }catch(e){$('invoiceDetailStatus').textContent='Không thể tải chi tiết: '+(e.message||e)}
}
function mappingStorageKey(){
 const user=app()?.getAccount?.()?.id||'anonymous';
 return 'autotax_web_sku_alias_v3_'+user+'_'+stockPlatform+'_'+currentMst();
}
function fingerprint(items){
 let h=2166136261;
 for(const p of items){
  const text=p.sku+'|'+p.name+'\n';
  for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619)>>>0;
 }
 return stockPlatform+'-'+currentMst()+'-catalog-'+items.length+'-'+h.toString(16);
}
async function loadLinks(){
 skuLinks={};if(!catalog.length)return;
 const available=new Set(catalog.map(p=>p.sku));
 try{
  const value=JSON.parse(localStorage.getItem(mappingStorageKey())||'{}');
  skuLinks=Object.fromEntries(Object.entries(value).filter(([,sku])=>available.has(sku)));
  // One-time migration from the old catalog-fingerprint-scoped local map.
  const legacy='autotax_web_sku_map_v2_'+(app()?.getAccount?.()?.id||'anonymous')+'_'+stockPlatform+'_'+catalogKey;
  const old=JSON.parse(localStorage.getItem(legacy)||'{}');
  for(const [key,sku] of Object.entries(old||{}))if(available.has(sku)&&!skuLinks[key])skuLinks[key]=sku;
  localStorage.setItem(mappingStorageKey(),JSON.stringify(skuLinks));
 }catch{}

}
async function saveLinks(){
 try{localStorage.setItem(mappingStorageKey(),JSON.stringify(skuLinks))}catch{}

}
async function allocateSpnCodes(entries){
 const list=(entries||[]).map(x=>({...x}));
 const need=list.filter(x=>!String(x.code||'').trim()).length;
 if(!need)return list;
 const userId=app()?.getAccount?.()?.id||'anonymous',mst=currentMst();
 const localKey='autotax_spn_counter_v123a_'+userId+'_'+mst;
 let start=1;
 try{start=Math.max(1,Number(localStorage.getItem(localKey)||1)||1)}catch{}
 let next=start;
 for(const item of list){
  if(!String(item.code||'').trim())item.code='SPN'+String(next++).padStart(4,'0');
 }
 try{localStorage.setItem(localKey,String(next))}catch{}
 return list;
}
async function commitCatalogFile(file,prepared){
 const user=app()?.getAccount?.()?.id;
 const platform=stockPlatform,mst=currentMst();
 if(!user)throw Error('Đăng nhập AutoTax trước khi lưu danh mục.');
 if(!validMst(mst))throw Error('Vui lòng chọn MST hồ sơ (10, 12 hoặc 13 số) trước khi lưu SKU.');
 const items=prepared||await window.TendooImport.catalog(file,platform);
 if(user!==app()?.getAccount?.()?.id||platform!==stockPlatform||mst!==currentMst())
  throw Error('Tài khoản, MST hoặc phần mềm đã thay đổi. Vui lòng chọn file lại.');
 // One encrypted slot per user/software. A new file replaces the old catalog atomically.
 const payload=cache().makePayload(file.name,items,mst);
 await cache().saveLocal(user,platform,payload);
 catalog=items;catalogMst=mst;catalogFilename=payload.filename;catalogKey=fingerprint(items);
 skuLinks={};mappingReady=false;
 await loadLinks();
 stagedCatalog=null;
 updateSkuDialog();scheduleMismatchCheck();
 return {count:items.length};
}
async function restoreCatalog(){
 const seq=++catalogRestoreSeq,user=app()?.getAccount?.()?.id,platform=stockPlatform,mst=currentMst();
 catalog=[];catalogKey='';catalogMst='';skuLinks={};mappingReady=false;catalogFilename='';
 scheduleMismatchCheck();
 updateSkuDialog();
 if(!user||!validMst(mst)){
  stockStatus(!user?'Hãy đăng nhập AutoTax trước khi quản lý SKU.':'Nhập MST hợp lệ để tải danh mục SKU theo hồ sơ.');
  return;
 }
 const result=await cache().restore(user,platform,null,mst);
 if(seq!==catalogRestoreSeq||user!==app()?.getAccount?.()?.id||platform!==stockPlatform||mst!==currentMst())return;
 if(result.catalog){
  catalog=result.catalog.products;catalogMst=mst;catalogFilename=result.catalog.filename||'';
  catalogKey=fingerprint(catalog);
  await loadLinks();
  stockStatus('Đã khôi phục '+catalog.length+' SKU cho MST '+mst+' từ bộ nhớ mã hóa cục bộ'+
   (result.warning?'; '+result.warning:''));
 }else{
  stockStatus('MST '+mst+' chưa có mẫu SKU '+platform.toUpperCase()+'. File mới sẽ thay thế file cũ của phần mềm này trên tài khoản.');
 }
 updateSkuDialog();scheduleMismatchCheck();
}
async function loadCatalog(event){
 const file=event.target.files?.[0];
 event.target.value='';
 if(!file)return;
 const user=app()?.getAccount?.()?.id,mst=currentMst(),platform=stockPlatform;
 skuFeedback('Đang kiểm tra cấu trúc file SKU…');
 try{
  if(!user||!validMst(mst))throw Error('Đăng nhập và chọn hồ sơ MST trước khi cập nhật.');
  const items=await window.TendooImport.catalog(file,platform);
  if(user!==app()?.getAccount?.()?.id||platform!==stockPlatform||mst!==currentMst())
   throw Error('Đã đổi tài khoản, MST hoặc phần mềm. Hãy chọn file lại.');
  stagedCatalog={file,items,user,mst,platform};
  skuFeedback('Đã đọc '+items.length+' mã. Nhấn Lưu cấu hình để ghi đè file cũ.');
 }catch(error){stagedCatalog=null;skuFeedback(error.message||String(error),true)}
 updateSkuDialog();
}
function updateStock(){
 if(window.AutoTaxTier?.free_only===true)return;
 stockPlatform=$('stockPlatform').value;
 if($('stockTendooImportBtn'))$('stockTendooImportBtn').hidden=stockPlatform!=='tendoo';
 activeMst=currentMst();
 $('warehouseWrap').hidden=stockPlatform!=='misa';
 $('stockDocWrap').hidden=stockPlatform!=='misa';
 stagedCatalog=null;
 $('stockCatalog').value='';
 stockStatus('Đang tải danh mục đã lưu '+stockPlatform.toUpperCase()+'…');
 void restoreCatalog().catch(error=>{stockStatus('Chưa khôi phục được SKU: '+error.message,true);updateSkuDialog()});
}
function scheduleMismatchCheck(){
 const id=++mismatchCheckSeq;
 clearTimeout(mismatchCheckTimer);
 $('stockMapBtn').hidden=true;(()=>{const b=$('stockCreateProductsBtn');if(b)b.hidden=true})();
 if(!catalog.length||!validMst(currentMst())||!dataset.some(r=>r.kind==='purchase'))return;
 mismatchCheckTimer=setTimeout(()=>void detectMismatch(id,0),650);
}
async function detectMismatch(id,tries){
 if(id!==mismatchCheckSeq||!catalog.length||!validMst(currentMst()))return;
 if(app()?.busy()){
  if(tries<8)mismatchCheckTimer=setTimeout(()=>void detectMismatch(id,tries+1),1000);
  return;
 }
 const user=app()?.getAccount?.()?.id,mst=currentMst(),platform=stockPlatform,key=catalogKey;
 if(!user||catalogMst!==mst)return;
 const target=dataset.filter(r=>r.kind==='purchase');
 try{
  // Check asynchronously in small batches; stop when the first unmapped item is found.
  for(let index=0;index<target.length;index+=20){
   if(id!==mismatchCheckSeq||app()?.busy())return;
   const batch=target.slice(index,index+20);
   const detailMap=await app().loadDetails(batch);
   if(id!==mismatchCheckSeq||user!==app()?.getAccount?.()?.id||
      mst!==currentMst()||platform!==stockPlatform||key!==catalogKey)return;
   const missing=window.TendooImport.missing(batch,detailMap,catalog,skuLinks);
   if(missing.length){
    $('stockMapBtn').hidden=false;
    (()=>{const b=$('stockCreateProductsBtn');if(b)b.hidden=stockPlatform!=='tendoo'})();
    $('stockMapBtn').title='Có '+missing.length+' mặt hàng không khớp mã SKU trong các hóa đơn đã kiểm tra';
    (()=>{const b=$('stockCreateProductsBtn');if(b)b.title='Tải file tạo thêm sản phẩm Tendoo cho '+missing.length+' sản phẩm đang lệch/chưa có SKU'})();
    return;
   }
  }
  $('stockMapBtn').hidden=true;(()=>{const b=$('stockCreateProductsBtn');if(b)b.hidden=true})();
 }catch(error){
  console.warn('Không kiểm tra được lệch SKU:',error?.message||error);
 }
}
async function saveSkuConfig(){
 const selected=stagedCatalog;
 if(!selected)return skuFeedback('Hãy bấm Cập nhật file mới và chọn file trước.',true);
 const button=$('stockSkuSave');button.disabled=true;
 skuFeedback('Đang lưu danh mục được mã hóa…');
 try{
  if(selected.user!==app()?.getAccount?.()?.id||selected.platform!==stockPlatform||selected.mst!==currentMst())
   throw Error('Tài khoản, MST hoặc phần mềm đã thay đổi. Hãy chọn file lại.');
  const result=await commitCatalogFile(selected.file,selected.items);
  const message='Đã ghi đè file SKU cũ bằng '+result.count+' mã mới trong bộ nhớ mã hóa cục bộ.';
  skuFeedback(message);stockStatus(message);
 }catch(error){skuFeedback(error.message||String(error),true)}
 finally{updateSkuDialog()}
}
async function withPurchaseDetails(task){
 const target=pickedRows().filter(r=>r.kind==='purchase');
 if(!target.length)throw Error('Phạm vi xuất không có hóa đơn mua vào.');
 if(!catalog.length)throw Error('Chưa tải danh mục sản phẩm Tendoo/MISA.');
 if(app().busy())throw Error('Đang chạy tác vụ khác. Vui lòng thử sau.');
 app().startTask();
 try{
  const detailMap=await app().loadDetails(target);
  if(!detailMap.size)throw Error('Không tải được chi tiết hàng hóa của hóa đơn mua vào.');
  return await task(target,detailMap);
 }finally{app().busyState(false)}
}
function renderMappings(missing){
 const box=$('skuMapList');box.replaceChildren();pendingSku={...skuLinks};
 if(!missing.length){
  const p=document.createElement('p');p.textContent='Các sản phẩm trong phạm vi đã khớp với danh mục. Bạn có thể xuất phiếu.';box.append(p);
 }
 for(const entry of missing){
  const holder=document.createElement('section');holder.className='stock-map-entry';
  const title=document.createElement('strong');title.textContent=entry.name;
  const search=document.createElement('input');search.type='search';search.placeholder='Tìm tên hàng hoặc SKU…';
  search.setAttribute('aria-label','Tìm mã sản phẩm thay thế cho '+entry.name);
  const label=document.createElement('small');label.className='stock-map-selected';
  const options=document.createElement('div');options.className='stock-map-options';
  const describe=()=>{
   const match=catalog.find(p=>p.sku===pendingSku[entry.key]);
   label.textContent=match?'Đã chọn '+match.name+' ('+match.sku+')':'Chưa liên kết — sẽ ghi THIẾU MÃ';
  };
  const draw=q=>{
   options.replaceChildren();
   const matches=window.TendooImport.searchCatalog(catalog,q,10);
   for(const item of matches){
    const btn=document.createElement('button');btn.type='button';
    const text=document.createElement('span');text.textContent=item.name;
    const meta=document.createElement('small');meta.textContent='SKU: '+item.sku+(item.unit?' · '+item.unit:'');
    btn.append(text,meta);
    btn.addEventListener('click',()=>{
     pendingSku[entry.key]=item.sku;search.value=item.name+' · '+item.sku;
     describe();options.replaceChildren();
    });
    options.append(btn);
   }
  };
  search.addEventListener('input',()=>{delete pendingSku[entry.key];describe();draw(search.value)});
  search.addEventListener('focus',()=>draw(search.value));
  holder.append(title,search,label,options);box.append(holder);describe();
 }
}
async function openMapping(){
 if(window.AutoTaxRequirePaid?.()===false)return;
 try{
  stockStatus('Đang đọc chi tiết để xác định các SKU thiếu…');
  await withPurchaseDetails(async(target,detailMap)=>{
   const missing=window.TendooImport.missing(target,detailMap,catalog,skuLinks);
   if(!missing.length){$('stockMapBtn').hidden=true;stockStatus('Tất cả SKU đã khớp mã hàng.');return;}
   renderMappings(missing);
   $('skuMapDialog').showModal();
   stockStatus('Cần liên kết '+missing.length+' tên sản phẩm; chưa khớp có thể bỏ qua.');
  });
 }catch(e){stockStatus(e.message,true)}
}
async function createMissingProductsFile(){
 if(window.AutoTaxRequirePaid?.()===false)return;
 try{
  if(stockPlatform!=='tendoo')throw Error('Tạo thêm sản phẩm hiện dùng mẫu Tendoo.');
  await window.AutoTaxHeavy?.ensureExport('excel');
  await withPurchaseDetails(async(target,detailMap)=>{
   const missing=window.TendooImport.missing(target,detailMap,catalog,skuLinks);
   if(!missing.length)throw Error('Không còn sản phẩm lệch mã để tạo.');
   const prepared=await allocateSpnCodes(missing);
   const bytes=window.TendooImport.makeProductCreationFile(prepared);
   await app().saveFile('Tao_Them_SP_Tendoo.xlsx',bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
   stockStatus('Đã tạo file Tendoo cho '+prepared.length+' sản phẩm; mã trống được cấp SPN theo bộ đếm liên tục.');
  });
 }catch(error){stockStatus('Không tạo được file sản phẩm: '+(error.message||error),true)}
}
async function persistMappings(){
 const known=new Set(catalog.map(p=>p.sku));
 for(const [k,sku] of Object.entries(pendingSku))
  if(k&&sku&&known.has(sku))skuLinks[k]=sku;
 await saveLinks();
 stockStatus('Đã đồng bộ '+Object.keys(skuLinks).length+' liên kết SKU với tài khoản AutoTax.');
 scheduleMismatchCheck();
}
async function exportStock(single=false){
 if(window.AutoTaxRequirePaid?.()===false)return;
 try{
  await window.AutoTaxHeavy?.ensureExport('stock');
  if(!globalThis.Xlsx?.buildXlsx)throw Error('Bộ tạo Excel chưa tải được.');
  if(!single&& !window.AutoTaxZipExport)throw Error('Bộ ZIP chưa tải được.');
  if(stockPlatform==='misa'){
   if(!$('stockWarehouse').value.trim())throw Error('Nhập mã kho MISA.');
   window.TendooImport.nextDocumentNumber($('stockLastDoc').value.trim(),1);
  }
  stockStatus('Đang tạo phiếu nhập kho theo phạm vi xuất…');
  const createFiles=()=>withPurchaseDetails(async(target,detailMap)=>{
   const tmpl=window.TendooImport.builtinTemplate(stockPlatform);
   const result=window.TendooImport.makePackage(target,detailMap,catalog,tmpl,skuLinks,
     {warehouse:$('stockWarehouse').value.trim(),lastDocNumber:$('stockLastDoc').value.trim()});
   const files=await window.Zip.readZip(result.zip);
   let count=0;
   for(const [name,data] of Object.entries(files)){
    if(!/\.xlsx$/i.test(name))continue;
    await app().saveFile('nhap_hang/'+name,data,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    count++;
   }
   if(!count)throw Error('Không có tệp nhập kho Excel trong kết quả.');
   stockStatus('Đã lưu riêng '+count+' phiếu vào nhap_hang/; '+result.missing+
     ' sản phẩm thiếu mã; '+result.skipped+' hóa đơn không đủ dòng chi tiết.');
  });
  if(single)await createFiles();
  else await window.AutoTaxZipExport.batch(createFiles,'NhapHang');
 }catch(e){stockStatus('Không xuất được: '+(e.message||e),true)}
}
// Web direct import candidate: local Chrome Add-on executes the verified
// Tendoo engine; Web only prepares the same XLSX and renders scoped progress.
const TENDOO_WEB_EXTENSION='mkiaplokedmdchiblhfgjgopbfnibhij';
const TENDOO_WEB_BLOCKED=new Set(['DRAFT_SAVED','IMPORT_COMPLETED','UPLOAD_PENDING','UPLOAD_PROCESSING','UPLOAD_UNCONFIRMED','COMMIT_PENDING','COMMIT_UNCONFIRMED','CANCEL_PENDING','CANCEL_UNCONFIRMED']);
let tendooWebScope=null,tendooWebReady=false,tendooWebActive=false;
const tendooWebCards=new Map();
function tendooWebCurrent(scope){
 return !!scope&&scope.userId===app()?.getAccount?.()?.id&&scope.mst===currentMst()&&stockPlatform==='tendoo';
}
function tendooWebSend(type,scope,extra={},timeout=15000){
 if(!tendooWebCurrent(scope))return Promise.reject(Error('Tài khoản hoặc hồ sơ MST đã thay đổi.'));
 const runtime=globalThis.chrome?.runtime;
 if(typeof runtime?.sendMessage!=='function')return Promise.reject(Error('Cần Chrome máy tính có Add-on AutoTax hỗ trợ nhập hàng từ Web.'));
 return new Promise((resolve,reject)=>{
  let settled=false;
  const done=(err,result)=>{if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve(result)};
  const timer=setTimeout(()=>done(Error('Chưa nhận được phản hồi Add-on; nếu đã gửi nhập hàng, hãy kiểm tra phiếu trước khi thử lại.')),timeout);
  try{runtime.sendMessage(TENDOO_WEB_EXTENSION,{...extra,type,userId:scope.userId,mst:scope.mst},result=>{
   if(runtime.lastError)return done(Error('Chưa kết nối được Add-on AutoTax tương thích trên Chrome này.'));
   if(!result?.ok)return done(Error(result?.error||'Add-on chưa hỗ trợ thao tác nhập hàng từ Web.'));
   done(null,result);
  })}catch(error){done(Error('Không kết nối được Add-on: '+String(error?.message||error).slice(0,120)))}
 });
}
function tendooWebStatus(text,stage='',error=false){
 const panel=$('stockTendooProgress');if(!panel)return;
 panel.textContent=String(text||'');panel.classList.toggle('is-error',!!error);
 const steps=[...$('stockTendooSteps').querySelectorAll('[data-stage]')],index=steps.findIndex(el=>el.dataset.stage===stage);
 steps.forEach((el,i)=>{el.classList.toggle('is-done',index>=0&&(i<index||stage==='done'));el.classList.toggle('is-current',i===index&&stage!=='done');});
}
function tendooWebButtons(){
 for(const card of tendooWebCards.values()){
  card.draft.disabled=tendooWebActive||!tendooWebReady||card.locked;
  card.complete.disabled=tendooWebActive||!tendooWebReady||card.locked;
  card.check.disabled=tendooWebActive;
 }
 for(const id of ['stockTendooClose','stockTendooCheck','stockTendooBind']){const el=$(id);if(el)el.disabled=tendooWebActive;}
}
function tendooWebOrderLink(receipt){
 if(receipt?.confirmed!==true||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(receipt.poId||''))||!String(receipt.poCode||'').trim()||String(receipt.poCode).length>64)return '';
 const url=new URL('https://seller-v3.tendoo.vn/goods/inventory/import-book');
 url.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',id:receipt.poId,po_code:receipt.poCode}).toString();
 return url.href;
}
function tendooWebReceipt(card,receipt,running=false){
 if(running){card.locked=true;card.status.textContent='Phiếu đang được xử lý. Không gửi lại.';return true;}
 if(!receipt||!TENDOO_WEB_BLOCKED.has(receipt.state)){card.locked=false;card.open.hidden=true;return false;}
 card.locked=true;const url=tendooWebOrderLink(receipt);
 card.status.textContent=url?(receipt.state==='IMPORT_COMPLETED'?'Đã nhập hàng: ':'Đã lưu nháp: ')+receipt.poCode:'Phiếu trước chưa xác minh ('+receipt.state+'). Đã khóa nhập lại.';
 card.open.hidden=!url;if(url)card.open.href=url;
 if(url&&receipt.state==='IMPORT_COMPLETED'){imported.add(importedKey(card.row));persistImported();if(!$('results').hidden)renderVisible();}
 return true;
}
async function tendooWebCheckConnection(){
 const scope=tendooWebScope,el=$('stockTendooConnection');
 tendooWebReady=false;tendooWebButtons();
 $('stockTendooIdentity').hidden=true;
 try{
  const info=await tendooWebSend('autotax-tendoo-web-ping',scope);
  if(info.protocol!==1)throw Error('Add-on chưa hỗ trợ phiên bản kết nối nhập hàng này.');
  if(!info.allowed)throw Error(info.reason||'MST chưa có quyền TENDOO365.');
  if(!info.connected)throw Error('Hãy đăng nhập Tendoo trên Chrome này, mở thông tin cửa hàng rồi kiểm tra lại.');
  try{
   const verified=await tendooWebSend('autotax-tendoo-web-identity',scope,{},35000);
   if(!verified.verified)throw Error('Chưa xác minh được cửa hàng Tendoo.');
   if(!tendooWebCurrent(scope)||scope!==tendooWebScope)return;
   tendooWebReady=true;el.textContent='Đã xác minh quyền và cửa hàng Tendoo. Có thể chọn Lưu nháp hoặc Nhập hàng.';
  }catch(error){if(scope!==tendooWebScope)return;el.textContent=error.message;$('stockTendooIdentity').hidden=false;}
 }catch(error){if(scope===tendooWebScope)el.textContent=error.message;}
 finally{if(scope===tendooWebScope)tendooWebButtons()}
}
async function tendooWebBind(){
 const scope=tendooWebScope,name=$('stockTendooName').value.trim(),phone=$('stockTendooPhone').value.trim();
 if(!name||!phone){$('stockTendooConnection').textContent='Nhập tên và số điện thoại theo thông tin cửa hàng Tendoo.';return;}
 if(!confirm('Liên kết cửa hàng Tendoo hiện tại với hồ sơ MST này?'))return;
 $('stockTendooBind').disabled=true;
 try{
  const result=await tendooWebSend('autotax-tendoo-web-bind',scope,{name,phone},35000);
  if(!result.verified)throw Error('Chưa xác minh được tên và số điện thoại cửa hàng.');
  $('stockTendooPhone').value='';$('stockTendooName').value='';
  await tendooWebCheckConnection();
 }catch(error){$('stockTendooConnection').textContent=error.message}
 finally{tendooWebButtons()}
}
async function tendooWebCheckReceipt(card){
 const scope=tendooWebScope;
 try{const result=await tendooWebSend('autotax-tendoo-web-receipt',scope,{invoiceKey:card.row.key});
  if(!tendooWebReceipt(card,result.receipt,result.running))card.status.textContent='Chưa ghi nhận phiếu đang khóa trong Add-on. Kiểm tra SKU trước khi nhập.';
 }catch(error){card.locked=true;card.status.textContent=error.message}
 finally{tendooWebButtons()}
}
function tendooWebEncode(bytes){
 const chunks=[];for(let i=0;i<bytes.length;i+=32768)chunks.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
 return btoa(chunks.join(''));
}
async function tendooWebImport(card,mode){
 const scope=tendooWebScope,row=card.row;
 if(tendooWebActive||card.locked||!tendooWebReady||!tendooWebCurrent(scope)||window.AutoTaxRequirePaid?.()!==true)return;
 if(mode==='complete'&&!confirm('Nhập hàng sẽ tăng tồn kho và ghi thanh toán tiền mặt trên Tendoo. Tiếp tục với hóa đơn '+row.khhdon+'/'+row.shdon+'?'))return;
 tendooWebActive=true;tendooWebButtons();let sent=false;
 try{
  const prior=await tendooWebSend('autotax-tendoo-web-receipt',scope,{invoiceKey:row.key});
  if(tendooWebReceipt(card,prior.receipt,prior.running))return;
  if(!catalog.length||catalogMst!==scope.mst)throw Error('Chưa tải danh mục SKU đúng MST hiện tại.');
  if(app().busy())throw Error('Đang có tác vụ tra cứu khác. Vui lòng thử sau.');
  tendooWebStatus('Đang kiểm tra XML và liên kết SKU…','prepare');
  await window.AutoTaxHeavy.ensureExport('stock');
  app().startTask();let map;
  try{map=await app().loadDetails([row]);}finally{app().busyState(false)}
  if(!tendooWebCurrent(scope))throw Error('Hồ sơ đã đổi; chưa gửi nhập hàng.');
  const detail=map.get(row.key);
  if(!detail||!window.TendooImport.canImportInvoice(row,detail.lines,catalog,skuLinks))
   throw Error('Hóa đơn chưa liên kết đủ SKU. Hãy dùng chức năng liên kết sản phẩm trước.');
  const pkg=window.TendooImport.makePackage([row],map,catalog,window.TendooImport.builtinTemplate('tendoo'),skuLinks,{filesOnly:true});
  const entry=pkg.files?.find(file=>/\.xlsx$/i.test(file.name));
  if(pkg.count!==1||pkg.skipped||pkg.missing||!entry)throw Error('Chưa tạo được đúng một tệp nhập kho đủ SKU.');
  const bytes=entry.data instanceof Uint8Array?entry.data:new Uint8Array(entry.data);
  if(bytes.length>5*1024*1024)throw Error('Tệp nhập kho vượt giới hạn 5 MB.');
  const safe=v=>String(v||'').replace(/[^\p{L}\d_. -]/gu,'_').slice(0,38);
  const filename='Nhap_kho_'+[row.nbmst,row.khhdon,row.shdon].map(safe).join('_')+'.xlsx';
  card.status.textContent='Đang gửi yêu cầu nhập hàng…';sent=true;
  const start=await tendooWebSend('autotax-tendoo-web-start',scope,{
   invoiceKey:row.key,sellerMst:String(row.nbmst||'').replace(/\D/g,''),sellerName:String(row.nbten||''),
   invoiceNumber:String(row.shdon||''),invoiceSeries:String(row.khhdon||''),invoiceTotal:row.tgtttbso,
   filename,base64:tendooWebEncode(bytes),mode,confirmComplete:mode==='complete',openAfterSave:$('stockTendooOpenAfter').checked
  },35000);
  if(!start.started||!start.token)throw Error('Chưa xác nhận phiên nhập hàng.');
  let misses=0;const until=Date.now()+4*60*1000;
  while(Date.now()<until){
   let result;
   try{result=await tendooWebSend('autotax-tendoo-web-status',scope,{invoiceKey:row.key,token:start.token});misses=0;}
   catch(error){if(++misses>=3)throw error;await new Promise(resolve=>setTimeout(resolve,1200));continue;}
   tendooWebStatus(result.text,result.stage,result.error);card.status.textContent=result.text||'Đang xử lý…';
   if(result.terminal){
    if(result.receipt?.confirmed===true){tendooWebReceipt(card,result.receipt);return;}
    if(result.error){card.locked=true;throw Error(result.text||'Chưa xác nhận kết quả nhập hàng.');}
    throw Error('Chưa xác nhận phiếu nhập hàng.');
   }
   await new Promise(resolve=>setTimeout(resolve,1000));
  }
  throw Error('Quá thời gian chờ xác nhận phiếu. Kiểm tra phiếu cũ, không gửi lại tự động.');
 }catch(error){
  if(sent)card.locked=true;
  card.status.textContent=String(error?.message||error);tendooWebStatus(card.status.textContent,'',true);
 }finally{tendooWebActive=false;tendooWebButtons();}
}
function openTendooWebImport(){
 if(window.AutoTaxRequirePaid?.()!==true)return;
 if(stockPlatform!=='tendoo'){stockStatus('Nhập hàng trực tiếp hiện áp dụng Tendoo.',true);return;}
 if(tendooWebActive)return;
 const scope={userId:app()?.getAccount?.()?.id,mst:currentMst()};
 const rows=pickedRows().filter(row=>row.kind==='purchase'&&row.key);
 if(!scope.userId||!validMst(scope.mst)||!rows.length){stockStatus('Chọn hồ sơ MST và hóa đơn mua vào cần nhập.',true);return;}
 tendooWebScope=scope;tendooWebReady=false;tendooWebCards.clear();
 const box=$('stockTendooRows');box.replaceChildren();
 for(const row of rows){
  const holder=document.createElement('section');holder.className='at-tendoo-web-row';
  const heading=document.createElement('strong');heading.textContent=[row.khhdon,row.shdon,row.nbten].filter(Boolean).join(' · ');
  const status=document.createElement('p');status.textContent='Chọn Lưu nháp hoặc Nhập hàng để kiểm tra SKU và tạo phiếu.';
  const actions=document.createElement('div');actions.className='at-tendoo-web-actions';
  const button=(label)=>{const b=document.createElement('button');b.type='button';b.textContent=label;return b;};
  const draft=button('Lưu nháp'),complete=button('Nhập hàng'),check=button('Kiểm tra phiếu');
  const open=document.createElement('a');open.textContent='Mở đơn';open.target='_blank';open.rel='noopener noreferrer';open.hidden=true;
  const card={row,status,draft,complete,check,open,locked:false};tendooWebCards.set(row.key,card);
  draft.addEventListener('click',()=>void tendooWebImport(card,'draft'));complete.addEventListener('click',()=>void tendooWebImport(card,'complete'));
  check.addEventListener('click',()=>void tendooWebCheckReceipt(card));
  actions.append(draft,complete,check,open);holder.append(heading,status,actions);box.append(holder);
 }
 tendooWebStatus('Chưa bắt đầu nhập hàng.');$('stockTendooImportDialog').showModal();tendooWebButtons();void tendooWebCheckConnection();
}
function bindTendooWebImport(){
 const button=$('stockTendooImportBtn');if(!button)return;
 button.addEventListener('click',openTendooWebImport);
 $('stockTendooCheck').addEventListener('click',()=>void tendooWebCheckConnection());
 $('stockTendooBind').addEventListener('click',()=>void tendooWebBind());
 $('stockTendooClose').addEventListener('click',()=>{if(!tendooWebActive)$('stockTendooImportDialog').close()});
 $('stockTendooImportDialog').addEventListener('cancel',e=>{if(tendooWebActive)e.preventDefault()});
}
function bindOpeningStockDialog(){
 const dialog=$('openingStockControl'),toggle=$('openingStockToggle'),input=$('openingStockInput'),industry=$('kIndustry'),error=$('openingStockError');
 const key=()=>{const user=app()?.getAccount?.()?.id,mst=currentMst(),from=$('fromDate')?.value;return user&&validMst(mst)&&from?'autotax:opening-stock-v2:'+encodeURIComponent(user)+':'+mst+':'+from:''};
 let openedKey='';
 const restore=()=>{committedStock='';committedIndustry='commerce';const k=key();try{if(k){const saved=JSON.parse(localStorage.getItem(k)||'null');if(saved&&typeof saved.stock==='string')committedStock=saved.stock;if(saved?.industry==='production')committedIndustry='production'}}catch{}input.value=committedStock;industry.value=committedIndustry};
 const refresh=()=>{restore();syncOpeningStock();if(lastStats)kAlert(lastStats,false)};
 toggle.addEventListener('click',()=>{restore();syncOpeningStock();openedKey=key();error.hidden=true;toggle.setAttribute('aria-expanded','true');dialog.showModal()});
 $('openingStockCancel').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>{toggle.setAttribute('aria-expanded','false');restore()});
 const save=()=>{const k=key(),value=input.value.trim(),parsed=window.AutoTaxPeriodK?.parseStock(value);if(!k||k!==openedKey){error.textContent='Chọn hồ sơ MST và khoảng thời gian hợp lệ.';error.hidden=false;return}if(Number.isNaN(parsed)){error.textContent='Giá trị tồn kho phải là số không âm.';error.hidden=false;return}
  try{localStorage.setItem(k,JSON.stringify({stock:value,industry:industry.value}));committedStock=value;committedIndustry=industry.value;dialog.close();if(lastStats)kAlert(lastStats,false)}catch(e){error.textContent='Không lưu được giá trị tồn kho.';error.hidden=false}
 };
 $('openingStockSave').addEventListener('click',save);
 input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();save()}});
 restoreOpeningStock=restore;$('fromDate').addEventListener('change',refresh);$('mstFree')?.addEventListener('change',refresh);restore();
}
function init(){
 bindTendooWebImport();
 window.AutoTaxInvoiceLedger?.init({refresh:()=>{currentResultPage=1;renderVisible()},redraw:()=>{if(!$('results').hidden)renderVisible()},selected:()=>filterRows().filter(r=>checked.has(keyOf(r))),picked:pickedRows,keyOf,app,currentMst});
 $('resultRows').addEventListener('change',event=>{
  const importedBox=event.target.closest('input.invoice-imported');
  if(importedBox){
   if(importedBox.checked)imported.add(importedBox.dataset.imported);
   else imported.delete(importedBox.dataset.imported);
   persistImported();return;
  }
  const box=event.target.closest('input.invoice-select');if(!box)return;
  if(box.checked)checked.add(box.dataset.key);else checked.delete(box.dataset.key);
  updateScope();
 });
 $('resultRows').addEventListener('click',event=>{
  const button=event.target.closest('[data-detail]');if(!button)return;
  const row=dataset.find(r=>keyOf(r)===button.dataset.detail);
  if(row)void showDetail(row);
  return;
 });
 $('resultRows').addEventListener('click',event=>{
  const button=event.target.closest('[data-preview-pdf]');if(!button)return;
  const row=dataset.find(r=>keyOf(r)===button.dataset.previewPdf);
  if(row)void window.WebPdfPreview?.open(row);
 });
 $('resultRows').addEventListener('click',event=>{
  const button=event.target.closest('[data-audit]');if(!button)return;
  const row=dataset.find(r=>keyOf(r)===button.dataset.audit);
  if(row)void window.WebAudit?.open(row);
 });
 $('resultRows').addEventListener('click',event=>{
  const button=event.target.closest('[data-issuer-popup]');if(!button)return;
  event.preventDefault();
  event.stopPropagation(); // PDF Gốc must not bubble into invoice detail/preview handlers.
  const row=dataset.find(r=>keyOf(r)===button.dataset.issuerPopup);
  if(row)void window.IssuerPdf?.open(row,button);
 });
 const selectAll=$('selectAllInvoices');
 if(selectAll)selectAll.addEventListener('change',event=>{
  for(const row of visible){
   if(event.target.checked)checked.add(keyOf(row));else checked.delete(keyOf(row));
  }
  for(const node of document.querySelectorAll('input.invoice-select'))node.checked=event.target.checked;
  updateScope();
 });
 // No redundant export-scope selector: changes to filters/checkboxes update the export set.
 $('sortInvoiceDate')?.addEventListener('click',()=>{
  dateSortAsc=!dateSortAsc;currentResultPage=1;updateDateSortHeader();renderVisible();
 });
 updateDateSortHeader();
 $('visibleKind')?.addEventListener('change',event=>setKind(event.target.value));
 $('resyncInvoices')?.addEventListener('click',async()=>{
  if(app()?.busy()||window.AutoTaxRequirePaid?.()===false)return;
  const menu=$('atLedgerActions');if(menu)menu.open=false;
  try{await app().resyncInvoices(syncRows());}catch(error){app()?.show(error.message||String(error));}
 });
 document.addEventListener('autotax-invoice-detail-changed',()=>{if(!window.AutoTaxInvoiceLedger&&!$('results').hidden)renderVisible();});
 $('resultPageSize')?.addEventListener('change',event=>{
  const next=Number(event.target.value);
  resultPageSize=RESULT_PAGE_SIZES.has(next)?next:10;
  event.target.value=String(resultPageSize);
  currentResultPage=1;
  renderVisible();
 });
 $('resultPagePrev')?.addEventListener('click',()=>{currentResultPage--;renderVisible()});
 $('resultPageNext')?.addEventListener('click',()=>{currentResultPage++;renderVisible()});
 $('closeInvoiceDetail').addEventListener('click',()=>$('invoiceDetailDialog').close());
 $('closeSkuMap').addEventListener('click',()=>$('skuMapDialog').close());
 $('saveSkuMap').addEventListener('click',async()=>{
  try{await persistMappings();$('skuMapDialog').close()}
  catch(e){stockStatus(e.message,true)}
 });
 $('downloadMappedStock').addEventListener('click',async()=>{
  try{await persistMappings();$('skuMapDialog').close();await exportStock(false)}
  catch(e){stockStatus(e.message,true)}
 });
 $('downloadSingleMappedStock').addEventListener('click',async()=>{
  try{await persistMappings();$('skuMapDialog').close();await exportStock(true)}
  catch(e){stockStatus(e.message,true)}
 });
 $('stockSkuOpen').addEventListener('click',openSkuConfig);
 $('stockSkuChoose').addEventListener('click',()=>$('stockCatalog').click());
 $('stockCatalog').addEventListener('change',loadCatalog);
 $('stockSkuSave').addEventListener('click',()=>void saveSkuConfig());
 const closeSku=()=>{if($('stockSkuDialog').open)$('stockSkuDialog').close();stagedCatalog=null;skuFeedback();updateSkuDialog()};
 $('stockSkuClose').addEventListener('click',closeSku);
 $('stockSkuCloseTop').addEventListener('click',closeSku);
 $('stockCatalogUpdate').addEventListener('click',()=>$('stockCatalogReplacement').click());
 $('stockCatalogReplacement').addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  try{
   const result=await commitCatalogFile(file);
   stockStatus('Đã ghi đè danh mục mới: '+result.count+' SKU · cục bộ');
   if($('skuMapDialog').open){$('skuMapDialog').close();await openMapping()}
  }catch(error){stockStatus('Không cập nhật được: '+error.message,true)}
  finally{event.target.value=''}
 });
 document.addEventListener('autotax-web-user-ready',()=>{if(!window.AutoTaxLite)void updateStock()});
 $('stockPlatform').addEventListener('change',updateStock);
 const changedMst=()=>{
  if(window.AutoTaxLite)return;
  clearTimeout(mstChangeTimer);
  mstChangeTimer=setTimeout(()=>{
   const mst=currentMst();
   if(mst!==activeMst)updateStock();
  },250);
 };
 $('mstFree').addEventListener('input',changedMst);
 $('mst').addEventListener('change',changedMst);
 $('stockMapBtn').addEventListener('click',openMapping);
 $('stockCreateProductsBtn')?.addEventListener('click',()=>void createMissingProductsFile());
 $('stockCreateProductsDialogBtn')?.addEventListener('click',()=>void createMissingProductsFile());
 $('stockDownloadBtn').addEventListener('click',()=>void exportStock(false));
 $('stockSingleBtn').addEventListener('click',()=>void exportStock(true));
 syncOpeningStock();
 document.querySelectorAll('input[name="kind"]').forEach(el=>el.addEventListener('change',()=>{syncOpeningStock();if(lastStats&&!window.AutoTaxLite)kAlert(lastStats,false)}));
 if($('openingStockControl').tagName==='DIALOG'){
  bindOpeningStockDialog();
 }else{
 const stockSaveButton=$('openingStockSave');
 const stockDesktop=()=>window.matchMedia('(min-width:1024px) and (hover:hover) and (pointer:fine) and (display-mode:browser)').matches&&!window.AutoTaxLite;
 const stockStorageKey=()=>{
  const taxId=($('mstFree')?.value||$('mst')?.value||'').trim();
  const from=($('fromDate')?.value||'').trim();
  return taxId&&from?'autotax:opening-stock:'+encodeURIComponent(taxId)+':'+encodeURIComponent(from):null;
 };
 const restoreStock=()=>{
  const key=stockStorageKey();
  try{$('openingStockInput').value=key?(localStorage.getItem(key)||''):''}catch{$('openingStockInput').value=''}
 };
 const finishStockEdit=save=>{
  if(save){
   const key=stockStorageKey();
   try{if(key)localStorage.setItem(key,$('openingStockInput').value.trim())}catch{}
  }
  $('openingStockEditor').hidden=true;
  if(stockSaveButton)stockSaveButton.hidden=true;
  $('openingStockToggle').setAttribute('aria-expanded','false');
  if(stockDesktop()){
   const value=$('openingStockInput').value.trim();
   $('openingStockToggle').textContent=value?'Tồn đầu kỳ: '+value+' đ':'Nhập giá trị tồn kho đầu kỳ';
  }
  if(lastStats&&!window.AutoTaxLite)kAlert(lastStats,false);
 };
 restoreStock();
 $('fromDate').addEventListener('change',()=>{restoreStock();syncOpeningStock();if(lastStats&&!window.AutoTaxLite)kAlert(lastStats,false)});
 $('mstFree')?.addEventListener('change',()=>{restoreStock();finishStockEdit(false)});
 $('openingStockToggle').addEventListener('click',()=>{
  const input=$('openingStockEditor'),now=input.hidden;
  input.hidden=!now;
  $('openingStockToggle').setAttribute('aria-expanded',String(now));
  if(stockSaveButton)stockSaveButton.hidden=!now||!stockDesktop();
  if(now)$('openingStockInput').focus();
 });
 stockSaveButton?.addEventListener('click',()=>finishStockEdit(true));
 $('openingStockInput').addEventListener('keydown',event=>{
  if(event.key==='Enter'&&stockDesktop()&&!$('openingStockEditor').hidden){event.preventDefault();finishStockEdit(true)}
 });
 $('openingStockInput').addEventListener('input',()=>{if(lastStats&&!window.AutoTaxLite)kAlert(lastStats,false)});
 $('kIndustry').addEventListener('change',()=>{if(lastStats&&!window.AutoTaxLite)kAlert(lastStats,true)});
 }
  $('disableKPopup').checked=getPopupDisabled();
 $('closeKWarning').addEventListener('click',()=>{
  setPopupDisabled($('disableKPopup').checked);
  $('kWarningDialog').close();
 });
 if(!window.AutoTaxLite)updateStock();
}
window.WebResults={render,append,finish,resetForSearch,setKind,syncRows,exportRows:pickedRows,filteredRows:filterRows,exportSuffix,
 sortRows:rows=>sortInvoiceRows(Array.isArray(rows)?rows:[]),
 getDateSortAsc:()=>dateSortAsc,init};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();

/* 1.1.20a: construct the preview modal at startup; no template dependency. */
(()=>{
 const d=document.createElement('dialog');d.id='invoicePdfPreviewDialog';d.className='invoice-pdf-preview';
 d.setAttribute('aria-labelledby','invoicePdfPreviewTitle');
 const toolbar=document.createElement('div');toolbar.className='invoice-pdf-toolbar';
 const title=document.createElement('div');
 const heading=document.createElement('strong');heading.id='invoicePdfPreviewTitle';heading.textContent='Thông tin hóa đơn';
 const meta=document.createElement('small');meta.id='invoicePdfPreviewMeta';meta.textContent='Đây là bản dựng';
 title.append(heading,meta);toolbar.append(title);
 const actions=document.createElement('div');actions.className='invoice-pdf-buttons';
 const download=document.createElement('button');download.id='downloadInvoicePdfPreview';download.type='button';download.className='outline';download.disabled=true;download.textContent='↓ Tải PDF';
 const close=document.createElement('button');close.id='closeInvoicePdfPreview';close.type='button';close.className='outline';close.textContent='✕';close.setAttribute('aria-label','Đóng');
 actions.append(download,close);toolbar.append(actions);d.append(toolbar);
 const status=document.createElement('p');status.id='invoicePdfPreviewStatus';status.setAttribute('role','status');status.textContent='Đang dựng PDF…';d.append(status);
 const pages=document.createElement('div');pages.id='invoicePdfCanvasPages';pages.className='invoice-pdf-canvas-pages';pages.hidden=true;d.append(pages);
 const viewer=document.createElement('iframe');viewer.id='invoicePdfPreviewFrame';viewer.title='Thông tin hóa đơn PDF';viewer.referrerPolicy='no-referrer';viewer.hidden=true;d.append(viewer);
 document.body.append(d);
})();
