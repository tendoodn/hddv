/* TEST10: issuer PDF is rendered by AutoTax, extracted by Tendoo's authenticated
 * background API. This first-party content script ONLY observes the resulting
 * ticket and final purchase order. Store matching is checked by the worker.
 * No automatic link/unlink/product creation, no automatic draft/import commit. */
(()=>{'use strict';
if(window.__AutoTaxAiAgent||location.origin!=='https://seller-v3.tendoo.vn')return;
window.__AutoTaxAiAgent=true;
const send=message=>chrome.runtime.sendMessage(message).catch(()=>null);
// A single short-lived read of verified order context is shared by the supplier,
// VAT and total comparators. Do not persist identity, credentials or invoices.
let aiContextMemo=null;
function currentOrderContext(){
 const route=location.href,now=Date.now();
 if(aiContextMemo?.route===route&&now-aiContextMemo.at<2400)return aiContextMemo.request;
 const request=send({type:'autotax-ai-context'});
 aiContextMemo={route,at:now,request};
 return request;
}

const visible=node=>!!node&&!node.disabled&&node.isConnected&&node.getClientRects().length>0;
const normalized=node=>String(node?.textContent||'').trim().replace(/\s+/g,' ');
let lastUrl='',supplierFilled=false,fetchingSupplier=false;
let lastCollapseAttempt=0,listCollapseDone=false,checkRunning=false,lastCheckAt=0;
let automaticCreated=false,manualClickAt=0,createButtonMissing=0,managedTicket=false;
let pendingPayment=null,confirmingPayment=false,confirmedPaymentPo='';
let lastLinkStage='',checkingOrder=false,lastVatNotice=0;
// TEST16: reconcile price on the *exact* previously authenticated ticket.
// A source row is matched by unique name AND unchanged quantity; duplicate,
// inconsistent or absent rows are flagged, never silently overwritten.
let priceLastAt=0,priceRunning=false,priceReviewNeeded=false;
const cleanProduct=s=>String(s||'').normalize('NFKC').toLocaleLowerCase('vi-VN')
 .replace(/\s+/g,' ').trim();
function showPriceAlert(message){
 let banner=document.getElementById('autotax-ai-price-warning');
 if(!banner){banner=document.createElement('div');banner.id='autotax-ai-price-warning';
  banner.setAttribute('role','alert');Object.assign(banner.style,{
   padding:'10px',margin:'8px 0',background:'#fff4e6',color:'#7f3412',
   border:'1px solid #e9a557',borderRadius:'8px',fontWeight:'600'});
  const parent=document.querySelector('main')||document.body;parent.prepend(banner)}
 banner.textContent=message;
}
function rowFields(tr){
 const cells=tr.querySelectorAll(':scope > td');
 if(cells.length<6)return null;
 const name=cleanProduct(cells[1].textContent);
 const priceInput=cells[3].querySelector('input[type="text"],input:not([type])');
 const qtyInput=cells[4].querySelector('input[type="text"],input:not([type])');
 if(!name||!priceInput||!qtyInput)return null;
 return {name,priceInput,qtyInput};
}
const touchedPrices=new WeakSet();
async function reconcilePrices(){
 if(!ticketId()||priceRunning||Date.now()-priceLastAt<1800)return {ready:false};
 priceRunning=true;priceLastAt=Date.now();
 try{
  const context=await currentOrderContext();
  if(!context?.ok||!Array.isArray(context.invoiceLines)||!context.invoiceLines.length)
   return {ready:false};
  const expected=context.invoiceLines.filter(l=>globalThis.AutoTaxPriceVi.consistent(l));
  // Block auto-order creation if the TAX source itself has inconsistent money.
  if(expected.length!==context.invoiceLines.length){
   showPriceAlert('AutoTax: Có dòng hóa đơn chưa khớp số lượng × đơn giá = thành tiền. Dừng tự tạo phiếu để anh kiểm tra.');
   return {ready:false};
  }
  const trs=[...document.querySelectorAll('table tbody tr')].filter(x=>x.querySelector('td')&&!x.querySelector('td[colspan]'));
  let matches=0,unverified=0,modified=0;
  const used=new Set();
  for(const tr of trs){
   const f=rowFields(tr);if(!f){unverified++;continue}
   const quantity=globalThis.AutoTaxPriceVi.parse(f.qtyInput.value);
   const choices=expected.filter((l,i)=>{
    const name=cleanProduct(l.name);
    return !used.has(i)&& (f.name===name||f.name.startsWith(name+' '))&&
     globalThis.AutoTaxPriceVi.equal(quantity,Number(l.quantity));
   });
   if(choices.length!==1){unverified++;continue}
   const source=choices[0],idx=expected.indexOf(source);used.add(idx);matches++;
   const current=globalThis.AutoTaxPriceVi.parse(f.priceInput.value);
   if(globalThis.AutoTaxPriceVi.equal(current,Number(source.price)))continue;
   if(touchedPrices.has(f.priceInput)){unverified++;continue}
   // Adjust only an editable FIRST-PARTY row price input; React will send its
   // normal update-extract-product request. No guessed IDs or direct API POST.
   if(f.priceInput.disabled||f.priceInput.readOnly){unverified++;continue}
   touchedPrices.add(f.priceInput);priceReviewNeeded=true;modified++;
   const value=globalThis.AutoTaxPriceVi.display(Number(source.price));
   const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
   if(!setter){unverified++;continue}
   setter.call(f.priceInput,value);
   f.priceInput.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:value}));
   f.priceInput.dispatchEvent(new Event('change',{bubbles:true}));
   f.priceInput.blur();
  }
  if(unverified||matches!==expected.length){
   showPriceAlert('AutoTax: Đối chiếu '+matches+'/'+expected.length+' dòng theo tên, số lượng và đơn giá. Có dòng chưa xác minh; vui lòng kiểm tra trước khi tạo phiếu.');
   return {ready:false};
  }
  if(modified||priceReviewNeeded){
   showPriceAlert('AutoTax đã điều chỉnh ô đơn giá theo dấu Việt Nam (2.806 = hai nghìn tám trăm lẻ sáu). Vui lòng kiểm tra số tiền tại phiếu NHxxx trước khi chọn Lưu nháp hoặc Nhập hàng.');
   return {ready:false,review:true};
  }
  return {ready:true};
 }finally{priceRunning=false}
}

const createButtonText=button=>[normalized(button),button?.getAttribute?.('aria-label'),button?.getAttribute?.('title')]
 .map(value=>String(value||'').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\s+/g,' ').trim())
 .some(value=>/^tạo\s+phiếu\s+nhập(?:\s*[›»→]|$)/i.test(value));
