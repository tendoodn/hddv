/* Authorized source-PDF helper. Only exposes links/security codes already in the
 * invoice's signed/source metadata; it does not guess CAPTCHAs or manufacture PDF originals. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
let current=null;
let standaloneNative=null,standalonePortal=null;
const title=v=>String(v??'').slice(0,200);
const safe=v=>title(v).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');
const dateVN=value=>{
 const external=window.Report?.dateVN?.(value);if(external)return external;
 const d=value instanceof Date?value:new Date(value);
 if(Number.isNaN(d.getTime()))return '';
 return String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0')+'/'+d.getFullYear();
};
function verifiedHttps(value){
 try{const u=new URL(String(value||''));return u.protocol==='https:'&&!u.username&&!u.password?u.toString():''}
 catch{return ''}
}
const status=message=>{$('issuerPdfStatus').textContent=message};
// Hash the exact bytes used by BOTH preview and download. It is a local
// source checksum, not a claim that Chrome's saved file was re-read from disk.
async function sourceFingerprint(bytes){
 if(!globalThis.crypto?.subtle?.digest)return '';
 const hash=await globalThis.crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
const sourceChannel=record=>({
 'addon-verified-cache':'cache PDF gốc của Add-on',
 'official-direct-url':'URL chính thức của nhà phát hành',
 'addon-issuer-registry':'adapter nhà phát hành của Add-on',
 'web-public-issuer-api':'API nguồn trực tiếp Web/Cloudflare, không cần Add-on',
 'cqt-source-pdf-bytes':'PDF byte nguồn CQT',
 'autotax-existing-renderer':'PDF dựng AutoTax (không phải bản gốc)'
}[record?.sourceMethod]||'PDF nguồn đã nhận');
function providerInstructions(name,link){
 const supplier=window.IssuerPortals?.describe(link);
 if(supplier?.id==='kiotviet')
  return 'KiotViet: nhập mã tra cứu trên tracuuhoadon.kiotviet.vn rồi bấm Tải xuống. Nhà phát hành có thể trả ZIP chứa cả PDF gốc và XML; giải nén ZIP, chọn đúng PDF để gắn lại trên Web.';
 if(supplier?.id==='vnpt')
  return 'VNPT: dùng ĐÚNG link ghi trên hóa đơn vì mỗi đơn vị phát hành có thể dùng cổng riêng. Nhập mã xác nhận, tải PDF từ trang chính thức.';
 if(/misa|meinvoice/i.test(name))
  return 'MISA meInvoice: dùng mã tra cứu trên hóa đơn, nhập mã xác nhận tại cổng MISA và tải PDF từ trang chính thức.';
 if(/viettel|sinvoice/i.test(name))
  return 'Viettel SInvoice: nhập MST bên bán và Mã số bí mật, kéo thanh trượt xác minh hình ảnh, bấm Tìm kiếm, sau đó chọn nút Tải PDF/ZIP trên chính cổng Viettel.';
 if(/vnpt/i.test(name))
  return 'VNPT Invoice: dùng đúng đường dẫn cổng được đơn vị bán cung cấp, nhập mã tra cứu và mã xác nhận để tải PDF.';
 return 'Nếu cổng yêu cầu mã xác nhận hoặc đăng nhập, xác thực trên chính trang nhà phát hành rồi tải PDF xuống máy.';
}

function updateLookup(selected,lookup,detail){
 selected.lookup=lookup;
 selected.detail=detail;
 const link=verifiedHttps(lookup.link);
 const code=title(lookup.code);
 const catalog=window.IssuerPortals?.describe(link);
 const name=lookup.name||catalog?.name||'Chưa xác định nhà phát hành';
 $('issuerPdfName').value=name;
 $('issuerPdfCode').value=code;
 $('copyIssuerCode').disabled=!code;
 $('issuerPdfLink').hidden=!link;
 if(link)$('issuerPdfLink').href=link;
 else $('issuerPdfLink').removeAttribute('href');
 $('issuerPdfHelp').textContent=providerInstructions(name,link);
 refreshStandalone(selected);
}
// External official links use a literal <a> click: the user's click remains
// inside browser user activation, including PWA and Android DownloadManager.
function refreshStandalone(selected){
 const source=window.AutoTaxIssuerStandalone;
 const row=selected?.row,lookup=selected?.lookup||{};
 const pdf=source?.nativeUrl?.(row,lookup)||'';
 const portal=source?.portalUrl?.(row,lookup)||'';
 if(standaloneNative){
  standaloneNative.hidden=!pdf;
  if(pdf)standaloneNative.href=pdf;
  else standaloneNative.removeAttribute('href');
  const seller=String(selected?.detail?.head?.nbmst||row?.nbmst||
   (row?.kind==='sold'?app()?.getMst?.():'')||'').replace(/\D/g,'');
  if(/^(?:\d{10}|\d{12}|\d{13})$/.test(seller))
   standaloneNative.setAttribute('download',safe(
    String(selected?.detail?.head?.khhdon||row?.khhdon||'').replace(/[^0-9A-Za-z]/g,'')+
    String(selected?.detail?.head?.shdon??row?.shdon??'').replace(/\D/g,'').replace(/^0+(?=\d)/,'')+
    '_'+seller+'_PDF_Goc.pdf'));
  else standaloneNative.removeAttribute('download'); // Never manufacture KhongMST.
 }
 if(standalonePortal){
  standalonePortal.hidden=!portal;
  if(portal)standalonePortal.href=portal;
  else standalonePortal.removeAttribute('href');
 }
}

const app=()=>window.WebInvoiceApp;
const context=()=>JSON.stringify([app().getAccount?.()?.id||'',app().getMst?.()||'']);
const isCurrent=selected=>current===selected&&selected.context===context();
const sourceModule=()=>window.AutoTaxPdfSource;
const descriptions={
 issuer:{name:'PDF gốc nhà phát hành',label:'PDF nhận từ nhà phát hành.',suffix:'NHA_PHAT_HANH'},
 tax:{name:'PDF nguồn từ cổng Thuế',label:'PDF có trong dữ liệu của cổng Thuế.',suffix:'NGUON_CQT'},
 rendered:{name:'PDF dựng AutoTax',label:'Bản dựng từ dữ liệu hóa đơn. Chưa lấy được PDF nguồn.',suffix:'BAN_DUNG_AUTOTAX'}
};

// The per-row PDF Gốc button opens the SOURCE popup directly on the Web.
// No invoice viewer and no Add-on dependency on this first click.
// The PDF Gốc row button belongs to the Add-on popup, never the invoice viewer.
// The independent Web source dialog is a fallback when no Add-on is installed.
function openWebSource(row,lookup={},detail=null,message=''){
 const dialog=$('issuerPdfDialog');
 if(!dialog)return;
 const selected={row,lookup,detail,preview:null,context:context()};
 current=selected;
 $('issuerPdfMeta').textContent='Hóa đơn '+String(row.khhdon||'')+
  ' / '+String(row.shdon??'')+' · Tải nguồn PDF độc lập trên Web.';
 $('issuerPdfFile').value='';
 $('issuerPdfAttach').disabled=true;
 $('tryIssuerPdf').disabled=false;
 $('tryIssuerPdf').textContent='Tải HĐ gốc';
 for(const id of ['retryIssuerPdf','previewIssuerPdf','openIssuerViaAddon']){
  const button=$(id);if(button)button.hidden=true;
 }
 updateLookup(selected,lookup,detail);
 status(message||'Tải PDF gốc từ nhà phát hành; nếu không nhận được PDF nguồn hợp lệ mới dùng bản dựng.');
 if(!dialog.open)dialog.showModal();
}
// The row PDF Gốc button is a direct Add-on popup action when Chrome
// has the AutoTax extension. It must never invoke the invoice PDF viewer.
// Initiate openPanel synchronously from the user's click: Chrome requires
// user activation to open a Side Panel. No availability probe beforehand.
async function open(row){
 const application=app();
 if(!row||!application?.getAccount?.()?.id)return;
 const cached=application.peekDetail?.(row);
 const detail=cached?.error?null:cached;
 const enriched={...row,nbmst:detail?.head?.nbmst||row.nbmst||''};
 const lookup=sourceModule()?.lookupFor?.(enriched,detail)||{};
 const bridge=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
 if(bridge?.openPanel){
  try{
   // openPanel immediately dispatches the direct Chrome message. Do not
   // await login checks, detail fetches or availability probes first.
   const result=await bridge.openPanel(enriched,application,lookup);
   if(result?.ok)return result;
   return openWebSource(enriched,lookup,detail,
    result?.error||'Add-on chưa kết nối được, có thể tải PDF nguồn bằng Web.');
  }catch(error){
   return openWebSource(enriched,lookup,detail,
    'Cầu nối Add-on không khả dụng: '+String(error?.message||error));
  }
 }
 return openWebSource(enriched,lookup,detail);
}

function pdfFilename(selected,record){
 const row=selected.row,head=record?.detail?.head||selected.detail?.head||{};
 const seller=String(head.nbmst||row.nbmst||
  (row.kind==='sold'?app()?.getMst?.():'')||'').replace(/\D/g,'');
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(seller))
  throw Error('Chưa xác định được MST người bán; không tạo PDF không MST.');
 const series=String(head.khhdon||row.khhdon||'').replace(/[^0-9A-Za-z]/g,'');
 const number=String(head.shdon??row.shdon??'').replace(/\D/g,'').replace(/^0+(?=\d)/,'');
 if(!series||!number)throw Error('Thiếu ký hiệu hoặc số hóa đơn.');
 return safe(series+number+'_'+seller+'_PDF_'+(record.origin==='issuer'?'Goc':'Dung_Lai'))+'.pdf';
}

async function showSourcePreview(selected,record){
 if(!isCurrent(selected)||!record?.bytes)return;
 const description=descriptions[record.origin];
 await window.WebPdfPreview.openSource(selected.row,record.bytes,{
  title:'Xem '+description.name,label:description.label,filename:pdfFilename(selected,record)
 });
}

async function tryOriginal({download=false,retry=false}={}){
 const selected=current;
 if(!selected?.row||!isCurrent(selected))return;
 const button=$('tryIssuerPdf'),retryButton=$('retryIssuerPdf');
 button.disabled=true;
 retryButton.disabled=true;
 try{
  let record=selected.preview;
  if(!record||retry){
   status('Đang tìm PDF gốc nhà phát hành…');
   record=await sourceModule().resolve(selected.row,app());
   if(!isCurrent(selected))return;
   updateLookup(selected,record.lookup,record.detail);
  }
  const missingIssuer=record.origin!=='issuer';
  $('openIssuerViaAddon').hidden=true; // Never force Add-on from Web PDF source.
  retryButton.hidden=!missingIssuer;
  if(!record.bytes)throw Error(record.reason||'Chưa có dữ liệu PDF cho hóa đơn này.');
  // Source bytes may arrive before invoice detail. Resolve the seller MST
  // for the filename without modifying the original publisher PDF.
  if(download&&!/^(?:\d{10}|\d{12}|\d{13})$/.test(
      String(record.detail?.head?.nbmst||selected.detail?.head?.nbmst||
       selected.row.nbmst||(selected.row.kind==='sold'?app()?.getMst?.():'')).replace(/\D/g,''))){
   try{
    const full=await app().fetchDetail(selected.row);
    if(!isCurrent(selected))return;
    if(full&&!full.error){selected.detail=full;record.detail=full;}
   }catch{/* Keep original bytes; filename validation below will explain failure. */}
  }
  const fingerprint=await sourceFingerprint(record.bytes).catch(()=>'');
  if(!isCurrent(selected))return;
  selected.preview=record;
  selected.previewSha256=fingerprint;
  $('previewIssuerPdf').hidden=false;
  const description=descriptions[record.origin];
  const evidence=sourceChannel(record)+(record.sourceHost?' · '+record.sourceHost:'')+
   ' · '+record.bytes.byteLength+' byte'+(fingerprint?' · SHA-256 '+fingerprint:'');
  // Preserve the user's requested single, stable control label on every source tier.
  button.textContent='Tải HĐ gốc';
  if(download){
   if(typeof window.AutoTaxDownloadFolder?.save==='function'){
    const directory='PDF/'; // Source and AutoTax rendition share the PDF folder.
    await app().saveFile(directory+pdfFilename(selected,record),record.bytes,'application/pdf');
   }
   else {
    const url=URL.createObjectURL(new Blob([record.bytes],{type:'application/pdf'}));
    const link=document.createElement('a');
    link.href=url;
    link.download=pdfFilename(selected,record);
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
   }
   if(isCurrent(selected))status(
    (record.origin==='rendered'?'Không có PDF gốc nhà phát hành. Đã gửi PDF DỰNG AutoTax (không phải gốc) tới bộ tải. ':
     'Đã gửi '+description.name+' tới bộ tải. ')+evidence);
  }else{
   status(description.label+' '+evidence);
   await showSourcePreview(selected,record);
  }
 }catch(error){
  if(isCurrent(selected))status('Chưa tải được PDF. '+(error.message||String(error)));
 }finally{
  if(current===selected){button.disabled=false;retryButton.disabled=false}
 }
}

