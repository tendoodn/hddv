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
  standaloneNative.setAttribute('download',safe(
   'PDF_Goc_'+String(row?.nbmst||'KhongMST').replace(/\D/g,'')+'_'+(row?.khhdon||'')+String(row?.shdon??'')+'.pdf'));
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

// A Chrome installation without the extension must NOT lose the original
// Web-only PDF flow. This is a SOURCE download dialog, never the invoice viewer.
function openWebOnly(row,lookup={},detail=null,message=''){
 const dialog=$('issuerPdfDialog');
 if(!dialog)return false;
 const selected={row,lookup,detail,preview:null,context:context()};
 current=selected;
 $('issuerPdfMeta').textContent='Hóa đơn '+String(row.khhdon||'')+
  ' / '+String(row.shdon??'')+' · Tải trực tiếp qua Web, không cần Add-on.';
 $('previewIssuerPdf').hidden=true;
 $('retryIssuerPdf').hidden=true;
 $('openIssuerViaAddon').hidden=true;
 $('issuerPdfFile').value='';
 $('issuerPdfAttach').disabled=true;
 $('tryIssuerPdf').disabled=false;
 $('tryIssuerPdf').textContent='Tải HĐ gốc';
 updateLookup(selected,lookup,detail);
 status(message||'Có thể tải PDF trực tiếp qua Web. Nếu nguồn không trả PDF, AutoTax dùng bản dựng.');
 if(!dialog.open)dialog.showModal();
 return true;
}

async function open(row,trigger=null){
 // The PDF Gốc row action launches the real AutoTax Add-on immediately.
 // Never open an invoice preview or the legacy PDF source dialog here.
 const application=app();
 const notice=message=>{
  if(trigger?.isConnected){
   let line=trigger.parentElement?.querySelector('[data-autotax-addon-status]');
   if(!line){
    line=document.createElement('small');
    line.dataset.autotaxAddonStatus='1';
    line.className='result-help';
    line.setAttribute('role','status');
    line.style.display='block';
    trigger.parentElement?.append(line);
   }
   if(line)line.textContent=String(message||'');
  }else application?.progress?.(String(message||''));
 };
 if(!row||!application?.getAccount?.()?.id){
  notice('Hãy đăng nhập AutoTax trước khi mở Add-on PDF gốc.');
  return;
 }
 const bridge=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
 const cached=application.peekDetail?.(row);
 const lookup=sourceModule()?.lookupFor?.(row,cached?.error?null:cached)||{};
 if(!bridge?.openPanel){
  openWebOnly(row,lookup,cached?.error?null:cached,
   'Add-on không khả dụng. Chế độ Web độc lập vẫn tải PDF trực tiếp; không mở trang xem hóa đơn.');
  return;
 }
 notice('Đang mở AutoTax Add-on cho hóa đơn này…');
 // Important: invoke directly within the user's click, BEFORE any await,
 // so Chrome can recognize the gesture for sidePanel.open.
 try{
  const opened=await bridge.openPanel(row,application,lookup);
  if(!opened?.ok){
   notice(String(opened?.error||'Không mở được Add-on, chuyển sang tải PDF trực tiếp trên Web.'));
   openWebOnly(row,lookup,cached?.error?null:cached,
    'Chưa kết nối Add-on: '+String(opened?.error||'Không có phản hồi')+
    '. Web vẫn thử lấy PDF gốc độc lập.');
   return;
  }
  notice(opened?.warning||'Đã mở Add-on. Chọn Thử tải lại PDF gốc nếu cần xác thực nhà phát hành.');
  // The signed invoice detail can contain MISA's source lookup code absent
  // from the GDT list. Enrich only AFTER the Add-on was opened.
  try{
   const detail=cached&&!cached.error?cached:await application.fetchDetail(row);
   if(!detail)return;
   const complete=sourceModule()?.lookupFor?.(row,detail)||lookup;
   const queued=await bridge.queueInvoice?.(row,application,complete);
   if(queued?.ok)notice('Đã chuyển hóa đơn và mã tra cứu sang Add-on để tải PDF gốc.');
   else if(queued?.error)notice('Add-on đã mở; cần đồng bộ mã tra cứu: '+
      String(queued.error).slice(0,160));
  }catch(error){
   notice('Đã mở Add-on. Chưa cập nhật được mã tra cứu: '+
     String(error?.message||error).slice(0,160));
  }
 }catch(error){
  notice('Chưa mở được Add-on: '+String(error?.message||error).slice(0,170));
  openWebOnly(row,lookup,cached?.error?null:cached,
   'Chưa mở được Add-on. Web vẫn có thể thử tải PDF trực tiếp.');
 }
}

function pdfFilename(selected,record){
 const row=selected.row;
 const prefix=record.origin==='issuer'?'PDF_Goc_':record.origin==='tax'?'PDF_CQT_':'PDF_Dung_Lai_';
 const seller=String(row.nbmst||'KhongMST').replace(/\D/g,'')||'KhongMST';
 return safe(prefix+seller+'_'+(row.khhdon||'KhongKyHieu')+String(row.shdon??'KhongSo'))+'.pdf';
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
   status('Đang tìm PDF nhà phát hành và cổng Thuế…');
   record=await sourceModule().resolve(selected.row,app());
   if(!isCurrent(selected))return;
   updateLookup(selected,record.lookup,record.detail);
  }
  const missingIssuer=record.origin!=='issuer';
  $('openIssuerViaAddon').hidden=!missingIssuer;
  retryButton.hidden=!missingIssuer;
  if(!record.bytes)throw Error(record.reason||'Chưa có dữ liệu PDF cho hóa đơn này.');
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
 $('issuerPdfFile').addEventListener('change',()=>{
  $('issuerPdfAttach').disabled=!current?.row||!$('issuerPdfFile').files?.length;
 });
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