const ticketId=()=>/^\/ai-import-stock\/ticket\/(\d{1,14})\/?$/.exec(location.pathname)?.[1]||'';
const collapse=()=>{
 if(location.pathname!=='/ai-import-stock'||listCollapseDone)return;
 if(Date.now()-lastCollapseAttempt<1700)return;
 const sider=document.querySelector('aside.ant-layout-sider,.ant-layout-sider');
 const trigger=[...document.querySelectorAll('button.sidebar-toggle-btn-floating,.ant-layout-sider-trigger')].find(visible);
 const expanded=sider?sider.getBoundingClientRect().width>125:
   trigger&&parseFloat(trigger.style.left||'0')>120;
 if(!expanded){listCollapseDone=true;return}
 if(expanded&&trigger){lastCollapseAttempt=Date.now();listCollapseDone=true;trigger.click()}
};
// Authoritative linkage comes from GET of the EXACT Tendoo AI voucher.
// The first-party table may render icon-only unlink controls or virtual rows,
// so DOM row counts must NOT veto a verified all-linked ticket.
function createButton(){
 const candidates=[...document.querySelectorAll('main button,main [role="button"],button[data-action="create-stock-in"]')]
  .filter(button=>visible(button)&&!button.closest?.('[aria-hidden="true"]')&&createButtonText(button));
 // Require a unique, enabled native create button; never click an ambiguous choice.
 return candidates.length===1?candidates[0]:null;
}
function stageOnce(name,extra={}){
 if(lastLinkStage!==name){lastLinkStage=name;void send({type:'autotax-ai-stage',stage:name,...extra})}
}
async function inspectTicket(){
 const id=ticketId();if(!id||checkRunning||automaticCreated||Date.now()-manualClickAt<4500)return;
 if(Date.now()-lastCheckAt<1800)return;
 checkRunning=true;lastCheckAt=Date.now();
 try{
  const server=await send({type:'autotax-ai-ticket-check'});
  if(!server?.ok||String(server.ticketId)!==id||
    !Number.isInteger(server.total)||server.total<1||
    !Number.isInteger(server.linked)||server.linked<0||server.linked>server.total)return;
  managedTicket=true; // exact voucher matched a registered AutoTax invoice
  if(!server.allLinked||server.linked!==server.total){
   // This is a resumable pause. Do not accept Tendoo's incomplete-SKU warning.
   if(linkNoticeTicket!==id){linkNoticeTicket=id;detailNotice(LINK_NEEDED_TEXT,'linking');}
   stageOnce('LINKING_REQUIRED',{total:server.total,linked:server.linked});
   return;
  }
  if(linkNoticeTicket===id){document.querySelector('#autotax-ai-nh-notice[data-kind="linking"]')?.remove();linkNoticeTicket='';}
  stageOnce('TICKET_ALL_LINKED',{total:server.total,linked:server.linked});
  // Tickets which NEVER required manual SKU linking can advance automatically.
  // Any ticket recorded as missing remains paused until the native click.
  if(server.autoEligible===true&&!server.requiresManualClick&&!manualTicketCreateBusy){
   manualTicketCreateBusy=true;automaticCreated=true;manualClickAt=Date.now();
   void send({type:'autotax-ai-create-nh-from-ticket',autoAllLinked:true})
    .then(result=>{
     if(!result?.ok)showPriceAlert('Tự tạo NH chưa được Tendoo xác nhận: '+String(result?.error||'Đang đối soát').slice(0,160));
     else if(!['DRAFT_SAVED','IMPORTED'].includes(result.finalState))
      showPriceAlert('NH đã tạo, chưa xác nhận lưu/nhập: '+String(result.finalError||'Đang xác minh').slice(0,160));
    }).catch(e=>showPriceAlert(String(e?.message||e).slice(0,160)))
    .finally(()=>{manualTicketCreateBusy=false});
  }
  // Tickets that ever had missing links require a human click; linking the
  // last row is not itself a create-order instruction.

 }finally{checkRunning=false}
}
// The ticket's native Create-NH click is the explicit resume signal.
// Block native SPA navigation to an UNSAVED NH; let the authenticated worker
// create + save the NH. Only after GET confirms the persisted state may it
// open the correct NH. This capture listener runs before Tendoo's handlers.
let manualTicketCreateBusy=false;
window.addEventListener?.('click',event=>{
 const button=event.target?.closest?.('button,[role="button"]');
 if(!ticketId()||!managedTicket||!event.isTrusted||!button||!createButtonText(button))return;
 event.preventDefault();event.stopImmediatePropagation();
 if(manualTicketCreateBusy)return;
 manualTicketCreateBusy=true;manualClickAt=Date.now();
 void send({type:'autotax-ai-create-nh-from-ticket',manualTicketClick:true})
  .then(result=>{
   if(!result?.ok)showPriceAlert('Tendoo chưa xác nhận tạo/lưu NH: '+
      String(result?.error||'Đang đối soát').slice(0,160));
   else if(!['DRAFT_SAVED','IMPORTED'].includes(result.finalState))
    showPriceAlert('Đã tạo NH nhưng chưa xác minh lưu/nhập. Giữ đúng ID phiếu, không tạo trùng. '+
      String(result.finalError||'').slice(0,120));
  }).catch(error=>showPriceAlert(String(error?.message||error).slice(0,160)))
  .finally(()=>{manualTicketCreateBusy=false});
},true);
// Normal human buttons in an ALREADY OPEN NH must still be recognized.
document.addEventListener('click',event=>{
 const button=event.target?.closest?.('button,[role="button"]');if(!button)return;
 if(location.pathname!=='/goods/inventory/import-book')return;
 const text=normalized(button).toLowerCase();
 const stage=/^(lưu nháp|lưu bản nháp)$/.test(text)?'USER_DRAFT':
  /^(nhập hàng|hoàn thành|hoàn thành nhập hàng|xác nhận\s*&\s*cập nhật phiếu)$/.test(text)?'USER_IMPORT':
  /^(hủy phiếu|huỷ phiếu|xác nhận hủy)$/.test(text)?'USER_CANCEL':'';
 if(stage&&event.isTrusted){
  if(stage==='USER_IMPORT'||stage==='USER_DRAFT')finishLocked=true;
  if(stage==='USER_IMPORT'){
    const q=new URLSearchParams(location.search);
    const pid=q.get('id')||'',code=q.get('po_code')||'';
    if(/^[0-9a-f-]{36}$/i.test(pid)&&code){
      pendingPayment={poId:pid,poCode:code,manual:true,at:Date.now()};
    }
  }
  const page=new URLSearchParams(location.search);
  const poId=page.get('id')||'',poCode=page.get('po_code')||'';
  void send({type:'autotax-ai-stage',stage,poId,poCode});
  for(const delay of [2000,4400,8500,15000])
   setTimeout(()=>send({type:'autotax-ai-check-current',poId,poCode}),delay);
 }
},true);
let supplierNextTry=0,supplierAttempts=0;
let supplierResolveBusy=false,resolvedSupplier=null,supplierNameLoaded='',supplierClickedIntent=null;
let supplierPickerSince=0,supplierQuery='',supplierDiagnostic='',supplierNoticeAt=0;
// Tendoo search popup can be a generic Ant portal with an unlabeled magnifier.
// Anchor it to our explicit click on the readonly NH contact_name field;
// never mistake a VAT/product dropdown that was already visible for the NCC picker.
let supplierPickerBaseline=new Set(),supplierPickerOriginPo='',supplierPickerOpenedAt=0;
let supplierInputBaseline=new Set(),supplierSearchControl=null;

const cleanName=s=>String(s||'').normalize('NFKC').toLocaleLowerCase('vi-VN')
 .replace(/\s+/g,' ').trim();
const supplierLabel=/^(?:nhà\s*cung\s*cấp|đơn\s*vị\s*cung\s*cấp|người\s*bán|ncc)\s*(?:\*|:)?$/i;
const controlSelector='input[role="combobox"],input[name="contact_name"],input[placeholder],'+
 'input[aria-label],[role="combobox"],.ant-select-selector,.rc-select-selector,'+
 'button,[role="button"],.ant-input-affix-wrapper';
function supplierControl(){
 const nativeReadOnly=[...document.querySelectorAll('input[name="contact_name"][readonly]')].filter(visible);
 if(nativeReadOnly.length===1)return nativeReadOnly[0];
 const nodes=[...document.querySelectorAll('input[name="supplier_name"],input[name="contact_name"],'+
  'input[name="supplier_id"],input[name="contact_id"],input[placeholder],input[aria-label],'+
  'input[id*="supplier" i],input[id*="contact" i],'+
  '[data-testid*="supplier" i] input,[data-testid*="contact" i] input')].filter(visible);
 const named=nodes.find(el=>/supplier|contact/i.test(String(el.name||''))&&
  !el.closest('table')&&!el.closest('[aria-hidden="true"]'));
 if(named)return named;
 const accessible=nodes.find(el=>supplierLabel.test(String(el.getAttribute('placeholder')||'').replace(/^(?:tìm|chọn)\s+/i,'').trim())||
  supplierLabel.test(String(el.getAttribute('aria-label')||'').replace(/^(?:tìm|chọn)\s+/i,'').trim()));
 if(accessible)return accessible;
 const labels=[...document.querySelectorAll('label,.ant-form-item-label,.form-label,[data-field-label]')]
  .filter(visible).filter(el=>supplierLabel.test(normalized(el).replace(/\s+/g,' ').trim()));
 for(const label of labels){
  if(label.closest('table,thead'))continue;
  const forId=label.getAttribute('for');
  if(forId){const related=document.getElementById(forId);if(visible(related))return related}
  let group=label;
  for(let depth=0;depth<4&&group;depth++,group=group.parentElement){
   if(group.matches?.('.ant-form-item,.form-group,[data-field],.field,[role="group"]')||depth>=2){
    const candidate=[...group.querySelectorAll(controlSelector)]
     .find(el=>visible(el)&&!label.contains(el)&&!el.closest('table,thead'));
    if(candidate)return candidate;
   }
  }
 }
 return null;
}
function supplierSelection(control,name,id){
 const wrapper=control?.closest?.('.ant-form-item,.form-group,.ant-select,[data-field],.field,[role="group"]')||
  control?.parentElement;
 if(control?.matches?.('input[name="contact_name"][readonly]')&&
    cleanName(control.value)===cleanName(name)&&String(control.value||'').trim()){
   const selectedId=(wrapper?.querySelector('input[name="supplier_id"],input[name="contact_id"]')||
     control.closest('form')?.querySelector('input[name="supplier_id"],input[name="contact_id"]'))?.value;
   return selectedId?String(selectedId)===String(id):
    supplierClickedIntent?.id===String(id)&&supplierClickedIntent?.name===cleanName(name)&&
    supplierClickedIntent?.po===new URLSearchParams(location.search).get('id');
 }
 if(!wrapper)return false;
 const backing=wrapper.querySelector('input[name="supplier_id"],input[name="contact_id"]');
 if(backing&&String(backing.value)===String(id)&&cleanName(control.value)===cleanName(name))return true;
 const selected=wrapper.querySelector('.ant-select-selection-item,.rc-select-selection-item,'+
  '[data-state="checked"],[aria-selected="true"],.select__single-value,'+
  '[data-testid*="selected-supplier" i]');
 return !!selected&&cleanName(selected.getAttribute('title')||selected.textContent)===cleanName(name);
}
// Tendoo's supplier picker is a body-level Ant portal opened by clicking the
// readonly NH contact_name input. It is NOT the NH form's product table.
// R10: Never treat an unrelated Ant popup (especially the VAT dropdown) as
// proof that the supplier picker is open. R9's generic [role=listbox] match
// blocked contact_name.click(), and therefore also blocked Finish/Save Draft.
const SUPPLIER_PORTALS='.ant-popover:not(.ant-popover-hidden),.ant-modal-wrap,'+
 '.ant-select-dropdown:not(.ant-select-dropdown-hidden),.ant-dropdown:not(.ant-dropdown-hidden),'+
 '[role="listbox"],.ant-drawer-body,[data-testid*="contact-picker" i],[data-testid*="supplier-picker" i]';