async function openIssuerViaAddon(){
 const selected=current;
 if(!selected||!isCurrent(selected))return;
 const button=$('openIssuerViaAddon');
 button.disabled=true;
 try{
  const bridge=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
  const started=await bridge?.openPortal?.(selected.row,app(),{
   ...selected.lookup,providerName:selected.lookup.name
  });
  if(!isCurrent(selected))return;
  status(started?.ok
   ?'Hoàn tất xác thực và bấm “Tải PDF gốc” tại cổng nhà phát hành. Sau đó quay lại đây và bấm “Kiểm tra lại PDF nguồn”.'
   :started?.error||'Hãy mở cổng chính thức của nhà phát hành để tải PDF.');
 }catch(error){
  if(isCurrent(selected))status(error.message||String(error));
 }finally{button.disabled=false}
}

async function attachDownloaded(){
 if(!current?.row)return status('Chưa chọn hóa đơn cần gắn tệp.');
 if(!window.WebPdfExport?.attachUserPdf)return status('Bản Lite không lưu tệp gắn thủ công; hãy tải PDF gốc trực tiếp về máy.');
 const file=$('issuerPdfFile').files?.[0];
 if(!file)return status('Hãy chọn PDF đã tải từ trang nhà phát hành trước.');
 if(file.size>12*1024*1024)return status('PDF không được vượt quá 12 MB.');
 const selected=current,btn=$('issuerPdfAttach');
 btn.disabled=true;
 try{
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(!isCurrent(selected))return;
  const {row}=selected;
  const result=window.WebPdfExport.attachUserPdf(row,bytes,file.name);
  status('Đã gắn tệp '+file.name+' vào hóa đơn này trong bộ nhớ phiên ('+
   result.count+'/16 tệp). Tệp do người dùng gắn CHƯA XÁC MINH nguồn và chữ ký số.');
  await window.WebPdfPreview?.openSource?.(row,bytes,{
   title:'Xem PDF người dùng cung cấp',
   label:'Tệp do người dùng gắn · CHƯA XÁC MINH nguồn và chữ ký số.',
   filename:file.name
  });
 }catch(e){status('Không gắn được PDF: '+(e.message||String(e)))}
 finally{btn.disabled=!current?.row}
}
function init(){
 $('issuerPdfDialog').addEventListener('close',()=>{if(!$('issuerPdfDialog').open)current=null});
 const tax=document.createElement('button');
 tax.id='viewTaxPdf';tax.type='button';tax.className='outline';
 tax.textContent='Xem PDF CQT / PDF dựng';tax.hidden=true;
 $('tryIssuerPdf').after(tax);
 tax.addEventListener('click',async()=>{
  const selected=current;if(!selected||!isCurrent(selected))return;
  try{
   const pdf=sourceModule().taxPdfFromDetail(selected.row,selected.detail);
   if(pdf)await showSourcePreview(selected,{bytes:pdf,origin:'tax',detail:selected.detail});
   else await window.WebPdfPreview.open(selected.row);
  }catch(error){if(current===selected)status('Không mở được PDF thuế: '+(error.message||String(error)))}
 });
 const replay=document.createElement('button');
 replay.id='previewIssuerPdf';replay.type='button';replay.className='outline';
 replay.textContent='Xem lại PDF';replay.hidden=true;
 $('tryIssuerPdf').after(replay);
 replay.addEventListener('click',()=>{if(current?.preview)void showSourcePreview(current,current.preview)});
 const retry=document.createElement('button');
 retry.id='retryIssuerPdf';retry.type='button';retry.className='outline';retry.hidden=true;
 retry.textContent='Kiểm tra lại PDF nguồn';
 replay.after(retry);
 retry.addEventListener('click',()=>void tryOriginal({retry:true}));
 const portal=document.createElement('button');
 portal.id='openIssuerViaAddon';portal.type='button';portal.className='outline';portal.hidden=true;
 portal.textContent='Mở cổng qua Add-on (tùy chọn)';
 retry.after(portal);
 portal.addEventListener('click',()=>void openIssuerViaAddon());
 const native=document.createElement('a');
 native.id='issuerNativeDownload';native.className='outline';
 native.textContent='Tải PDF gốc trực tiếp (không Add-on)';
 native.target='_blank';native.rel='noopener noreferrer';
 native.hidden=true;portal.after(native);standaloneNative=native;
 native.addEventListener('click',()=>{
  if(current&&isCurrent(current))
   status('Đã mở đường tải PDF của nhà phát hành. Trình duyệt hoặc Android sẽ xử lý tệp; chưa xác minh byte tải về.');
 });
 const official=document.createElement('a');
 official.id='issuerOfficialPortal';official.className='outline';
 official.textContent='Mở cổng nhà phát hành (không Add-on)';
 official.target=window.__AUTOTAX_RUNTIME==='apk'?'_self':'_blank';
 official.rel='noopener noreferrer';
 official.hidden=true;native.after(official);standalonePortal=official;
 official.addEventListener('click',()=>{
  if(current&&isCurrent(current))
   status('Đã mở cổng nhà phát hành chính thức. Nếu có CAPTCHA, hãy hoàn thành tại đó và tải PDF nguồn.');
 });
 $('closeIssuerPdf').addEventListener('click',()=>$('issuerPdfDialog').close());
 $('issuerPdfAttach').addEventListener('click',()=>void attachDownloaded());
 $('copyIssuerDetails').addEventListener('click',async()=>{
  if(!current?.row||!isCurrent(current))return status('Chưa chọn hóa đơn.');
  const {row,detail,lookup}=current,head=detail?.head||{};
  const {link,code}=lookup;
  const information=[
   'MST bên bán: '+String(head.nbmst||row.nbmst||''),
   'MST bên mua: '+String(head.nmmst||row.nmmst||''),
   'Ngày lập: '+String(head.nlap||row.nlap||''),
   'Mẫu số hóa đơn: '+String(head.khmshdon||row.khmshdon||''),
   'Ký hiệu hóa đơn: '+String(head.khhdon||row.khhdon||''),
   'Số hóa đơn: '+String(head.shdon||row.shdon||''),
   'Mã bảo mật/tra cứu: '+String(code||'Không có trong dữ liệu'),
   'Cổng tra cứu: '+String(link||'Liên hệ người bán')
  ].join('\n');
  try{
   await navigator.clipboard.writeText(information);
   status('Đã sao chép thông tin tra cứu. Chỉ dán vào cổng chính thức của đơn vị phát hành.');
  }catch{
   status('Trình duyệt chưa cấp quyền sao chép. Hãy dùng các ô thông tin hiển thị để nhập thủ công.');
  }
 });
 $('copyIssuerCode').addEventListener('click',async()=>{
  const code=$('issuerPdfCode').value;
  if(!code||!current||!isCurrent(current))return;
  try{await navigator.clipboard.writeText(code);status('Đã sao chép mã bảo mật vào bộ nhớ tạm.')}
  catch{const field=$('issuerPdfCode');field.focus();field.select();
   status('Không thể sao chép tự động. Mã đang được chọn để bạn sao chép bằng Ctrl+C.')}
 });
 $('tryIssuerPdf').addEventListener('click',()=>void tryOriginal({download:true}));
}
window.IssuerPdf={open};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();