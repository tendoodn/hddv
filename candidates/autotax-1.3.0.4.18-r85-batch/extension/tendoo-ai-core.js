/* TEST9: AI stock-ticket coordinator. Keeps PDF rendering unchanged.
 * All committed inventory actions remain explicit user actions in Tendoo.
 * Scoped by account, GDT MST, store identity and invoice key; no PDF saved to Supabase. */
(()=>{'use strict';
const journal=globalThis.AutoTaxAiJournal;
const flow=globalThis.AutoTaxTendooOrderState;
const OPEN_COMPLETED_PREF='autotax_tendoo_open_completed_v1';
const shouldAutoOpen=async state=>state!=='IMPORTED'||(await chrome.storage.local.get(OPEN_COMPLETED_PREF))[OPEN_COMPLETED_PREF]!==false;
const isPng=b=>b instanceof Uint8Array&&b.length>=33&&b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10;
const identity=(row,q)=>JSON.stringify([q.userId,q.mst,String(row.key||''),String(row.nbmst||''),String(row.khhdon||''),String(row.shdon??'')]);
const ticketUrl=n=>{if(!/^\d{1,14}$/.test(String(n||'')))throw Error('Ticket Tendoo không hợp lệ.');return 'https://seller-v3.tendoo.vn/ai-import-stock/ticket/'+n};
const orderUrl=o=>{if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(String(o?.poId||'')))throw Error('ID phiếu Tendoo không hợp lệ.');const u=new URL('https://seller-v3.tendoo.vn/goods/inventory/import-book');u.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',id:o.poId,po_code:String(o.poCode||'')});return u.href};
const read=journal.read;
const get=async(row,q)=>(await read())[identity(row,q)]||null;
const reconcile=(q,jobKeys)=>chrome.runtime.sendMessage({
 type:'autotax-ai-reconcile-jobs',userId:q.userId,mst:q.mst,jobKeys
});
async function reconcileRows(q,rows,canContinue=()=>true){
 if(!q?.userId||!q.mst||!rows.length)return;
 const [jobs,data]=await Promise.all([read(),chrome.storage.local.get('autotax_demo_tendoo_draft_state_v10')]);
 const history=data.autotax_demo_tendoo_draft_state_v10||{};
 const jobKeys=[],legacyKeys=[];
 for(const row of rows){
  if(!row?.key||row.kind!=='purchase')continue;
  const key=identity(row,q),job=jobs[key];
  if(job&&job.state!=='CANCELLED'&&(job.ticketId||job.poId))jobKeys.push(key);
  const receipt=history[[q.userId,q.mst,row.key].join('::')];
  if(receipt?.poId&&receipt.state!=='IMPORT_CANCELED')legacyKeys.push(String(row.key));
 }
 const count=Math.max(jobKeys.length,legacyKeys.length);
 for(let start=0;start<count&&canContinue();start+=100){
  const result=await chrome.runtime.sendMessage({type:'autotax-ai-reconcile-jobs',userId:q.userId,mst:q.mst,
   jobKeys:jobKeys.slice(start,start+100),legacyKeys:legacyKeys.slice(start,start+100)});
  if(!result?.ok)break;
 }
}
async function openTrackedTicket(key,job){
 const url=ticketUrl(job.ticketId);
 const tab=await chrome.tabs.create({url:'about:blank',active:false});
 try{
  const {applied}=await journal.update(key,current=>flow.canOpenTicket(current)&&
   current.ticketId===job.ticketId?{...current,tabId:tab.id}:null);
  if(!applied)throw Error('Ticket vừa thay đổi. Hãy kiểm tra lại trạng thái.');
  await chrome.tabs.update(tab.id,{url,active:true});
 }catch(error){
  await chrome.tabs.remove(tab.id).catch(()=>{});
  throw error;
 }
}
const safeFilename=(row,head)=>globalThis.AutoTaxPdfNames.pngName(row,head);
const show=(dialog,message)=>{if(!dialog)return;const status=dialog.querySelector('#autotaxAiProgressStatus');if(status)status.textContent=message;
 // Never pop an AI ticket/progress modal on a fully linked import;
 // only the real Tendoo ticket (missing SKU) or NH (ready) opens.
};
async function verify(q){
 const ent=await chrome.runtime.sendMessage({type:'autotax-tendoo-entitlement-check',userId:q.userId,mst:q.mst});
 if(!ent?.allowed)throw Error(ent?.reason||'Tài khoản chưa có quyền TENDOO365.');
 const confirmed=await chrome.runtime.sendMessage({type:'autotax-tendoo-identity-verify',userId:q.userId,mst:q.mst});
 if(!confirmed?.ok)throw Error(confirmed?.error||'Tên và SĐT cửa hàng Tendoo chưa khớp liên kết.');
 return confirmed;
}
const pack=bytes=>{let b='';for(let i=0;i<bytes.length;i+=32768)b+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(b)};
async function start(invoice,q,{status=()=>{},dialog=null,batch=null}={}){
 const row=invoice.row,key=identity(row,q);
 if(dialog){
  dialog.dataset.aiJobKey=key;
  // A previous invoice may have green steps despite its DOM being reused.
  window.AutoTaxAiProgressRender?.('NOT_STARTED');
 }
 show(dialog,'Đang xác minh quyền sử dụng và cửa hàng Tendoo…');
 try{
  const confirmed=await verify(q);
  if(batch&&(confirmed.accountId!==batch.accountId||confirmed.storeId!==batch.storeId))
   throw Error('Cửa hàng hoặc tài khoản Tendoo đã thay đổi.');
 }catch(error){
  show(dialog,'Chưa xác minh được quyền hoặc cửa hàng Tendoo: '+String(error?.message||error));
  throw batch?batch.contextError(error):error;
 } // Always check current Tendoo business/store before resume.
 const allowOpen=async state=>!batch&&await shouldAutoOpen(state);
 const target=batch?{expectedAccountId:batch.accountId,expectedStoreId:batch.storeId}:{};
 let old=await get(row,q);
 // TEST22 stored a *known pre-upload validation rejection* as an uncertain
 // upload. Only this exact recorded rejection (with no ticket/order) may be
 // safely reclassified: no AI upload or ticket mutation was reached.
 if(old?.state==='UPLOAD_UNCERTAIN'&&!old.ticketId&&!old.poId&&
    /^(?:Tendoo không xác nhận ảnh PNG hợp lệ|Tendoo từ chối PNG trước khi upload:)/i.test(String(old.diagnostic||''))){
  const {job}=await journal.update(key,current=>
   current?.state==='UPLOAD_UNCERTAIN'&&!current.ticketId&&!current.poId&&current.diagnostic===old.diagnostic?
    {...current,state:'PNG_REJECTED',updatedAt:Date.now()}:null);
  old=job;
 }

 if(old&&['IMPORTED','COMPLETE_UNVERIFIED'].includes(old.state))
  throw Error('Phiếu đã được tạo hoặc cần đối soát, không được tạo phiếu mới trùng.');
 if(old?.state!=='CANCELLED'&&old?.poId){
  // A user may have completed a draft while the addon was closed. Always
  // check Tendoo server before opening, NEVER start a new PNG/ticket.
  // The resumable worker reads the exact order before it can write.
  if(!flow.canResume(old)){
   await reconcile(q,[key]).catch(()=>null);
   old=await get(row,q)||old;
  }
  if(['DRAFT_SAVED','IMPORTED'].includes(old.state)){
   if(await allowOpen(old.state))await chrome.tabs.create({url:orderUrl(old),active:true});
   status(old.state==='IMPORTED'?'Đã nhập hàng.':'Đã lưu nháp: mở phiếu NH.');
  }else if(flow.canResume(old)){
   status('Đã có '+old.poCode+'. Đang tiếp tục xử lý API trên chính NH này, không tạo NH mới.');
   if(batch)await batch.checkQueue();
   const resumed=await chrome.runtime.sendMessage({type:'autotax-ai-resume-existing-nh',
    jobKey:key,userId:q.userId,mst:q.mst,...target}).catch(e=>({ok:false,error:e?.message}));
   if(resumed?.ok&&['DRAFT_SAVED','IMPORTED'].includes(resumed.finalState)){
    if(await allowOpen(resumed.finalState))await chrome.tabs.create({url:orderUrl(old),active:true});
    status(resumed.finalState==='IMPORTED'?'Đã nhập hàng.':'Đã lưu nháp.');
   }else status(String(resumed?.error||'Chưa xác minh lưu/nhập NH.').slice(0,220));
  }else status('Đã tạo NH '+old.poCode+'; đang chờ xác minh, không tạo trùng.');
  return;
 }
 if(old?.state!=='CANCELLED'&&old?.ticketId){
  // Never open a ticket unless the server confirms that SKU are missing.
  if(old.createNhAttempt||old.state==='CREATING_ORDER'){
   status('NH đã được yêu cầu. Đang đối chiếu kết quả, không mở ticket hoặc tạo trùng.');return;
  }
  const check=await chrome.runtime.sendMessage({type:'autotax-ai-ticket-recheck',
   userId:q.userId,mst:q.mst,jobKey:key}).catch(()=>null);
  // A previously missing-SKU ticket stays paused until the user clicks
  // Tendoo's own Create-NH button. Reopening AutoTax NEVER runs this POST.
  if(!check?.ok||!Number.isInteger(check.total)||!Number.isInteger(check.linked)){
   status('Tendoo chưa xác minh số SKU; không tạo phiếu hoặc mở NH.');return;
  }
  if(!check.allLinked||check.requiresManualClick){
   await journal.update(key,current=>current?.ticketId===old.ticketId&&!current.poId&&!current.manualLinkRequired?
    {...current,manualLinkRequired:true,updatedAt:Date.now()}:null);
  }else if(['TICKET_READY','TICKET_ALL_LINKED'].includes(old.state)&&!old.manualLinkRequired){
   // A verified all-linked ticket is not a manual-link task. Skip the ticket tab.
   if(batch)await batch.checkQueue();
   const created=await chrome.runtime.sendMessage({type:'autotax-ai-create-nh',
    jobKey:key,userId:q.userId,mst:q.mst,...target}).catch(e=>({ok:false,error:e?.message}));
   if(created?.ok&&['DRAFT_SAVED','IMPORTED'].includes(created.finalState)&&
      await allowOpen(created.finalState))
    await chrome.tabs.create({url:orderUrl(created),active:true});
   status(created?.finalState==='IMPORTED'?'Đã nhập hàng.':
     created?.finalState==='DRAFT_SAVED'?'Đã lưu nháp.':
     'Đã liên kết đủ; '+String(created?.error||created?.finalError||'đang đối soát API').slice(0,155));
   return;
  }
  if(batch){status('Ticket cần kiểm tra liên kết SKU trên Tendoo.');return;}
  await openTrackedTicket(key,old);
  status(check.allLinked?'Đã liên kết đủ sau khi liên kết thủ công: chờ anh bấm Tạo phiếu nhập.':
    'Chưa liên kết '+(check.total-check.linked)+'/'+check.total+' sản phẩm; mở ticket để liên kết.');return;
 }
 if(old?.state!=='CANCELLED'&&['UPLOADING','VALIDATING_PDF','UPLOADING_AI','CREATING_TICKET','EXTRACTING','EXTRACTION_UNCERTAIN','UPLOAD_UNCERTAIN','PENDING_TICKET'].includes(old?.state)){
  if(!batch&&Number.isInteger(old.tabId)){try{await chrome.tabs.update(old.tabId,{active:true});status('Đang chờ ticket từ lượt trước. Không upload lại để tránh trùng.');return;}catch{}}
  throw Error('Lượt trước chưa rõ đã tạo ticket hay chưa. Hãy kiểm tra trên Tendoo trước khi tạo lại.');
 }
 show(dialog,'Đang dựng ảnh PNG từ bố cục hóa đơn và xác minh Tendoo…');
 // Convert the TEST10 invoice drawing commands to a sharp A4 PNG for AI.
 // Do not change the regular PDF download/preview or original issuer PDF.
 const full=await window.HDDT.fetchInvoice(row);
 if(!full?.head||!Array.isArray(full.lines)||!full.lines.length)throw Error('Thiếu chi tiết hóa đơn để dựng PDF.');
 const seller=String(full.head.nbmst||row.nbmst||'').replace(/\D/g,'');
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(seller))throw Error('Chưa xác định được MST người bán.');
 const normalized={...row,nbmst:seller};
 // TEST10 layout, text and number punctuation are preserved for Tendoo OCR.
 // The decorative PDF renderer remains available for viewing/downloading.
 const bytes=await window.PdfAiBaseline.buildInvoicePng(normalized,full,window.HDDT.originalLookup(row,full.head));
 if(!isPng(bytes)||bytes.length>8*1024*1024)throw Error('Ảnh PNG hóa đơn không hợp lệ hoặc lớn hơn 8 MB.');
 const filename=safeFilename(normalized,full.head);
 if(batch)await batch.checkQueue();
 const prepared={key,userId:q.userId,mst:q.mst,invoiceKey:row.key,
  sellerName:String(full.head.nbten||row.nbten||'').slice(0,160),sellerMst:seller,
  shopName:String(q.shopName||''),state:'UPLOADING',createdAt:Date.now(),updatedAt:Date.now(),
  // R8 exact VND total and invoice-level discount; missing money is never 0.
  invoiceCurrency:String(full.head.dvtte||row.dvtte||'VND').trim().toUpperCase(),
  invoiceTotal:Number.isSafeInteger(Number(full.head.tgtttbso??row.tgtttbso))&&
    (full.head.tgtttbso??row.tgtttbso)!==null&&
    (full.head.tgtttbso??row.tgtttbso)!==undefined?
       Number(full.head.tgtttbso??row.tgtttbso):null,
  invoiceDiscount:full.head.ttcktmai!==null&&full.head.ttcktmai!==undefined&&
    Number.isSafeInteger(Number(full.head.ttcktmai))&&Number(full.head.ttcktmai)>=0?
       Number(full.head.ttcktmai):null,
  // Exact invoice metadata for safe price reconciliation on the SAME ticket.
  invoiceLines:full.lines.slice(0,250).map(l=>{
   // Preserve the ORIGINAL invoice VAT rate. Never derive it from price or
   // choose 0% when a mixed-rate invoice does not explicitly specify it.
   const explicit=[l.tsuat,l.ltsuat,l.thueSuat,l.vatRate,l.taxRate].find(v=>
      v!==null&&v!==undefined&&String(v).trim()!=='');
   const groups=Array.isArray(full.rates)?full.rates:Array.isArray(row.rates)?row.rates:[];
   const unique=groups.filter(g=>g&&g.tsuat!==undefined&&g.tsuat!==null);
   const vatRate=explicit??(unique.length===1?unique[0].tsuat:null);
   return {name:String(l.ten||'').trim().slice(0,180),
     quantity:Number(l.sl),price:Number(l.dgia),amount:Number(l.thtien),
     // STCKhau is the source line discount amount, NOT an inferred percent.
     discount:l.ck===null||l.ck===undefined?null:
      (Number.isSafeInteger(Number(l.ck))&&Number(l.ck)>=0?Number(l.ck):null),
     unit:String(l.dvt||'').slice(0,30),vatRate:vatRate===null?null:String(vatRate).slice(0,35)};
  })
   .filter(l=>l.name&&Number.isFinite(l.quantity)&&l.quantity>0&&Number.isFinite(l.price)&&l.price>=0),
  title:[row.khhdon,row.shdon].filter(Boolean).join(' / '),fileName:filename};
 const {applied}=await journal.update(key,current=>
  !current||current.state==='CANCELLED'||(current.state==='PNG_REJECTED'&&!current.ticketId&&!current.poId)?prepared:null);
 if(!applied)throw Error('Hóa đơn đã có lượt xử lý. Kiểm tra kết quả trên Tendoo.');
 // Direct first-party Tendoo API execution lives in the extension worker:
 // no page/tab is shown while the PDF is validated, uploaded and extracted.
 // Open the ticket ONLY when the API confirms extraction SUCCESS.
 show(dialog,'Đang xác thực ảnh PNG độ nét cao và trích xuất AI Tendoo trong nền…');
 try{
  const result=await chrome.runtime.sendMessage({type:'autotax-ai-headless-start',
   userId:q.userId,mst:q.mst,jobKey:key,name:filename,pngBase64:pack(bytes),...target});
  if(!result?.ok||!result.ticketId)
   throw Error(result?.error||'Tendoo chưa xác nhận ticket. Không tự gửi lại PDF để tránh trùng.');
  const allLinked=Number.isInteger(result.totalProducts)&&result.totalProducts>0&&
   Number(result.linkedProducts)===result.totalProducts&&!result.requiresManualClick;
  if(allLinked){
   // Recorded Tendoo POST create-stock-in accepts {voucherId}. No ticket tab.
   if(batch)await batch.checkQueue();
   const created=await chrome.runtime.sendMessage({type:'autotax-ai-create-nh',
    userId:q.userId,mst:q.mst,jobKey:key,...target});
   if(!created?.ok||!created.poId||!created.poCode)
    throw Error(created?.error||'Tendoo chưa xác nhận tạo NH; KHÔNG gửi lại ticket.');
   if(['DRAFT_SAVED','IMPORTED'].includes(created.finalState))
    if(await allowOpen(created.finalState))await chrome.tabs.create({url:orderUrl(created),active:true});
   const note=created.finalState==='IMPORTED'?'Đã nhập hàng.':
    created.finalState==='DRAFT_SAVED'?(batch?'Đã lưu nháp.':'Đã lưu nháp và mở NH.'):
    'API nền chưa xác nhận lưu/nhập NH: '+String(created.finalError||'thiếu dữ liệu Tendoo').slice(0,160);
   status(note);show(dialog,note);
  }else if(result.requiresManualClick||Number.isInteger(result.totalProducts)&&result.totalProducts>0&&
           Number(result.linkedProducts)<result.totalProducts){
   // Ticket UI is only needed to let the user link missing SKU.
   await journal.update(key,current=>current?.ticketId===String(result.ticketId)&&!current.poId?
    {...current,manualLinkRequired:true,updatedAt:Date.now()}:null);
   if(batch){status('Chưa liên kết đủ sản phẩm trên ticket #'+result.ticketId+'.');return;}
   await openTrackedTicket(key,{ticketId:String(result.ticketId)});
   status('Chưa liên kết đủ sản phẩm; đã mở ticket #'+result.ticketId+'.');
   show(dialog,'Còn sản phẩm chưa liên kết. Anh liên kết trên ticket, rồi bấm Tạo phiếu nhập.');
  }else{
   status('Đã tạo Ticket #'+result.ticketId+' · chờ Tendoo xác nhận liên kết SKU.');
  }
 }catch(e){
  const saved=await get(row,q);
  if(flow.canOpenTicket(saved)){
   status('Đã tạo Ticket #'+saved.ticketId+' · chờ đối soát Tendoo.');
   return;
  }
  const preUpload=/^Tendoo từ chối PNG trước khi upload:|^Tendoo nhận tệp khác tên PNG/.test(String(e?.message||''));
  const detail=String(e?.message||e);
  status(preUpload?'PNG bị Tendoo từ chối trước khi upload: '+detail:'Luồng AI chưa xác nhận: '+detail,true);
  show(dialog,preUpload?'Tendoo chưa chấp nhận PNG. '+detail+'. Chưa tạo ticket; có thể kiểm tra và thử lại.':
   'Tendoo chưa hoàn tất: '+detail+'. Không tự upload lại nếu kết quả chưa rõ.');
  throw e;
 }
}
function decorate(invoice,card,job){
 const button=card.querySelector('.autotax-ai-import-action');
 const removeButton=card.querySelector('.autotax-ai-delete-action');
 const follow=card.querySelector('.autotax-ai-followup-action');
 if(!button||!removeButton||!follow)return;
 const state=job?.state||'NOT_STARTED';
 const ticket=flow.canOpenTicket(job);
 const canResume=flow.canResume(job);
 const saved=['DRAFT_SAVED','IMPORTED'].includes(state);
 const cancelled=state==='CANCELLED';
 const pendingCancel=['CANCEL_PENDING','CANCEL_UNVERIFIED','DELETE_PENDING','DELETE_UNVERIFIED'].includes(state);
 const labels={
  DRAFT_SAVED:'Đã lưu nháp',IMPORTED:'Đã nhập hàng',TICKET_CANCELLED:'Đã hủy Ticket',
  LINKING_REQUIRED:'Đã tạo Ticket · Thiếu liên kết',TICKET_ALL_LINKED:'Đã tạo Ticket · Đủ liên kết',
  PNG_REJECTED:'Thử lại nhập hàng',ORDER_READY:'Đã tạo phiếu nhập',
  CREATING_ORDER:'Đang đối soát tạo phiếu',AWAITING_CONFIRMATION:'Chờ xác nhận Tendoo',
  COMPLETE_UNVERIFIED:'Chờ xác minh phiếu nhập',UPLOAD_UNCERTAIN:'Chờ xác minh upload',
  EXTRACTION_UNCERTAIN:'Chờ xác minh Ticket',UPLOADING:'Đang tạo Ticket',
  VALIDATING_PDF:'Đang kiểm tra PNG',UPLOADING_AI:'Đang tải PNG',CREATING_TICKET:'Đang tạo Ticket',
  PENDING_TICKET:'Đang tạo Ticket'
 };
 button.textContent=pendingCancel?'Chờ xác minh hủy':labels[state]||
  (ticket?'Đã tạo Ticket':'Nhập hàng');
 if(ticket&&['TICKET_CREATED','EXTRACTING','EXTRACTION_UNCERTAIN','TICKET_READY'].includes(state))
  button.textContent='Đã tạo Ticket';
 button.disabled=!flow.canStart(job)||!invoice.row?.key||!invoice.lines?.length;
 button.dataset.importPending=String(button.disabled);
 button.classList.toggle('is-imported',saved);
 removeButton.textContent=state==='IMPORTED'?'Hủy phiếu nhập':
  state==='DRAFT_SAVED'?'Hủy phiếu nháp':job?.ticketId&&!job.poId&&!cancelled?'Hủy Ticket':'Xóa';
 removeButton.disabled=!flow.canCancel(job);
 removeButton.dataset.importPending=String(removeButton.disabled);
 follow.hidden=!(ticket||canResume||(!saved&&!cancelled&&(job?.poId||job?.ticketId)));
 follow.textContent=ticket?'Mở Ticket':canResume?'Tiếp tục phiếu nhập':'Kiểm tra Tendoo';
 card.classList.toggle('is-completed',state==='IMPORTED');
 card.classList.toggle('is-draft',state==='DRAFT_SAVED');
 card.dataset.importGroup=state==='IMPORTED'?'done':'pending';
 const detailActions=card.querySelector('.tendoo-invoice-inline-actions');
 let view=detailActions?.querySelector('.autotax-ai-order-detail');
 if(view&&(!saved||view.dataset.poId!==job?.poId)){view.remove();view=null;}
 if(!view&&detailActions&&saved&&job?.poId&&job.poCode){
  view=document.createElement('button');view.type='button';view.dataset.poId=job.poId;
  view.className='tendoo-open-order autotax-ai-order-detail';view.textContent='Xem đơn Tendoo';
  view.addEventListener('click',()=>void chrome.tabs.create({url:orderUrl(job),active:true}));
  detailActions.append(view);
 }
 const heading=card.querySelector('.tendoo-invoice-heading');
 if(heading){
  let tag=heading.querySelector('.autotax-ai-ticket');
  if(cancelled||!job?.ticketId||job.poId)tag?.remove();
  else{
   if(!tag){tag=document.createElement('small');tag.className='autotax-ai-ticket';heading.append(tag);}
   tag.textContent=' · Ticket #'+job.ticketId;
  }
 }
}

async function followup(invoice,q,{status=()=>{}}={}){
 const key=identity(invoice.row,q),job=await get(invoice.row,q);
 if(flow.canOpenTicket(job)){
  await openTrackedTicket(key,job);
  status('Đã mở Ticket #'+job.ticketId+'.');
 }else if(flow.canResume(job)){
  await start(invoice,q,{status});
 }else if(job?.ticketId||job?.poId){
  const result=await reconcile(q,[key]);
  const current=await get(invoice.row,q);
  const label={IMPORTED:'Đã nhập hàng',DRAFT_SAVED:'Đã lưu nháp',CANCELLED:'Đã xác nhận hủy'};
  if(label[current?.state])status(label[current.state]+' · '+(current.poCode||current.cancelledTicketId||'Tendoo'));
  else if(!result?.ok||result.failed)throw Error(result?.error||'Chưa xác minh được đúng phiếu Tendoo.');
  else status('Tendoo chưa xác nhận kết quả cuối.');
 }
}

async function remove(invoice,q,{status=()=>{}}={}){
 const current=await get(invoice.row,q);
 if(!flow.canCancel(current))throw Error('Chưa có phiếu hoặc Ticket đủ điều kiện hủy.');
 const jobKey=identity(invoice.row,q);
 const scope={userId:q.userId,mst:q.mst,jobKey};
 if(current.poId){
  const paid=current.state==='IMPORTED';
  const prompt=paid?'Hủy phiếu nhập '+current.poCode+' và Hủy phiếu chi gốc trên Tendoo?':
   'Hủy phiếu nháp '+current.poCode+' trên Tendoo?';
  if(!window.confirm(prompt))return;
  const response=await chrome.runtime.sendMessage({...scope,
   type:paid?'autotax-ai-order-cancel-paid-original':'autotax-ai-order-cancel',
   confirmPoCode:current.poCode,confirmCancel:true,confirmAction:paid?'cancel-paid-original':'cancel-unpaid'});
  if(response?.ok&&response.cancelled&&(!paid||response.originalPaymentCancelled)){
   await globalThis.AutoTaxTendooTabRefresh?.afterVerifiedDelete(current);
   status(paid?'Đã hủy phiếu nhập và phiếu chi gốc.':'Đã hủy phiếu nháp.');
   return;
  }
  if(response?.requiresManualPaidCancel){
   await reconcile(q,[jobKey]).catch(()=>null);
   await chrome.tabs.create({url:orderUrl(current),active:true});
   status(response.error||'Hãy chọn Hủy phiếu chi trên Tendoo rồi đối soát lại.');
   return;
  }
  throw Error(response?.error||'Tendoo chưa xác nhận hủy đúng phiếu.');
 }
 if(!window.confirm('Hủy Ticket Tendoo #'+current.ticketId+' của hóa đơn này?'))return;
 const result=await chrome.runtime.sendMessage({...scope,type:'autotax-ai-ticket-cancel',
   confirmTicketId:String(current.ticketId),confirmCancel:true});
 if(result?.ok&&result.cancelled&&result.deleted){
  await globalThis.AutoTaxTendooTabRefresh?.afterVerifiedDelete(current,{ticketDeleted:true});
  status('Đã hủy Ticket #'+current.ticketId+'.');return;
 }
 throw Error(result?.error||'Tendoo chưa xác nhận hủy Ticket.');
}
window.AutoTaxAiCore=Object.freeze({start,decorate,remove,followup,reconcileRows,get,identity,verify});
})();