const supplierPickerKeywords=/nhà\s*cung\s*cấp|nhà\s*cc|ncc|liên\s*hệ|người\s*bán|tên\s*đối\s*tác|chọn\s*đối\s*tác|supplier|contact|vendor/i;
const supplierSearchKeywords=/nhà\s*cung\s*cấp|ncc|liên\s*hệ|người\s*bán|tên\s*(?:công\s*ty|đơn\s*vị|đối\s*tác)|mã\s*số\s*thuế|mst|supplier|contact/i;
const supplierEditable=x=>!!x?.matches?.('input:not([readonly]):not([disabled]):not([type="hidden"]),textarea:not([readonly]):not([disabled])')&&
 visible(x)&&!x.closest('table,thead')&&!x.closest('[aria-hidden="true"]');
function activeSupplierPortals(){
 return [...new Set([...document.querySelectorAll(SUPPLIER_PORTALS)].filter(visible))];
}
function supplierDialogRoots(field){
 const currentPo=new URLSearchParams(location.search).get('id')||'';
 const clickBound=supplierPickerOpenedAt&&supplierPickerOriginPo===currentPo&&
   Date.now()-supplierPickerOpenedAt<16000;
 return activeSupplierPortals().filter(root=>{
  if(root.contains?.(field))return false;
  if(root.matches?.('.ant-drawer-body')&&root.querySelector('input[name="contact_name"]'))return false;
  const meta=[root.getAttribute?.('data-testid'),root.getAttribute?.('aria-label'),
   root.getAttribute?.('title')].filter(Boolean).join(' ');
  const headings=[...root.querySelectorAll?.('h1,h2,h3,h4,[role="heading"],.ant-modal-title,.ant-drawer-title')||[]]
   .map(x=>normalized(x)).join(' ');
  const editable=[...root.querySelectorAll?.('input,textarea')||[]].filter(supplierEditable);
  const searchEvidence=editable.some(input=>supplierSearchKeywords.test([
   input.getAttribute('placeholder'),input.getAttribute('aria-label'),input.getAttribute('name'),
   input.getAttribute('data-testid')].filter(Boolean).join(' ')));
  const titleEvidence=supplierPickerKeywords.test(meta+' '+headings);
  const textEvidence=supplierPickerKeywords.test(normalized(root).slice(0,180));
  if(titleEvidence||searchEvidence||textEvidence)return true;
  // Recording 22/11: clicking readonly input[name=contact_name] opens a
  // *new* body-level Ant portal with an unlabeled editable search box.
  // Scope ONLY to portals newly visible after that click and never VAT lists.
  if(!clickBound||supplierPickerBaseline.has(root))return false;
  if(root.matches?.('.ant-select-dropdown,[role="listbox"'))return false;
  if(root.querySelector?.('[name^="lines."],input[name="contact_name"]'))return false;
  const focused=document.activeElement;
  const hasFocusedSearch=editable.includes(focused);
  return editable.length===1&&(hasFocusedSearch||root.matches?.('.ant-modal-wrap,.ant-popover,[role="dialog"]'));
 });
}
function supplierPickerSearch(field){
 const nowPo=new URLSearchParams(location.search).get('id')||'';
 const eligible=supplierPickerOriginPo===nowPo&&supplierPickerOpenedAt&&
  Date.now()-supplierPickerOpenedAt<18000;
 if(eligible&&supplierEditable(supplierSearchControl)&&
    !supplierInputBaseline.has(supplierSearchControl))return supplierSearchControl;
 if(eligible){
  // The actual JSON has a separate body-level search input after contact_name
  // click. It may not be inside any Ant modal class, so use the DOM delta.
  const newer=[...document.querySelectorAll('input,textarea')].filter(x=>
   supplierEditable(x)&&x!==field&&!supplierInputBaseline.has(x)&&
   !x.closest('tr,[name^="lines."],form:has([name="billing_info.tax_code"]),[aria-hidden="true"]')&&
   !/^billing_info\.|^discount|^lines\./.test(String(x.name||''))&&
   !/tax|thuế|vat|gtgt/i.test([x.placeholder,x.getAttribute('aria-label')].join(' ')));
  if(newer.length===1){supplierSearchControl=newer[0];return newer[0]}
  if(newer.length>1){
   const active=document.activeElement;
   if(newer.includes(active)){supplierSearchControl=active;return active}
  }
 }
 const roots=supplierDialogRoots(field);
 const focus=document.activeElement;
 if(supplierEditable(focus)&&focus!==field&&roots.some(root=>root.contains(focus)))return focus;
 const candidates=[...new Set(roots.flatMap(root=>[...root.querySelectorAll('input,textarea')]))]
  .filter(x=>supplierEditable(x)&&x!==field);
 const ranked=candidates.map(x=>{
  const attrs=[x.placeholder,x.getAttribute('aria-label'),x.getAttribute('type'),x.getAttribute('name')].join(' ').toLowerCase();
  const inCreateForm=!!x.closest('form:has([name="billing_info.tax_code"]),form:has([name="has_billing_info"])');
  const score=(/tìm|search|tra cứu|mã số thuế|nhà cung cấp|ncc|tên liên hệ/i.test(attrs)?5:0)+
   (x===focus?3:0)+(x.closest('.ant-modal-wrap')?2:0)+(x.matches('input[type="search"]')?1:0)-
   (inCreateForm?30:0);
  return {node:x,score};
 }).sort((a,b)=>b.score-a.score);
 if(!ranked.length||ranked[0].score<2||
    ranked.length>1&&ranked[0].score===ranked[1].score)return null;
 return ranked[0].node;
}
function supplierPickerOpen(field){
 return !!supplierPickerSearch(field)||supplierDialogRoots(field).length>0;
}
function supplierOptions(name,id){
 const wanted=cleanName(name),key=String(id||'');
 const candidates=[];
 const SELECTABLE='[data-row-key],.ant-table-tbody>tr,.ant-list-item,[role="option"],'+
  '[role="listitem"],[role="row"],[role="button"],.ant-select-item-option,button,li,[data-testid*="contact-row" i],'+
  '[data-testid*="supplier-row" i]';
 const field=supplierControl(),search=supplierPickerSearch(field);
 let roots=supplierDialogRoots(field);
 if(search&&!roots.some(root=>root.contains(search))){
  // Popup is a body portal without standard Ant class: find the smallest
  // ancestor that contains its own search input plus selectable results.
  let p=search.parentElement;
  for(let depth=0;p&&depth<8;depth++,p=p.parentElement){
   if(p===document.body||p.contains(field))break;
   const matches=[...p.querySelectorAll('[role="option"],button,li,tr,[role="row"],[role="button"],[data-testid*="contact-row" i],[data-testid*="supplier-row" i]')]
     .filter(visible).filter(el=>cleanName(el.textContent).includes(wanted));
   if(matches.length){roots=[p];break}
  }
 }
 for(const root of roots){
  // Product lines within NH are excluded, including drawers containing them.
  for(const el of root.querySelectorAll(SELECTABLE)){
   if(!visible(el)||el.closest('[aria-hidden="true"]')||
     el.querySelector('[name^="lines."]')||el.closest('table[data-inventory]'))continue;
   const title=cleanName(el.getAttribute('title')||el.getAttribute('aria-label')||'');
   const lines=String(el.innerText||el.textContent||'').split('\n').map(cleanName).filter(Boolean);
   const leaf=[...el.querySelectorAll('span,td,strong')].some(child=>
    child.children.length===0&&cleanName(child.textContent)===wanted);
   if(title===wanted||lines[0]===wanted||leaf)candidates.push(el);
  }
 }
 const unique=[...new Set(candidates)];
 // An Ant table row can contain a button with the same text: keep only
 // deepest clickable result, not ancestor and descendant as two choices.
 const leaves=unique.filter(a=>!unique.some(b=>a!==b&&a.contains(b)));
 const optionId=el=>String(el.getAttribute('data-row-key')||el.getAttribute('data-value')||
  el.getAttribute('data-key')||el.getAttribute('data-id')||el.getAttribute('value')||'');
 const exact=leaves.filter(el=>optionId(el)===key||
  el.closest?.('[data-row-key]')?.getAttribute?.('data-row-key')===key);
 if(exact.length===1)return exact;
 // If the portal doesn't expose IDs, a SINGLE exact-name result is allowable
 // only after the first-party API has identified a unique supplier ID.
 if(leaves.length===1&&!optionId(leaves[0])&&key)return leaves;
 return [];
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function supplierDiagnosticOnce(message){
 const now=Date.now();if(supplierDiagnostic===message&&now-supplierNoticeAt<12000)return;
 supplierDiagnostic=message;supplierNoticeAt=now;
 showPriceAlert(message);
}
// The 22/11 recording shows a specific first-party popover and new supplier
// drawer. Always operate on these nodes, not an unrelated Ant VAT dropdown.
let supplierLookupAt=0,supplierLookupResult=null,supplierCreateStarted=false;
let supplierCreateSubmitted=false,supplierCreateAt=0,supplierSearchAt=0;
let supplierUiChosen=false,supplierUiChosenAt=0;
const sellerSearchBox=()=>[...document.querySelectorAll('.ant-popover:not(.ant-popover-hidden)')]
  .map(root=>({root,search:root.querySelector('input[placeholder="Tìm theo tên, SĐT, mã số thuế"]:not([readonly])')}))
  .find(x=>visible(x.root)&&visible(x.search))||null;
function sellerNewDrawer(){
 const root=[...document.querySelectorAll('.ant-drawer-content')]
  .find(el=>visible(el)&&/tạo\s+nhà\s+cung\s+cấp\s+mới/i.test(
   String(el.querySelector('h1,h2,h3,h4,.ant-drawer-title')?.textContent||el.textContent||'').slice(0,180))&&
   el.querySelector('input[name="contact_name"]:not([readonly])'));
 return root||null;
}
function reactInput(el,value){
 if(!el||!visible(el)||el.readOnly||el.disabled)return false;
 const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
 if(!setter)return false;
 el.focus();setter.call(el,String(value));
 el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:String(value)}));
 el.dispatchEvent(new Event('change',{bubbles:true}));
 return true;
}
function exactSupplierRow(popup,name){
 const wanted=cleanName(name);
 // User's 22/11 captured Tendoo DOM nests the contact name in
 // li.ant-list-item > div > ... > h3; the entire row may also carry a
 // phone, tax number or status. Only compare its NAME node, not row text.
 const items=[...popup.querySelectorAll('li.ant-list-item')].filter(visible)
  .filter(li=>{
   const names=[...li.querySelectorAll('h3,.contact-name,[data-testid=contact-name]')]
    .filter(visible).map(node=>cleanName(node.textContent));
   if(names.length)return names.includes(wanted);
   // In some Tendoo contact lists the primary name is a strong/span rather
   // than h3; do not compare an entire row containing phone and address.
   const heading=[...li.querySelectorAll('strong,.ant-list-item-meta-title,[class*="contactName"],span')]
      .filter(visible).filter(el=>el.children.length===0)
      .some(el=>cleanName(el.textContent)===wanted);
   return heading||cleanName(li.textContent)===wanted;
  });
 return items.length===1?items[0]:null;
}
function tendooNewContactButton(popup){
 const matches=[...popup.querySelectorAll('button')].filter(visible)
  .filter(b=>/^tạo\s+mới(?:\b|["“”]|$)/i.test(normalized(b)));
 return matches.length===1?matches[0]:null;
}
async function lookupNccOnce(){
 if(supplierLookupResult&&Date.now()-supplierLookupAt<8000)return supplierLookupResult;
 if(supplierResolveBusy)return {ok:false,pending:true};
 supplierResolveBusy=true;
 try{
  const reply=await send({type:'autotax-ai-supplier-resolve',lookupOnly:true});
  if(reply?.ok&&reply?.supplierId&&reply?.supplierName)
   resolvedSupplier={id:String(reply.supplierId),name:String(reply.supplierName)};
  supplierLookupResult=reply;supplierLookupAt=Date.now();
  return reply;
 }finally{supplierResolveBusy=false}
}
async function saveSupplierDrawer(drawer,context){
 if(supplierCreateSubmitted)return; // POST happened or may have happened; never repeat.
 const field=drawer.querySelector('input[name="contact_name"]:not([readonly])');
 const tax=drawer.querySelector('input[name="billing_info.tax_code"]');
 const taxCode=String(context.sellerMst||'').replace(/\D/g,'');
 if(!field||!taxCode){supplierDiagnosticOnce('Thiếu tên hoặc MST để tạo NCC trên phiếu NH.');return}
 if(cleanName(field.value)!==cleanName(context.supplierName))reactInput(field,context.supplierName);
 // The first-party checkbox is a switch, NOT an input[type=checkbox].
 const toggle=drawer.querySelector('button[name="has_billing_info"][role="switch"]');
 if(!toggle){supplierDiagnosticOnce('Không nhận diện được Kèm thông tin xuất hóa đơn trên Tendoo.');return}
 if(toggle.getAttribute('aria-checked')!=='true'){toggle.click();return}
 if(!tax){return} // Wait for React to mount the billing fields.
 if(String(tax.value||'').replace(/\D/g,'')!==taxCode)reactInput(tax,taxCode);
 const company=drawer.querySelector('input[name="billing_info.company_name"]');
 if(company&&cleanName(company.value)!==cleanName(context.supplierName))reactInput(company,context.supplierName);
 // Tendoo's supplier-only form must be selected; never save as a customer.
 const supplierRadio=[...drawer.querySelectorAll('label')].find(l=>
  /^nhà\s+cung\s+cấp$/i.test(normalized(l))&&l.querySelector('input[type="radio"]'));
 if(supplierRadio&&!supplierRadio.querySelector('input[type="radio"]').checked){supplierRadio.click();return}
 if(cleanName(field.value)!==cleanName(context.supplierName)||
    String(tax.value||'').replace(/\D/g,'')!==taxCode||
    company&&cleanName(company.value)!==cleanName(context.supplierName))return;
 const saves=[...drawer.querySelectorAll('button')].filter(visible)
  .filter(b=>/^lưu$/i.test(normalized(b)));
 if(saves.length!==1){supplierDiagnosticOnce('Chưa nhận diện được duy nhất nút Lưu NCC.');return}
 supplierCreateSubmitted=true;
 saves[0].click(); // Native one-time contact creation; await GET reconciliation.
 supplierLookupAt=0;supplierLookupResult=null;
}
async function fillSupplier(){
 if(location.pathname!=='/goods/inventory/import-book'||supplierFilled||fetchingSupplier)return;
 if(Date.now()<supplierNextTry)return;
 fetchingSupplier=true;supplierAttempts++;supplierNextTry=Date.now()+850;
 try{
  const context=await currentOrderContext();
  if(!context?.ok||!context.poId){
   if(supplierAttempts===5)supplierDiagnosticOnce('Chưa ghép được phiếu NH đang mở với dữ liệu AutoTax: '+String(context?.error||'Thiếu ID phiếu.'));
   return;
  }
  if(!sameNH(context)||['IMPORTED','DRAFT_SAVED'].includes(context.jobState))return;
  const name=String(context.supplierName||'').trim();if(!name)return;
  const field=[...document.querySelectorAll('input[name="contact_name"][readonly]')].filter(visible);
  if(field.length!==1){
   if(supplierAttempts===5)supplierDiagnosticOnce('Không tìm thấy đúng ô NCC chỉ đọc trên phiếu NH.');
   return;
  }
  const control=field[0];
  // The genuine readonly Tendoo contact_name is set by React only after a
  // contact row has been selected. In R15 we waited for a second API lookup
  // forever despite that UI confirmation, blocking a second invoice in turn.
  // This only unlocks the native form click; the worker still verifies the
  // persisted supplier ID/name and exact purchase order after save.
  if(cleanName(control.value)===cleanName(name)&&
     (supplierUiChosen||supplierCreateSubmitted||supplierClickedIntent?.po===String(context.poId))){
    const hidden=control.closest('form')?.querySelector('input[name="supplier_id"],input[name="contact_id"]')?.value||'';
    const knownId=supplierLookupResult?.supplierId||supplierClickedIntent?.id||'';
    if(!hidden||!knownId||String(hidden)===String(knownId)){
      supplierFilled=true;
      await send({type:'autotax-ai-stage',stage:'AWAITING_CONFIRMATION',poId:context.poId,poCode:context.poCode});
      return;
    }
  }
  // A manual selection may have populated the readonly value already. Do not
  // reopen its popup; validate against the unique same-store API contact.
  if(!supplierCreateStarted&&cleanName(control.value)===cleanName(name)){
   const saved=await lookupNccOnce();
   if(saved?.ok&&saved.supplierId&&cleanName(saved.supplierName)===cleanName(name)){
    supplierClickedIntent={id:String(saved.supplierId),name:cleanName(name),po:String(context.poId)};
    if(supplierSelection(control,name,saved.supplierId)){
     supplierFilled=true;await send({type:'autotax-ai-stage',stage:'AWAITING_CONFIRMATION'});return;
    }
   }
  }
  if(supplierCreateStarted){
   const drawer=sellerNewDrawer();
   if(drawer){await saveSupplierDrawer(drawer,context);return}
   // Wait for the first-party POST, then ask its API for the saved supplier.
   if(supplierCreateSubmitted){
    const lookup=await lookupNccOnce();
    if(lookup?.ok&&lookup.supplierId){
      supplierCreateStarted=false;
      if(cleanName(control.value)===cleanName(lookup.supplierName)){
       supplierClickedIntent={id:String(lookup.supplierId),name:cleanName(lookup.supplierName),po:String(context.poId)};
       if(supplierSelection(control,lookup.supplierName,lookup.supplierId)){
        supplierFilled=true;await send({type:'autotax-ai-stage',stage:'AWAITING_CONFIRMATION'});
       }
      }
    }
    else if(Date.now()-supplierCreateAt>10000&&supplierAttempts%8===0)
     supplierDiagnosticOnce('Chưa xác nhận NCC vừa lưu trên Tendoo, không bấm Lưu lần hai.');
    return;
   }
   // A drawer is rendering after the real Tạo mới click; do not click the
   // underlying readonly field and dismiss it while React is mounting.
   if(Date.now()-supplierCreateAt<12000)return;
   supplierDiagnosticOnce('Tendoo chưa mở biểu mẫu NCC sau Tạo mới; cần kiểm tra thủ công.');
   return;
  }
  let picker=sellerSearchBox();
  if(!picker){
   if(Date.now()-supplierPickerSince<1300)return;
   supplierPickerSince=Date.now();supplierSearchAt=0;
   control.click();
   await sleep(210);picker=sellerSearchBox();
   if(!picker)return;
  }
  if(cleanName(picker.search.value)!==cleanName(name)){
   reactInput(picker.search,name);supplierSearchAt=Date.now();
   // Real Tendoo has a magnifier button beside the input; triggering its
   // normal search is necessary on builds without input-driven filtering.
   const magnifier=picker.root.querySelector('button.ant-input-search-button');
   magnifier?.click();return;
  }
  if(Date.now()-supplierSearchAt<350)return; // Wait for GET /contacts?search=.
  // The user's first-party recording proves this is the actual Tendoo picker.
  // Click a UNIQUE visible exact-name option immediately instead of blocking
  // the UI on a second background identity/API roundtrip. No financial commit
  // can follow until the exact supplier is independently reconciled.
  const visibleExact=exactSupplierRow(picker.root,name);
  if(visibleExact&&!supplierUiChosen){
   supplierUiChosen=true;supplierUiChosenAt=Date.now();
   visibleExact.click();return;
  }
  const server=await lookupNccOnce();
  if(!server?.ok){
   if(!server?.pending&&supplierAttempts%6===0)
    supplierDiagnosticOnce('Chưa xác minh được danh bạ NCC Tendoo: '+String(server?.error||'Chưa phản hồi'));
   return;
  }
  if(server.supplierId&&server.supplierName){
   // User might have selected the exact contact by hand before the next tick.
   // Require a unique verified API match and no mismatching hidden UUID.
   const currentId=(control.closest('form')?.querySelector('input[name="supplier_id"],input[name="contact_id"]')?.value||'').trim();
   if(cleanName(control.value)===cleanName(server.supplierName)&&
      (!currentId||currentId===String(server.supplierId))){
     supplierClickedIntent={id:String(server.supplierId),name:cleanName(server.supplierName),po:String(context.poId)};
     if(supplierSelection(control,server.supplierName,server.supplierId)){
       supplierFilled=true;
       await send({type:'autotax-ai-stage',stage:'AWAITING_CONFIRMATION'});
       return;
     }
   }
   const row=exactSupplierRow(picker.root,server.supplierName);
   if(row){
    supplierClickedIntent={id:String(server.supplierId),name:cleanName(server.supplierName),po:String(context.poId)};
    row.click();await sleep(220);
    if(supplierSelection(control,server.supplierName,server.supplierId)){
     supplierFilled=true;
     await send({type:'autotax-ai-stage',stage:'AWAITING_CONFIRMATION'});
    }
   }else if(supplierAttempts%6===0){
    // Refresh the first-party popover search after a newly saved contact;
    // never trigger a second CREATE when the API already has the supplier.
    picker.root.querySelector('button.ant-input-search-button')?.click();
   }
   return;
  }
  if(!server.missing)return;
  // A native UI selection is already pending: never create a duplicate NCC
  // merely because the extension's independent contacts lookup is stale.
  if(supplierUiChosen){
   if(supplierAttempts%12===0)supplierDiagnosticOnce('Đã chọn tên NCC trên Tendoo; đang đối soát ID nhà cung cấp trước khi hoàn thành.');
   return;
  }
  // Only genuinely absent contacts may open Tendoo's native Tạo mới drawer.
  // A failed/uncertain POST must not be retried on this invoice.
  if(supplierCreateSubmitted||supplierCreateStarted)return;
  const create=tendooNewContactButton(picker.root);
  if(create){
   supplierCreateStarted=true;supplierCreateAt=Date.now();
   create.click(); // Exactly the action recorded by the user.
  }
 }finally{fetchingSupplier=false}
}

// R6 NH form: use real, first-party Ant tax selectors (`lines.N.tax_snapshot.tax_name`).
// Do NOT use ticket AI rates as an accounting substitute for NH tax_snapshot.
let nhVatBusy=false,nhVatNextAt=0,nhVatAttempts=0,nhVatDone=false;
let nhVatMessage='',nhVatContextPo='';
const sameNH=(context)=>{
 const qs=new URLSearchParams(location.search);
 return location.pathname==='/goods/inventory/import-book'&&
   context?.poId&&String(qs.get('id')||'')===String(context.poId)&&
   context?.poCode&&String(qs.get('po_code')||'')===String(context.poCode);
};
function nhRows(){
 const selectors=[...document.querySelectorAll('[name^="lines."][name$=".tax_snapshot.tax_name"]')]
  .filter(visible);
 if(!selectors.length)return [];
 const items=selectors.map(select=>{
  // Observed Tendoo NH42 DOM: 9 TD cells, qty in TD3, VAT in TD5.
  // The named element is an Ant div, NOT an input/select tag.
  const tr=select.closest('tr');
  const cols=[...tr?.querySelectorAll(':scope > td')||[]];
  if(cols.length<8||!cols.includes(select.closest('td')))return null;
  const name=normalized(cols[0].querySelector('h5')||cols[0]);
  const quantity=globalThis.AutoTaxPriceVi?.parse(cols[2].querySelector('input')?.value||'');
  const value=String(select.querySelector('.ant-select-selection-item')?.getAttribute('title')||
    select.querySelector('.ant-select-selection-item')?.textContent||
    select.querySelector('.ant-select-selection-placeholder')?.textContent||'').trim();
  const index=Number(/^lines\.(\d+)\.tax_snapshot\.tax_name$/.exec(select.getAttribute('name')||'')?.[1]);
  return Number.isSafeInteger(index)&&Number.isFinite(quantity)&&quantity>0&&name?
    {select,cols,name,quantity,value,index}:null;
 });
 if(items.some(item=>!item)||new Set(items.map(item=>item.index)).size!==items.length)return [];
 return items.sort((a,b)=>a.index-b.index);
}
const manualTaxRows=new Set();
const normalizedName=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
 .replace(/đ/gi,'d').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
function rateLabel(s){
 const parsed=globalThis.AutoTaxTendooVat?.rate(s);
 if(!parsed)return null;
 if(parsed.kind==='percent')return parsed.value+'%';
 if(parsed.kind==='exempt')return 'Không chịu thuế';
 if(parsed.kind==='notdeclared')return 'Không tính thuế';
 return null;
}
function sourceForNH(item,source,assigned){
 const name=normalizedName(item.name);
 const eligible=source.map((line,i)=>({line,i})).filter(({line,i})=>
  !assigned.has(i)&&globalThis.AutoTaxPriceVi.equal(Number(line.quantity),item.quantity));
 const exact=eligible.filter(({line})=>normalizedName(line.name)===name);
 if(exact.length===1)return exact[0];
 const close=eligible.filter(({line})=>{
  const a=normalizedName(line.name);
  return a&&name&&(name.startsWith(a+' ')||a.startsWith(name+' '));
 });
 return close.length===1?close[0]:null;
}
function nhVatPlan(source,rows){
 if(!Array.isArray(source)||!source.length||rows.length!==source.length)
  return {ok:false,reason:'Số dòng trên phiếu NH khác hóa đơn gốc; vui lòng chọn thuế bằng tay.'};
 const used=new Set(),plan=[];
 for(const item of rows){
  const found=sourceForNH(item,source,used);
  if(!found)return {ok:false,reason:'Chưa đối chiếu duy nhất được tên và số lượng dòng NH với hóa đơn.'};
  const wanted=rateLabel(found.line.vatRate);
  if(!wanted)return {ok:false,reason:'Hóa đơn thiếu thuế suất ở dòng '+item.name+'. Không tự chọn 0%.'};
  used.add(found.i);
  if(item.value&&item.value!==wanted&&item.value!=='Chọn'&&manualTaxRows.has(item.index))
   return {ok:false,reason:'Người dùng đã chọn thuế '+item.value+' ở dòng '+item.name+'; không ghi đè.'};
  plan.push({...item,wanted});
 }
 return {ok:used.size===source.length,plan};
}
function visibleTaxOptions(select){
 // rc-select uses a portal. Several historical Ant dropdowns remain in DOM;
 // choose the LIVE one bound to this row's aria-controls / rc_select_N_list.
 const combobox=select.querySelector('input[role="combobox"]');
 const listId=combobox?.getAttribute('aria-controls')||combobox?.getAttribute('aria-owns');
 const roots=[...document.querySelectorAll('.ant-select-dropdown')]
  .filter(visible).filter(el=>!el.classList.contains('ant-select-dropdown-hidden'));
 const scoped=roots.filter(root=>listId&&!!root.querySelector('[id="'+listId+'"]'));
 const active=scoped.length?scoped:roots.filter(root=>root.querySelector('[role="listbox"]'));
 if(active.length!==1)return [];
 return [...active[0].querySelectorAll('.ant-select-item-option')]
  .filter(visible).filter(node=>node.getAttribute('aria-disabled')!=='true');
}
async function clickNHVat(item,wanted,context){
 if(!sameNH(context)||manualTaxRows.has(item.index))return false;
 const fresh=nhRows().find(row=>row.index===item.index);
 if(!fresh||fresh.value===wanted)return fresh?.value===wanted;
 const trigger=fresh.select.querySelector('.ant-select-selector');
 if(!trigger||!visible(trigger))return false;
 trigger.click();
 for(let i=0;i<12;i++){
  if(!sameNH(context)||manualTaxRows.has(item.index))return false;
  await sleep(170);
  const options=visibleTaxOptions(fresh.select);
  const candidates=options.filter(node=>cleanName(node.getAttribute('title')||node.textContent)===cleanName(wanted));
  if(candidates.length!==1)continue;
  candidates[0].click();
  for(let j=0;j<8;j++){
   await sleep(150);
   const updated=nhRows().find(row=>row.index===item.index);
   if(updated?.value===wanted)return true;
  }
  return false;
 }
 return false;
}
// A human-edited VAT value must win over automation. React dropdown pointer
// selections initiated by AutoTax are untrusted synthetic clicks.
document.addEventListener('click',event=>{
 if(!event.isTrusted||location.pathname!=='/goods/inventory/import-book')return;
 const row=event.target?.closest?.('[name^="lines."][name$=".tax_snapshot.tax_name"]');
 const m=/^lines\.(\d+)\.tax_snapshot\.tax_name$/.exec(row?.getAttribute('name')||'');
 if(m)manualTaxRows.add(Number(m[1]));
},true);
async function fillVATOnNH(){
 if(location.pathname!=='/goods/inventory/import-book'||nhVatBusy||nhVatDone||
   Date.now()<nhVatNextAt||nhVatAttempts>=28)return;
 nhVatBusy=true;nhVatAttempts++;nhVatNextAt=Date.now()+950;
 try{
  const context=await currentOrderContext();
  if(!context?.ok||!sameNH(context)||!Array.isArray(context.invoiceLines)||
     !context.invoiceLines.length)return;
  const rows=nhRows();if(!rows.length)return;
  const result=nhVatPlan(context.invoiceLines,rows);
  if(!result.ok){
   if(result.reason&&result.reason!==nhVatMessage){nhVatMessage=result.reason;showPriceAlert('NH Thuế GTGT: '+result.reason)}
   return;
  }
  const pending=result.plan.filter(item=>item.value!==item.wanted);
  if(!pending.length){nhVatDone=true;return}
  // One native selection per pass: allow React to recalculate and repaint.
  const item=pending[0];
  const changed=await clickNHVat(item,item.wanted,context);
  if(!changed&&nhVatAttempts%7===0)showPriceAlert(
   'NH: Chưa chọn được thuế '+item.wanted+' cho '+item.name+'. Vui lòng chọn trực tiếp; AutoTax không tự bấm Lưu nháp/Nhập hàng.');
 }catch(error){
  if(nhVatAttempts%8===0)showPriceAlert('NH: Chưa xác minh được Thuế GTGT: '+String(error?.message||error).slice(0,140));
 }finally{nhVatBusy=false}
}


// TEST28-R8 NH completion. Content script only uses Tendoo's native form
// controls; the background never issues an unverified independent PUT.
let finishBusy=false,finishLocked=false,lastFinishAt=0;
let discountBusy=false,discountManual=false,discountApplied=false,discountAttempt=0;
let lastDraftPopupPo='',checkingVerifiedAt=0,displayingTicketNotice=false;
const NH_PATH='/goods/inventory/import-book';
const NH_MONEY=globalThis.AutoTaxTendooMoneyR8;
const invoiceDiscountFieldSelectors=[
 'input[name="discount_amount"]',
 'input[name="order_metadata.discount_value"]',
 'input[name="additional_info.discount_value"]',
 'input[name="discount_value"]'
];
function visibleNHScope(){
 const roots=[...document.querySelectorAll('.ant-drawer:not([aria-hidden="true"]),[role="dialog"],form')]
  .filter(visible).filter(root=>!!root.querySelector('input[name="contact_name"],'+
    '[name^="lines."][name$=".tax_snapshot.tax_name"]'));
 return roots.sort((a,b)=>String(a.innerText||'').length-String(b.innerText||'').length)[0]||document;
}
function discountControl(scope){
 const direct=invoiceDiscountFieldSelectors.flatMap(sel=>[...scope.querySelectorAll(sel)])
  .filter(node=>visible(node)&&!node.readOnly&&!node.disabled&&!node.closest('tr'));
 if(direct.length===1)return direct[0];
 if(direct.length>1)return null;
 const labels=[...scope.querySelectorAll('label,span,strong')].filter(visible)
  .filter(node=>/^(giảm giá|chiết khấu)(?:\s*\(.*\))?\s*:??$/i.test(normalized(node)));
 const candidates=[];
 for(const label of labels){
  if(label.closest('tr,table'))continue;
  const box=label.closest('.ant-form-item,.form-group,.form-item,[role="group"]')||label.parentElement;
  const inputs=[...box?.querySelectorAll('input:not([type="hidden"])')||[]]
   .filter(visible).filter(node=>!node.readOnly&&!node.disabled&&!node.closest('tr'));
  if(inputs.length===1)candidates.push(inputs[0]);
 }
 return [...new Set(candidates)].length===1?candidates[0]:null;
}
async function ensureDiscount(context){
 if(discountBusy||discountManual)return false;
 const sourceLines=Array.isArray(context.invoiceLines)?context.invoiceLines:[];
 const discountedLines=sourceLines.filter(line=>Number.isSafeInteger(line.discount)&&line.discount>0);
 if(discountedLines.length){
  // Prefer precise per-line discounts when the original XML supplies them;
  // do NOT also apply TTCKTMai a second time at order level.
  const rows=nhRows(),assigned=new Set();
  if(rows.length!==sourceLines.length)return false;
  for(const row of rows){
   const found=sourceForNH(row,sourceLines,assigned);
   if(!found)return false;
   assigned.add(found.i);
   if(!found.line.discount)continue;
   const input=row.select.closest('tr')?.querySelector(
     'input[name="lines.'+row.index+'.line_metadata.discount_value"]');
   if(!input||!visible(input)||input.readOnly||input.disabled){
    if(++discountAttempt===4)showPriceAlert('Hóa đơn có chiết khấu từng dòng nhưng phiếu NH chưa mở ô giảm giá tương ứng. Cần xem lại trước khi hoàn tất.');
    return false;
   }
   const money=NH_MONEY.dong(input.value);
   if(money!==found.line.discount){
    if(money!==null&&money!==0)return false;
    const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
    if(!setter)return false;
    const display=NH_MONEY.display(found.line.discount).replace(/\s*đ$/,'');
    setter.call(input,display);
    input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:display}));
    input.dispatchEvent(new Event('change',{bubbles:true}));input.blur();
    return false; // Wait for React to recalculate; verify on the next pass.
   }
  }
  return true;
 }
 const need=context.invoiceDiscount;
 if(need===null||need===undefined||need===0)return true;
 if(!Number.isSafeInteger(need)||need<0)return false;
 const field=discountControl(visibleNHScope());
 if(!field){
  if(++discountAttempt===4)showPriceAlert('NH có giảm giá trên hóa đơn nhưng chưa tìm được đúng ô Giảm giá/Chiết khấu của Tendoo; dừng tự nhập để tránh lệch tiền.');
  return false;
 }
 const current=NH_MONEY?.dong(field.value);
 if(current===need){discountApplied=true;return true}
 if(discountApplied||discountManual)return false;
 if(current!==0&&current!==null){
  showPriceAlert('Tendoo đã có mức Giảm giá khác với hóa đơn; cần đối chiếu thủ công.');
  return false;
 }
 discountBusy=true;
 try{
  // If the form is currently in percentage mode, never insert VND into it.
  const group=field.closest('.ant-form-item,.form-group,[role="group"]')||field.parentElement;
  const caption=String(group?.textContent||'').slice(0,120);
  if(/%|theo phần trăm/i.test(caption)&&!/đ|vnd/i.test(caption))return false;
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
  if(!setter)return false;
  const txt=NH_MONEY.display(need).replace(/\s*đ$/,'');
  field.focus();setter.call(field,txt);
  field.dispatchEvent(new InputEvent('input',{bubbles:true,data:txt,inputType:'insertText'}));
  field.dispatchEvent(new Event('change',{bubbles:true}));field.blur();
  await sleep(380);
  discountApplied=true;
  return NH_MONEY.dong(field.value)===need;
 }finally{discountBusy=false}
}
// Parse the *bottom* Tendoo total from the active NH form, not the ticket
// subtotal or the invoice source. Do not guess if multiple totals disagree.
function nhBottomTotal(){
 const scope=visibleNHScope(),roots=[scope];
 const exact=[...scope.querySelectorAll('span,label,strong,b,p,div')]
  .filter(visible).filter(n=>n.children.length<3&&/^tổng\s*cộng\s*:??$/i.test(normalized(n)));
 const values=[];
 for(const node of exact){
  for(let parent=node.parentElement,depth=0;parent&&depth<3;parent=parent.parentElement,depth++){
   const full=normalized(parent);
   if(full.length>190)break;
   const after=full.slice(full.toLowerCase().indexOf('tổng cộng')+'tổng cộng'.length)
     .trim().replace(/^:/,'').trim();
   const m=/^([\d][\d.,\s\u00a0]*)(?:\s*(?:đ|₫|vnd))?(?:$|\s)/i.exec(after);
   const amount=m?NH_MONEY.dong(m[1].trim()):null;
   if(amount!==null){values.push(amount);break}
  }
 }
 // Some Tendoo builds render "Tổng cộng: 123.456 đ" in a single span.
 for(const node of scope.querySelectorAll('span,strong,b,p')){
  if(!visible(node)||node.children.length>0)continue;
  const m=/^tổng\s*cộng\s*:?\s*([\d][\d.,\s\u00a0]*)(?:\s*(?:đ|₫|vnd))?$/i.exec(normalized(node));
  const amount=m?NH_MONEY.dong(m[1].trim()):null;
  if(amount!==null)values.push(amount);
 }
 const unique=[...new Set(values)];
 return unique.length===1?unique[0]:null;
}
function firstActionButton(mode){
 const scope=visibleNHScope();
 const label=mode==='IMPORT'?/^(?:hoàn thành|nhập hàng|hoàn thành nhập hàng)$/i:
  /^(?:lưu nháp|lưu bản nháp)$/i;
 const candidates=[...scope.querySelectorAll('button,[role="button"]')]
  .filter(visible).filter(b=>!b.closest('[aria-hidden="true"]')&&label.test(normalized(b)));
 return candidates.length===1?candidates[0]:null;
}
const LINK_NEEDED_TEXT='Thiếu liên kết sản phẩm.\nAnh chi vui lòng liên kết hoặc tạo thêm sản phẩm.\nSau đó tiếp tụ bấm nút Tạo phiếu nhập.\nAI sẽ lo phần còn lại /-showlove';
let linkNoticeTicket='';
function detailNotice(message,kind='warning'){
 if(typeof document.createElement!=='function')return;
 let box=document.getElementById('autotax-ai-nh-notice');
 if(box){box.querySelector('[data-text]').textContent=message;box.dataset.kind=kind;return}
 box=document.createElement('div');box.id='autotax-ai-nh-notice';
 box.className='autotax-red-notice';box.dataset.kind=kind;
 box.setAttribute('role','alertdialog');box.setAttribute('aria-modal','false');
 const title=document.createElement('strong');title.dataset.title='1';title.textContent='Thông báo AutoTax · Tendoo';
 const txt=document.createElement('p');txt.dataset.text='1';txt.textContent=message;
 const close=document.createElement('button');close.type='button';close.dataset.close='1';close.textContent='Đóng';
 close.addEventListener('click',()=>box.remove());box.append(title,txt,close);
 (document.body||document.documentElement).appendChild(box);
}
function announceDraft(amount){
 if(!amount?.ok||amount.difference===0)return;
 const id=new URLSearchParams(location.search).get('id')||'';
 if(lastDraftPopupPo===id)return;
 lastDraftPopupPo=id;
 detailNotice('Đã lưu nháp, chờ xác nhận. Tổng trên hóa đơn: '+NH_MONEY.display(amount.invoice)+
  '. Tổng Tendoo: '+NH_MONEY.display(amount.tendoo)+
  '. Chênh lệch: '+NH_MONEY.display(Math.abs(amount.difference))+
  '. Vui lòng kiểm tra lại trước khi bấm Hoàn thành.');
}
async function verifyAfterNativeClick(expectedPo){
 for(const ms of [2000,5200,9500,16000]){
  setTimeout(async()=>{
   if(Date.now()<checkingVerifiedAt+700)return;
   checkingVerifiedAt=Date.now();
   const response=await send({type:'autotax-ai-check-current'});
   if(!response?.ok||response.poId!==expectedPo)return;
   if(response.state==='DRAFT_SAVED'){
    const amount=NH_MONEY.decide(response.invoiceTotal,response.tendooTotal);
    announceDraft(amount);
   }else if(response.state==='COMPLETE_UNVERIFIED'){
    showPriceAlert('Tendoo chưa xác minh đủ thông tin trên phiếu sau thao tác Lưu/Hoàn thành. Anh kiểm tra phiếu NH.');
   }
  },ms);
 }
}
// Tendoo shows a SECOND, native financial confirmation after Hoàn thành:
// the large red button is 'Xác nhận & cập nhật phiếu'. R15 stopped here.
// Never click a generic red button, an unrelated order, or a mismatched amount.
function confirmPaymentDialog(){
 const options=[...document.querySelectorAll('.ant-modal-content,.ant-modal-wrap,.ant-drawer-content,[role="dialog"]')]
  .filter(visible).filter(root=>/xác\s*nhận\s*thanh\s*toán/i.test(normalized(root).slice(0,160)));
 return options.sort((a,b)=>a.querySelectorAll('*').length-b.querySelectorAll('*').length)[0]||null;
}
async function maybeConfirmNativePayment(){
 const pending=pendingPayment;
 if(!pending||confirmingPayment||confirmedPaymentPo===pending.poId||
    location.pathname!==NH_PATH||Date.now()-pending.at>40000)return;
 const qs=new URLSearchParams(location.search);
 if(qs.get('id')!==pending.poId||qs.get('po_code')!==pending.poCode)return;
 const dialog=confirmPaymentDialog();if(!dialog)return;
 const buttons=[...dialog.querySelectorAll('button')].filter(visible)
  .filter(b=>/^xác\s*nhận\s*&\s*cập\s*nhật\s*phiếu$/i.test(normalized(b)));
 if(buttons.length!==1)return;
 confirmingPayment=true;
 try{
  const ctx=await currentOrderContext();
  if(!ctx?.ok||!sameNH(ctx)||ctx.poId!==pending.poId||ctx.poCode!==pending.poCode||
     ctx.jobState==='IMPORTED'||ctx.jobState==='CANCELLED')return;
  // Native payment window may appear after a user clicked Hoàn thành.
  // Automatic commit is allowed only when the exact invoice amount was
  // checked against the NH total BEFORE the first native button click.
  if(!pending.manual){
   if(!Number.isSafeInteger(pending.total)||pending.total!==ctx.invoiceTotal)return;
   const amounts=(normalized(dialog).match(/(?:\d{1,3}(?:[.\s]\d{3})+|\d+)\s*(?:đ|₫)/gi)||[])
     .map(s=>NH_MONEY.dong(s)).filter(Number.isSafeInteger);
   if(!amounts.includes(pending.total))return;
  }else{
   // For a human-initiated order, never silently click the final payment
   // confirmation; recognize the human's own click and reconcile the API.
   return;
  }
  // Avoid two scripts or mutation observers double-submitting the payment.
  confirmedPaymentPo=pending.poId;
  buttons[0].click();
  void send({type:'autotax-ai-stage',stage:'USER_IMPORT',poId:pending.poId,poCode:pending.poCode});
  void verifyAfterNativeClick(pending.poId);
 }finally{confirmingPayment=false}
}
async function maybeFinishNH(){
 if(location.pathname!==NH_PATH||finishBusy||finishLocked||Date.now()-lastFinishAt<1100||
    !supplierFilled||discountBusy)return;
 finishBusy=true;lastFinishAt=Date.now();
 try{
  const ctx=await currentOrderContext();
  if(!ctx?.ok||!sameNH(ctx)||ctx.jobState==='DRAFT_SAVED'||ctx.jobState==='IMPORTED')return;
  if(ctx.invoiceCurrency!=='VND'){
   showPriceAlert('Đơn vị tiền tệ hóa đơn không phải VND; không tự chốt phiếu NH.');return;
  }
  const discountReady=await ensureDiscount(ctx);
  // Tendoo already assigns VAT: do not touch or wait for tax dropdowns.
  // Only the original invoice versus NH bottom total determines final action.
  await sleep(380);
  if(!sameNH(ctx)||!supplierFilled)return;
  const uiTotal=nhBottomTotal();
  const amount=NH_MONEY.decide(ctx.invoiceTotal,uiTotal);
  if(!amount.ok){
   showPriceAlert('Chưa xác định được đúng dòng Tổng cộng ở góc dưới phiếu NH. AutoTax không tự bấm Hoàn thành.');return;
  }
  // Unverified discount may still be safely saved as a draft when the
  // resulting total differs; NEVER complete an uncertain-discount order.
  if(!discountReady&&amount.difference===0){
   showPriceAlert('Hóa đơn có Giảm giá chưa xác minh trên NH; không tự Hoàn thành.');return;
  }
  const action=discountReady&&amount.action==='IMPORT'?'IMPORT':'DRAFT';
  const btn=firstActionButton(action);
  if(!btn){
   showPriceAlert('Không tìm được duy nhất nút '+(action==='IMPORT'?'Hoàn thành':'Lưu nháp')+' trên phiếu NH.');return;
  }
  // Enforce the same total against the immutable invoice source in worker.
  const stamped=await send({type:'autotax-ai-stage',stage:action==='IMPORT'?'AUTO_IMPORT':'AUTO_DRAFT',
   poId:ctx.poId,poCode:ctx.poCode,tendooTotal:amount.tendoo});
  if(!stamped?.ok)return;
  finishLocked=true;
  if(action==='IMPORT')pendingPayment={poId:ctx.poId,poCode:ctx.poCode,manual:false,
    total:amount.tendoo,at:Date.now()};
  btn.click(); // First-party Tendoo form action; payment confirmation follows.
  // Tendoo reuses the same hidden modal and only toggles its style. A childList
  // observer will NOT see it reopen for NH #2; check after the native click.
  if(action==='IMPORT')for(const ms of [120,380,900,1800])
   setTimeout(()=>void maybeConfirmNativePayment().catch(()=>{}),ms);
  await verifyAfterNativeClick(ctx.poId);
 }catch(error){showPriceAlert('NH tự động dừng: '+String(error?.message||error).slice(0,170))}
 finally{finishBusy=false}
}

