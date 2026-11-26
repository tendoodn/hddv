/* TEST9: AI stock-ticket coordinator. Keeps PDF rendering unchanged.
 * All committed inventory actions remain explicit user actions in Tendoo.
 * Scoped by account, GDT MST, store identity and invoice key; no PDF saved to Supabase. */
(()=>{'use strict';
const journal=globalThis.AutoTaxAiJournal;
const OPEN_COMPLETED_PREF='autotax_tendoo_open_completed_v1';
const shouldAutoOpen=async state=>state!=='IMPORTED'||(await chrome.storage.local.get(OPEN_COMPLETED_PREF))[OPEN_COMPLETED_PREF]!==false;
const isPng=b=>b instanceof Uint8Array&&b.length>=33&&b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10;
const identity=(row,q)=>JSON.stringify([q.userId,q.mst,String(row.key||''),String(row.nbmst||''),String(row.khhdon||''),String(row.shdon??'')]);
const ticketUrl=n=>{if(!/^\d{1,14}$/.test(String(n||'')))throw Error('Ticket Tendoo không hợp lệ.');return 'https://seller-v3.tendoo.vn/ai-import-stock/ticket/'+n};
const orderUrl=o=>{if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(String(o?.poId||'')))throw Error('ID phiếu Tendoo không hợp lệ.');const u=new URL('https://seller-v3.tendoo.vn/goods/inventory/import-book');u.search=new URLSearchParams({dialog:'ImportBookDetails',size:'full',placement:'top',id:o.poId,po_code:String(o.poCode||'')});return u.href};
const read=journal.read;
const get=async(row,q)=>(await read())[identity(row,q)]||null;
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
  await chrome.runtime.sendMessage({type:'autotax-ai-order-verify',
   userId:q.userId,mst:q.mst,jobKey:key}).catch(()=>null);
  old=await get(row,q)||old;
  if(['DRAFT_SAVED','IMPORTED'].includes(old.state)){
   if(await allowOpen(old.state))await chrome.tabs.create({url:orderUrl(old),active:true});
   status(old.state==='IMPORTED'?'Đã nhập hàng.':'Đã lưu nháp: mở phiếu NH.');
  }else if(old.state==='ORDER_READY'&&!old.apiAttempt){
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
  const tab=await chrome.tabs.create({url:ticketUrl(old.ticketId),active:true});
  await journal.update(key,current=>current?.ticketId===old.ticketId&&!current.poId?{...current,tabId:tab.id}:null);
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
   Number(result.linkedProducts)===result.totalProducts;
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
  }else if(Number.isInteger(result.totalProducts)&&result.totalProducts>0&&
           Number(result.linkedProducts)<result.totalProducts){
   // Ticket UI is only needed to let the user link missing SKU.
   await journal.update(key,current=>current?.ticketId===String(result.ticketId)&&!current.poId?
    {...current,manualLinkRequired:true,updatedAt:Date.now()}:null);
   if(batch){status('Chưa liên kết đủ sản phẩm trên ticket #'+result.ticketId+'.');return;}
   const tab=await chrome.tabs.create({url:ticketUrl(result.ticketId),active:true});
   await journal.update(key,current=>current?.ticketId===String(result.ticketId)&&!current.poId?
    {...current,tabId:tab.id,updatedAt:Date.now()}:null);
   status('Chưa liên kết đủ sản phẩm; đã mở ticket #'+result.ticketId+'.');
   show(dialog,'Còn sản phẩm chưa liên kết. Anh liên kết trên ticket, rồi bấm Tạo phiếu nhập.');
  }else{
   status('Chưa xác minh được trạng thái liên kết SKU. Không mở ticket tùy tiện.');
  }
 }catch(e){
  const preUpload=/^Tendoo từ chối PNG trước khi upload:|^Tendoo nhận tệp khác tên PNG/.test(String(e?.message||''));
  const detail=String(e?.message||e);
  status(preUpload?'PNG bị Tendoo từ chối trước khi upload: '+detail:'Luồng AI chưa xác nhận: '+detail,true);
  show(dialog,preUpload?'Tendoo chưa chấp nhận PNG. '+detail+'. Chưa tạo ticket; có thể kiểm tra và thử lại.':
   'Tendoo chưa hoàn tất: '+detail+'. Không tự upload lại nếu kết quả chưa rõ.');
  throw e;
 }
}
async function decorate(invoice,q,card,{verifyOrder=true}={}){
 const row=invoice.row,b=card.querySelector('.autotax-ai-import-action');if(!b)return;
 let x=await get(row,q);if(!card.isConnected)return;
 if(verifyOrder&&x?.poId&&x.state!=='CANCELLED'){
  try{const checked=await chrome.runtime.sendMessage({type:'autotax-ai-order-verify',
    userId:q.userId,mst:q.mst,jobKey:identity(row,q)});
   if(checked?.ok)x=await get(row,q);
  }catch{/* Unknown network results must not unlock a saved invoice. */}
 }
 const state=x?.state||'NOT_STARTED';
 const label={PNG_REJECTED:'PNG chưa hợp lệ, bấm để thử lại',CANCEL_UNVERIFIED:'Chờ xác minh hủy',UPLOADING:'Đang tạo ticket',VALIDATING_PDF:'Đang kiểm tra PNG',UPLOADING_AI:'Đang tải PNG',CREATING_TICKET:'Đang trích xuất',EXTRACTING:'Đang trích xuất',EXTRACTION_UNCERTAIN:'Ticket đang chờ xác minh',UPLOAD_UNCERTAIN:'Chưa xác minh upload',PENDING_TICKET:'Đang chờ ticket',TICKET_READY:'Đã tạo ticket',LINKING_REQUIRED:'Đã tạo ticket, cần liên kết',TICKET_ALL_LINKED:'Đã liên kết đủ, đang kiểm tra tạo NH',ORDER_READY:'Đã tạo NH, đang đối soát API nền',AWAITING_CONFIRMATION:'Chờ xác nhận Tendoo',DRAFT_SAVED:'Đã lưu nháp, chờ xác nhận',IMPORTED:'Đã nhập hàng',COMPLETE_UNVERIFIED:'Chờ xác minh',CANCELLED:'Nhập hàng'};
 const hasTicket=!!x?.ticketId&&state!=='CANCELLED';
 const hasNh=!!x?.poId&&state!=='CANCELLED';
 const canOpenTicket=hasTicket&&!hasNh&&!x.createNhAttempt&&
   ['LINKING_REQUIRED','TICKET_ALL_LINKED','TICKET_READY'].includes(state);
 const canResume=state==='ORDER_READY'&&hasNh&&!x.apiAttempt;
 const cancelling=['CANCEL_PENDING','CANCEL_UNVERIFIED','DELETE_PENDING','DELETE_UNVERIFIED','TICKET_CANCELLED'].includes(state);
 b.textContent=cancelling?'Đang xác minh hủy':
  hasNh?(state==='DRAFT_SAVED'?'Kiểm tra phiếu nháp':
   state==='IMPORTED'?'Đã nhập hàng':state==='ORDER_READY'&&!x?.apiAttempt?'Tiếp tục xử lý NH':'Đang xử lý NH'):
   hasTicket?(canOpenTicket&&(x.manualLinkRequired||state==='LINKING_REQUIRED')?'Mở ticket liên kết':canOpenTicket?'Tiếp tục ticket/NH':'Đã tạo ticket, đang xử lý'):label[state]||'Nhập hàng';
 // Avoid a second import click. The draft button only re-reads exact NH.
 // Only DRAFT and missing-SKU ticket buttons remain interactive as READ/RESUME.
 // All other existing jobs are locked against accidentally creating duplicates.
 const needsInvoice=['NOT_STARTED','CANCELLED','PNG_REJECTED'].includes(state);
 b.disabled=needsInvoice?!Array.isArray(invoice.lines)||!invoice.lines.length:
   !(state==='DRAFT_SAVED'||canOpenTicket||canResume);
 b.dataset.importPending=String(b.disabled);
 b.classList.toggle('is-imported',['DRAFT_SAVED','IMPORTED'].includes(state));
 card.classList.toggle('is-completed',state==='IMPORTED');
 card.dataset.importGroup=state==='IMPORTED'?'done':'pending';
 const detailActions=card.querySelector('.tendoo-invoice-inline-actions');
 if(detailActions&&x?.poId&&x?.poCode&&['DRAFT_SAVED','IMPORTED'].includes(state)&&
    !detailActions.querySelector('.autotax-ai-order-detail')){
  const view=document.createElement('button');view.type='button';
  view.className='tendoo-open-order autotax-ai-order-detail';
  view.textContent='Xem đơn Tendoo';
  view.addEventListener('click',()=>void chrome.tabs.create({url:orderUrl(x),active:true}));
  detailActions.append(view);
 }
 const heading=card.querySelector('.tendoo-invoice-heading');
 if(heading){
  const tag=heading.querySelector('.autotax-ai-ticket');
  if(state==='CANCELLED'||!x?.ticketId||hasNh)tag?.remove();
  else {let target=tag;if(!target){target=document.createElement('small');target.className='autotax-ai-ticket';heading.append(target)}target.textContent=' · Ticket #'+x.ticketId}
 }
}
async function remove(invoice,q,{status=()=>{},legacyCancel}={}){
 await verify(q);
 const current=await get(invoice.row,q);
 if(!current||current.state==='CANCELLED'){
  if(legacyCancel)return legacyCancel();return;
 }
 if(current.poId){
  const response=await chrome.runtime.sendMessage({type:'autotax-ai-order-cancel',
   userId:q.userId,mst:q.mst,jobKey:identity(invoice.row,q),confirmPoCode:current.poCode});
  if(response?.ok&&response.cancelled){
   await globalThis.AutoTaxTendooTabRefresh?.afterVerifiedDelete(current);
   status('Tendoo đã xác nhận hủy phiếu nháp/chưa thanh toán. Tab đang mở đúng phiếu sẽ tải lại.');
   return;
  }
  if(response?.requiresManualPaidCancel){
   // Paid original-voucher cancellation is different from deleting an unpaid
   // draft. TEST8 proves a very narrow first-party cancellation flow.
   if(current.state==='IMPORTED'&&current.intent==='IMPORT'&&
      window.confirm('Phiếu '+current.poCode+' đã nhập hàng và có thanh toán. Anh xác nhận HỦY PHIẾU CHI GỐC (không tạo phiếu hoàn tiền) và hủy phiếu nhập? Chỉ tiếp tục nếu anh chủ động muốn đảo chứng từ tài chính.')){
    const paid=await chrome.runtime.sendMessage({type:'autotax-ai-order-cancel-paid-original',
     userId:q.userId,mst:q.mst,jobKey:identity(invoice.row,q),
     confirmPoCode:current.poCode,confirmCancel:true,confirmAction:'cancel-paid-original'});
    if(paid?.ok&&paid.originalPaymentCancelled){
     await globalThis.AutoTaxTendooTabRefresh?.afterVerifiedDelete(current);
     status('Tendoo xác nhận hủy phiếu và phiếu chi gốc. Tab đúng phiếu sẽ tải lại.');return;
    }
    if(!paid?.requiresManualPaidCancel)throw Error(paid?.error||'Hủy phiếu chi gốc chưa xác minh; giữ khóa.');
   }
   await chrome.tabs.create({url:orderUrl(current),active:true});
   status('Phiếu thanh toán không thuộc trường hợp đã xác minh. Hãy hủy thủ công trên Tendoo; chưa mở khóa nhập lại.');
   return;
  }
  throw Error(response?.error||'Tendoo chưa xác nhận hủy đúng phiếu.');
 }
 if(current.ticketId){
  if(!window.confirm('Hủy ticket Tendoo #'+current.ticketId+' của hóa đơn này? Không áp dụng cho phiếu đã nhập.'))return;
  const result=await chrome.runtime.sendMessage({type:'autotax-ai-ticket-cancel',
   userId:q.userId,mst:q.mst,jobKey:identity(invoice.row,q),confirmTicketId:String(current.ticketId)});
  if(result?.ok&&result.cancelled&&result.deleted){
   await globalThis.AutoTaxTendooTabRefresh?.afterVerifiedDelete(current,{ticketDeleted:true});
   status('Đã xóa ticket #'+current.ticketId+'. Đã mở Sổ nhập hàng để thông báo.');return;
  }
  if(result?.uncertain){
   await chrome.tabs.create({url:ticketUrl(current.ticketId),active:true});
   throw Error(result.error||'Cần xác minh ticket tại Tendoo trước khi gửi lại.');
  }
  throw Error(result?.error||'Tendoo chưa xác nhận hủy ticket.');
 }
 if(Number.isInteger(current.tabId)){await chrome.tabs.update(current.tabId,{active:true});status('Hãy kiểm tra lượt upload trước. Chưa xóa trạng thái chưa rõ kết quả.');return;}
 throw Error('Chưa xác định trạng thái Tendoo. Không xóa bằng cách đoán.');
}
window.AutoTaxAiCore=Object.freeze({start,decorate,remove,get,identity,verify});
})();
