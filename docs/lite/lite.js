/* AutoTax Lite · read-only mobile presentation for the canonical Web invoice engine.
   Uses the same authenticated search, quota, encrypted vault and PDF preview.
   Never stores GDT passwords, session tokens, invoice contents or PDF bytes. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const takeKind=()=>[...document.querySelectorAll('input[name="kind"]:checked')].map(x=>x.value);
const keyPrefix='autotax_lite_recent_v1:';
const importedPrefix='autotax_lite_imported_v1:';
let owner='',page=1,pageSize=10,kind='purchase',visible=[],pending=0,lastSummary='',imported=new Set(),dateSortAsc=false;
let detailEpoch=0,requestedDetails=new Set();
function getPreference(){
 if(!owner)return null;
 try{return JSON.parse(localStorage.getItem(keyPrefix+owner)||'null')}catch{return null}
}
function savePreference(){
 if(!owner)return;
 const item={kinds:takeKind(),from:$('fromDate').value,to:$('toDate').value};
 try{localStorage.setItem(keyPrefix+owner,JSON.stringify(item))}catch{}
}
function invoiceLocalKey(row){
 return [row?.kind||'',row?.form||'',row?.nbmst||'',row?.nmmst||'',row?.khmshdon||'',row?.khhdon||'',row?.shdon||'',row?.mhdon||row?.mccqt||'']
  .map(v=>String(v).trim()).join('|');
}
function loadImported(){
 imported=new Set();
 if(!owner)return;
 try{
  const values=JSON.parse(localStorage.getItem(importedPrefix+owner)||'[]');
  if(Array.isArray(values))imported=new Set(values.map(String));
 }catch{}
}
function saveImported(){
 if(!owner)return;
 try{localStorage.setItem(importedPrefix+owner,JSON.stringify([...imported]))}catch{}
}
function selectKinds(kinds){
 const wanted=new Set(kinds);
 const inputs=[...document.querySelectorAll('input[name="kind"]')];
 for(const input of inputs)input.checked=wanted.has(input.value);
 if(!inputs.some(x=>x.checked))inputs.find(x=>x.value==='purchase').checked=true;
 updateFilter(false);
}
function updateFilter(reset=true){
 const kinds=takeKind(),filter=$('liteResultKind');
 if(kinds.length===1)kind=kinds[0];
 else if(!kinds.includes(kind))kind='purchase';
 if(filter)filter.value=kind;
 if(reset)page=1;
 render();
}
const asMoney=value=>{
 const amount=Number(value);
 return Number.isFinite(amount)?amount.toLocaleString('vi-VN')+' ₫':'—';
};
function formatSign(raw){
 if(!raw)return '—';
 const value=String(raw).trim();
 let m=/^(\d{4})-(\d{2})-(\d{2})/.exec(value);
 if(m)return m[3]+'/'+m[2]+'/'+m[1];
 m=/^(\d{2})\/(\d{2})\/(\d{4})/.exec(value);
 if(m)return m[0];
 return '—';
}
function signatureRaw(row){
 const detail=window.WebInvoiceApp?.peekDetail?.(row),head=detail?.head||{};
 return String(head.signatureTime||head.seller?.time||row?.nky||row?.ngayKy||row?.ngayky||'').trim();
}
function issueDate(row){return formatSign(signatureRaw(row))}
function issueTime(row){
 const raw=signatureRaw(row)||String(row?.tdlap||row?.nlap||'').trim();if(!raw)return Number.MAX_SAFE_INTEGER;
 let m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D|$)/.exec(raw);if(m)return Date.UTC(+m[3],+m[2]-1,+m[1]);
 m=/^(\d{4})-(\d{2})-(\d{2})(?:\D|$)/.exec(raw);if(m)return Date.UTC(+m[1],+m[2]-1,+m[3]);
 const t=Date.parse(raw);return Number.isFinite(t)?t:Number.MAX_SAFE_INTEGER;
}
function seller(row){
 const cached=window.WebInvoiceApp?.peekDetail?.(row);
 const head=cached?.head||{};
 return String(row.nbten||head.seller?.name||head.seller?.ten||row.nbmst||head.seller?.mst||'—');
}
function render(){
 const node=$('liteRows');
 if(!node)return;
 const source=window.WebInvoiceApp?.getRows?.()||[];
 const kinds=takeKind();
 const selected=kinds.length===1?kinds[0]:kind;
 visible=source.filter(x=>x.kind===selected).map((row,index)=>({row,index,time:issueTime(row)}))
  .sort((a,b)=>(+(a.time===Number.MAX_SAFE_INTEGER)-+(b.time===Number.MAX_SAFE_INTEGER))||
   (dateSortAsc?(a.time-b.time||a.index-b.index):(b.time-a.time||a.index-b.index))).map(x=>x.row);
 const count=visible.length;
 const selectedTotal=visible.reduce((sum,row)=>{const value=Number(row?.tgtttbso);return sum+(Number.isFinite(value)?value:0)},0);
 const max=Math.max(1,Math.ceil(count/pageSize));
 page=Math.max(1,Math.min(page,max));
 const display=visible.slice((page-1)*pageSize,page*pageSize);
 // Read details only for the displayed page; use canonical authenticated cache.
 const app=window.WebInvoiceApp;
 if(!app?.busy?.()&&display.length){
  const needed=display.filter(row=>{
   const id=JSON.stringify([row.kind,row.form,row.khhdon,row.shdon,row.nbmst,row.nmmst]);
   if(requestedDetails.has(id)||app.peekDetail?.(row))return false;
   requestedDetails.add(id);return true;
  });
  if(needed.length){
   const current=detailEpoch;
   void app.loadDetails(needed,{quiet:true}).then(()=>{
    if(current===detailEpoch)queueRender();
   }).catch(error=>console.warn('Không tải được ngày ký:',error.message));
  }
 }
 const frag=document.createDocumentFragment();
 for(let i=0;i<display.length;i++){
  const item=display[i],tr=document.createElement('tr');
  const pdf=document.createElement('td'),button=document.createElement('button');
  button.type='button';button.className='lite-pdf';button.dataset.row=String((page-1)*pageSize+i);
  button.textContent='Xem';
  pdf.append(button);tr.append(pdf);

  const signed=document.createElement('td');signed.className='lite-signed-date';signed.textContent=issueDate(item);tr.append(signed);
  const customerCell=document.createElement('td');customerCell.className='lite-customer';
  const partnerText=document.createElement('span');partnerText.className='lite-customer-name';partnerText.textContent=seller(item);
  customerCell.append(partnerText);tr.append(customerCell);

  const entered=document.createElement('td');entered.className='lite-entered';
  const check=document.createElement('input');check.type='checkbox';check.className='lite-entered-check';
  check.dataset.importedKey=invoiceLocalKey(item);check.checked=imported.has(check.dataset.importedKey);
  check.setAttribute('aria-label','Đã nhập hóa đơn '+(item.khhdon||'')+' '+(item.shdon||''));
  entered.append(check);tr.append(entered);

  const amount=document.createElement('td');amount.className='lite-amount';amount.textContent=asMoney(item.tgtttbso);tr.append(amount);
  frag.append(tr);
 }
 if(!display.length){
  const tr=document.createElement('tr'),td=document.createElement('td');
  td.colSpan=5;td.className='lite-empty';
  td.textContent='Chưa có hóa đơn '+(selected==='sold'?'bán ra':'mua vào')+' trong phiên này.';
  tr.append(td);frag.append(tr);
 }
 node.replaceChildren(frag);
 $('liteCount').textContent='Đang xem '+count+' hóa đơn '+(selected==='sold'?'bán ra':'mua vào')+
  ' · Trang '+page+'/'+max;
 $('liteTotal').textContent='Tổng tiền: '+asMoney(selectedTotal);
 $('litePageInfo').textContent=page+' / '+max;
 $('litePrev').disabled=page<=1;$('liteNext').disabled=page>=max;
}
function queueRender(){
 if(pending)return;
 pending=requestAnimationFrame(()=>{pending=0;render()});
}
function build(){
 const result=$('results');
 if(!result)return;
 const section=document.createElement('section');
 section.id='liteResults';
 section.innerHTML='<div class="lite-head"><h2>Kết quả tra cứu</h2><label class="lite-filter" for="liteResultKind">Lọc <select id="liteResultKind"><option value="purchase">Mua vào</option><option value="sold">Bán ra</option></select></label></div>'+
  '<div class="lite-count-row"><p id="liteCount" class="lite-count"></p><strong id="liteTotal" class="lite-total">Tổng tiền: 0 ₫</strong></div>'+
  '<div class="lite-scroll"><table><thead><tr><th>PDF</th><th><button id="liteDateSort" type="button" class="lite-sort-date" title="Đang xếp theo ngày ký gần nhất → xa nhất">Ngày ký ↓</button></th><th>Tên người bán</th><th>Đã nhập</th><th>Số tiền</th></tr></thead><tbody id="liteRows"></tbody></table></div>'+
  '<nav class="lite-pages" aria-label="Phân trang hóa đơn"><label>Xem <select id="litePageSize" class="lite-page-size"><option value="10">10</option><option value="20">20</option><option value="30">30</option></select></label><button id="litePrev" type="button">‹ Trước</button><span id="litePageInfo">1 / 1</span><button id="liteNext" type="button">Sau ›</button></nav>';
 result.append(section);
 // The desktop result header is hidden in Lite; move the green cache line
 // directly below Lite's own "Kết quả tra cứu" heading instead.
 const cached=$('localCacheRecoveryLine');
 const liteHead=section.querySelector('.lite-head');
 if(cached&&liteHead)liteHead.insertAdjacentElement('afterend',cached);
 const btn=$('searchBtn');
 btn.textContent='Tìm kiếm';
 const status=document.createElement('p');status.id='liteStatus';
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const statusBox=$('searchStatusBox');
 if(statusBox)statusBox.append(status);else btn.insertAdjacentElement('afterend',status);
 // A wide MST drawer is positioned underneath the half-width input.
 const repositionPicker=()=>{
  const menu=$('mstPickerMenu'),field=$('mstFree');
  if(!menu||!field||menu.hidden)return;
  const rect=field.getBoundingClientRect();
  const top=Math.min(window.innerHeight-160,Math.max(65,rect.bottom+8));
  document.documentElement.style.setProperty('--lite-picker-top',top+'px');
 };
 const picker=$('mstPickerMenu');
 if(picker){
  new MutationObserver(repositionPicker).observe(picker,{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('resize',repositionPicker,{passive:true});
  window.addEventListener('scroll',repositionPicker,{passive:true});
 }
 $('liteDateSort').addEventListener('click',()=>{
  dateSortAsc=!dateSortAsc;page=1;
  $('liteDateSort').textContent='Ngày ký '+(dateSortAsc?'↑':'↓');
  $('liteDateSort').title=dateSortAsc?'Đang xếp theo ngày ký xa nhất → gần nhất':'Đang xếp theo ngày ký gần nhất → xa nhất';
  render();
 });
 $('liteResultKind').addEventListener('change',e=>{
  kind=e.target.value;page=1;queueRender();
 });
 $('litePageSize').addEventListener('change',e=>{
  pageSize=Number(e.target.value)||10;page=1;render();
 });
 $('litePrev').addEventListener('click',()=>{page--;render()});
 $('liteNext').addEventListener('click',()=>{page++;render()});
 $('liteRows').addEventListener('click',e=>{
  const button=e.target.closest('button[data-row]');
  if(!button)return;
  const item=visible[Number(button.dataset.row)];
  if(item&&window.WebPdfPreview?.open)void window.WebPdfPreview.open(item);
  else $('liteStatus').textContent='Không mở được trình xem PDF. Vui lòng tải lại trang.';
 });
 $('liteRows').addEventListener('change',e=>{
  const check=e.target.closest('input[data-imported-key]');
  if(!check)return;
  const key=String(check.dataset.importedKey||'');
  if(!key)return;
  if(check.checked)imported.add(key);else imported.delete(key);
  saveImported();
 });
 const checks=[...document.querySelectorAll('input[name="kind"]')];
 checks.forEach(el=>el.addEventListener('change',()=>{
  if(!checks.some(x=>x.checked))el.checked=true;
  updateFilter();savePreference();
 }));
 ['fromDate','toDate'].forEach(id=>$(id)?.addEventListener('change',savePreference));
 $('searchForm').addEventListener('submit',savePreference);
 document.addEventListener('autotax-lite-progress',e=>{
  const message=String(e.detail?.message||'').trim();
  if(message&&message!==lastSummary){
   lastSummary=message;$('liteStatus').textContent=message;
  }
 });
 document.addEventListener('autotax-lite-busy',e=>{
  btn.innerHTML=e.detail?.busy?'Dừng':'<span>⌕</span> Tìm kiếm hóa đơn';
  if(e.detail?.busy){page=1;detailEpoch++;requestedDetails.clear();lastSummary='';$('liteStatus').textContent='Đang bắt đầu tra cứu…'}
  else queueRender();
 });
 document.addEventListener('autotax-lite-results',queueRender);
 document.addEventListener('autotax-lite-details-ready',queueRender);
 document.addEventListener('autotax-web-user-ready',e=>{
  const next=String(e.detail?.userId||'');
  if(next===owner)return;
  owner=next;detailEpoch++;requestedDetails.clear();loadImported();
  const remembered=getPreference();
  if(remembered){
   if(Array.isArray(remembered.kinds)&&remembered.kinds.length)
    selectKinds(remembered.kinds);
   const valid=/^\d{2}\/\d{2}\/\d{4}$/;
   if(valid.test(remembered.from||''))$('fromDate').value=remembered.from;
   if(valid.test(remembered.to||''))$('toDate').value=remembered.to;
  }
  queueRender();
 });
 updateFilter(false);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',build);
else build();
})();