document.addEventListener('input',event=>{
 if(event.isTrusted&&location.pathname===NH_PATH&&
    invoiceDiscountFieldSelectors.some(sel=>event.target?.matches?.(sel)))
  discountManual=true;
},true);
let noticeCheckedUrl='',noticeCheckedAt=0,noticeAttempts=0;
async function checkTicketDeleteNotice(){
 if(location.pathname!==NH_PATH)return;
 if(noticeCheckedUrl!==location.href){
  noticeCheckedUrl=location.href;noticeAttempts=0;noticeCheckedAt=0;
 }
 if(noticeAttempts>=14||Date.now()-noticeCheckedAt<1100)return;
 noticeCheckedAt=Date.now();noticeAttempts++;
 const message=await send({type:'autotax-ai-notice'});
 if(message?.ok&&message.code==='ORDER_DELETED'){
  noticeAttempts=99;detailNotice('Đã xoá đơn nhập hàng thành công','deleted');
 }else if(message?.ok&&message.code==='TICKET_DELETED'){
  noticeAttempts=99;
  detailNotice('Đã xóa ticket AI Tendoo thành công. Sổ nhập hàng đã được mở.','success');
 }else if(message?.ok&&message.code==='DRAFT_MISMATCH'){
  noticeAttempts=99;
  const amount=NH_MONEY.decide(message.invoiceTotal,message.tendooTotal);
  announceDraft(amount);
 }
}
function track(){
 if(location.href!==lastUrl){
  if(location.pathname!=='/ai-import-stock')listCollapseDone=false;
  lastUrl=location.href;lastCheckAt=0;resolvedSupplier=null;supplierResolveBusy=false; supplierAttempts=0;
  supplierFilled=false;fetchingSupplier=false;supplierClickedIntent=null;manualClickAt=0;
  supplierPickerSince=0;supplierQuery='';supplierDiagnostic='';supplierNoticeAt=0;aiContextMemo=null;
  supplierPickerBaseline=new Set();supplierInputBaseline=new Set();supplierSearchControl=null;
  supplierPickerOriginPo='';supplierPickerOpenedAt=0;
  supplierLookupAt=0;supplierLookupResult=null;supplierCreateStarted=false;
  supplierCreateSubmitted=false;supplierCreateAt=0;supplierSearchAt=0;
  supplierUiChosen=false;supplierUiChosenAt=0;
  nhVatBusy=false;nhVatNextAt=0;nhVatAttempts=0;nhVatDone=false;nhVatMessage='';manualTaxRows.clear();
  finishBusy=false;finishLocked=false;lastFinishAt=0;discountBusy=false;discountManual=false;discountApplied=false;discountAttempt=0;lastDraftPopupPo='';
  pendingPayment=null;confirmingPayment=false;confirmedPaymentPo='';
  if(ticketId())priceReviewNeeded=false;
  // R18API: never downgrade persisted NH/Ticket states on navigation.
  document.querySelector('#autotax-ai-nh-notice[data-kind="linking"]')?.remove();
  if(ticketId()){automaticCreated=false;createButtonMissing=0;lastLinkStage='';linkNoticeTicket=''}
  else managedTicket=false;
 }
 collapse();
 if(ticketId()){
  void inspectTicket().catch(()=>{});
 }else if(location.pathname==='/goods/inventory/import-book'){
  // R17API: NH completion is owned by authenticated background API, not DOM clicks.
  // The UI remains available for user inspection/manual action.
  // Do not trigger the visual automation in this build.
  void checkTicketDeleteNotice().catch(()=>{});
 }
}
track();new MutationObserver(track).observe(document.documentElement,{childList:true,subtree:true});
setInterval(track,1300);
})();
