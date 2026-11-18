/* Authorized source-PDF helper. Only exposes links/security codes already in the
 * invoice's signed/source metadata; it does not guess CAPTCHAs or manufacture PDF originals. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
let current=null,sequence=0;
const title=v=>String(v??'').slice(0,200);
const safe=v=>title(v).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');
const dateVN=value=>{
 const external=window.Report?.dateVN?.(value);if(external)return external;
 const d=value instanceof Date?value:new Date(value);
 if(Number.isNaN(d.getTime()))return '';
 return String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0')+'/'+d.getFullYear();
};
function verifiedHttps(value){
 try{const u=new URL(String(value||''));return u.protocol==='https:'?u.toString():''}
 catch{return ''}
}
const status=message=>{$('issuerPdfStatus').textContent=message};
const directPdfLink=link=>{
 try{
  const u=new URL(link);
  return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&
   !!window.IssuerPortals?.describe(u.href)&&
   (/\.(?:pdf|zip)$/i.test(u.pathname)||/\/(?:download|export)[^/]*|\/pdf(?:\/|$)|format=(?:pdf|zip)/i.test(u.pathname+u.search));
 }catch{return false}
};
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

async function open(row){
 const d=$('issuerPdfDialog'),app=window.WebInvoiceApp,stamp=++sequence;
 current=null;
 const taxView=$('viewTaxPdf');if(taxView)taxView.hidden=true;
 const replay=$('previewIssuerPdf');if(replay)replay.hidden=true;
 $('issuerPdfFile').value='';
 $('issuerPdfAttach').disabled=true;
 $('issuerPdfName').value='';$('issuerPdfCode').value='';
 $('issuerPdfLink').hidden=true;$('issuerPdfLink').removeAttribute('href');
 $('tryIssuerPdf').disabled=true;$('copyIssuerCode').disabled=true;
 $('issuerPdfMeta').textContent='Hóa đơn '+title(row.khhdon)+' / '+title(row.shdon)+
  ' · MST bên bán '+title(row.nbmst)+
  (row.nmmst?' · MST bên mua '+title(row.nmmst):'');
 status('Đang lấy dữ liệu nguồn về trang tra cứu và mã bảo mật...');
 if(!d.open)d.showModal();
 try{
  const detail=await app.fetchDetail(row);
  if(!d.open||stamp!==sequence)return;
  const source=window.HDDT.originalLookup(row,detail.head||{});
  const originalLink=verifiedHttps(source?.link);
  // A known issuer's official search page is a manual fallback, never a PDF URL.
  // Viettel requires the user to complete the slider CAPTCHA on its own portal.
  const viettelPortal=/(viettel|s[ -]?invoice)/i.test(source?.name||'')
    ?window.IssuerPortals?.sources?.find(x=>x.id==='viettel')?.portal:'';
  const link=originalLink||verifiedHttps(viettelPortal);
  const code=title(source?.code);
  const catalog=window.IssuerPortals?.describe(link);
  $('issuerPdfName').value=source?.name||catalog?.name||'Chưa xác định nhà phát hành';
  $('issuerPdfCode').value=code;
  $('copyIssuerCode').disabled=!code;
  if(link){$('issuerPdfLink').href=link;$('issuerPdfLink').hidden=false;}
  const bridge=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
  const direct=directPdfLink(link);
  const viaAddon=!!bridge?.matches(source,row,detail)&&await bridge.hasAddon();
  current={row,link,code,detail,viaAddon,direct,preview:null};
  const canAttach=!!window.WebPdfExport?.attachUserPdf;
  $('issuerPdfAttach').disabled=!canAttach;
  $('issuerPdfFile').disabled=!canAttach;
  $('tryIssuerPdf').textContent='Tải PDF gốc';
  // Always allow a real attempt: a tax-portal source PDF can exist even
  // when there is no direct issuer URL or installed Add-on.
  $('tryIssuerPdf').disabled=false;
  // Keep the CQT rendition viewer available even when neither issuer nor GDT supplied PDF bytes.
  $('viewTaxPdf').hidden=false;
  $('issuerPdfHelp').textContent=providerInstructions(source?.name||catalog?.name||'',link)+
   ' Nếu cổng đã xác thực nhưng Web bị CORS chặn, tải tệp trên chính trang phát hành hoặc dùng Add-on để nhận PDF qua phiên trang đó.';
  const previouslyAttached=window.WebPdfExport?.hasUserPdf(row);
  status((previouslyAttached?'Đã có tệp PDF được gắn trong phiên làm việc. ':
    'Bạn có thể gắn PDF tải từ cổng nhà phát hành vào đúng hóa đơn này. ')+
   (link?'Mở trang tra cứu để tải nếu cần. ':
    'Add-on sẽ thử tìm cổng chính thức qua dữ liệu nhà phát hành; một số trường hợp cần người bán cung cấp link. ')+
   'Tệp do người dùng gắn KHÔNG được tự động coi là PDF gốc đã xác minh.');
  // A click on "PDF Gốc" should preview a real available source immediately.
  // The explicit "Thử lấy PDF gốc" button remains for retrying after CAPTCHA.
  if((viaAddon||direct||sourcePdfFromTax(detail))&&d.open&&stamp===sequence)
   void tryOriginal();
 }catch(err){
  status('Chưa đọc được dữ liệu nhà phát hành: '+(err.message||String(err)));
 }
}

const MAX_SOURCE_PDF=12*1024*1024;
const isPdf=bytes=>bytes instanceof Uint8Array&&bytes.byteLength>=5&&
 bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45;
function sourcePdfFromTax(detail){
 // These bytes came in the authenticated tax-portal invoice package; never
 // replace a missing original with a PDF generated from JSON/XML.
 for(const [name,data] of Object.entries(detail?.files||{})){
  if(!/\.pdf$/i.test(name))continue;
  const bytes=data instanceof Uint8Array?data:
   data instanceof ArrayBuffer?new Uint8Array(data):null;
  if(isPdf(bytes)&&bytes.byteLength<=MAX_SOURCE_PDF)return bytes;
 }
 return null;
}
function pdfFilename(selected,origin){
 const row=selected.row;
 const issued=dateVN(selected.detail?.head?.nlap||row.tdlap).replace(/\//g,'');
 return safe((row.kind==='purchase'?'MuaVao_':'BanRa_')+
  (row.nbmst||'MST')+'_'+(row.khhdon||'KhongKyHieu')+'_'+
  (row.shdon||'KhongSo')+'_'+(issued||'KhongRoNgay')+
  (origin==='tax'?'_NGUON_CQT':'_NHA_PHAT_HANH'))+'.pdf';
}
async function fetchDirectPdf(link){
 if(!directPdfLink(link))
  throw Error('Địa chỉ không phải điểm tải PDF/ZIP của nhà phát hành đã hỗ trợ.');
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),14000);
 try{
  const res=await fetch(link,{method:'GET',mode:'cors',credentials:'omit',
   redirect:'error',signal:abort.signal,cache:'no-store'});
  if(!res.ok)throw Error('HTTP '+res.status+' từ nhà phát hành.');
  const limit=24*1024*1024;
  if(Number(res.headers.get('content-length')||0)>limit)
   throw Error('PDF/ZIP lớn hơn 24 MB.');
  const chunks=[];let size=0;
  if(res.body){
   const reader=res.body.getReader();
   for(;;){
    const {value,done}=await reader.read();if(done)break;
    size+=value.byteLength;
    if(size>limit){await reader.cancel();throw Error('PDF/ZIP vượt 24 MB.')}
    chunks.push(value);
   }
  }else{
   const part=new Uint8Array(await res.arrayBuffer());
   size=part.byteLength;chunks.push(part);
  }
  if(size<5||size>limit)throw Error('Không nhận được PDF/ZIP hợp lệ.');
  let bytes=new Uint8Array(size),offset=0;
  for(const part of chunks){bytes.set(part,offset);offset+=part.byteLength}
  if(bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4){
   if(!window.AutoTaxIssuerArchive?.extractPdf)
    throw Error('Bộ đọc ZIP nhà phát hành chưa sẵn sàng.');
   bytes=(await window.AutoTaxIssuerArchive.extractPdf(bytes)).pdf;
  }
  if(!isPdf(bytes)||bytes.byteLength>MAX_SOURCE_PDF)
   throw Error('Nhà phát hành không trả PDF thực (có thể là trang đăng nhập/CAPTCHA).');
  return bytes;
 }finally{clearTimeout(timer)}
}
async function showSourcePreview(selected,record){
 if(current!==selected||!record?.bytes)return;
 const viewer=window.WebPdfPreview?.openSource;
 if(typeof viewer!=='function')throw Error('Trình xem PDF chưa khởi tạo.');
 const tax=record.origin==='tax';
 const title=tax?'Xem PDF nguồn từ cổng Thuế':'Xem PDF gốc nhà phát hành';
 const label=tax
  ?'PDF thật trong dữ liệu cổng Thuế/CQT · Chưa tự xác minh chữ ký số.'
  :'PDF nhận từ nhà phát hành · Chưa tự xác minh chữ ký số.';
 await viewer(selected.row,record.bytes,{
  title,label,filename:pdfFilename(selected,record.origin)
 });
}
async function tryOriginal({allowPortalOpen=false,download=false}={}){
 const selected=current;if(!selected?.row)return;
 const button=$('tryIssuerPdf');button.disabled=true;
 status('Đang tìm PDF nguồn: nhà phát hành → Add-on/liên kết → cổng Thuế…');
 const failures=[];
 try{
  let bytes=null,origin='';
  // Only PDFs captured from a real supplier session may be retrieved via Add-on.
  if(selected.viaAddon){
   try{
    const bridge=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
    bytes=await bridge?.retrieve(selected.row,window.WebInvoiceApp);
    if(bytes&&!isPdf(bytes))throw Error('Add-on trả dữ liệu không phải PDF.');
    if(bytes)origin='issuer';
    else failures.push('Add-on chưa nhận được PDF cho hóa đơn này');
   }catch(e){failures.push('Add-on: '+(e.message||String(e)));bytes=null}
  }
  if(!bytes&&selected.direct){
   try{bytes=await fetchDirectPdf(selected.link);origin='issuer'}
   catch(e){failures.push('Nhà phát hành: '+(e.message||String(e)))}
  }
  // All-source engine: supplied hd goc.zip provider registry (TVAN/seller
  // mappings) chooses the issuer and a verified original-PDF route. This
  // covers every configured supplier, not just the MISA special case.
  if(!bytes&&selected.viaAddon){
   try{
    const bridge=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
    const head=selected.detail?.head||{};
    const lookup={
     link:selected.link,code:selected.code,name:$('issuerPdfName').value,
     ngcnhat:head.ngcnhat||head.NgcNhat||selected.row.ngcnhat,
     msttcgp:head.msttcgp||head.MSTTCGP||selected.row.msttcgp,
     providerInvoiceId:head.providerInvoiceId||head.dlhhdon||head.idhhdon||'',
     templateCode:head.khmshdon||selected.row.khmshdon,
     date:head.nlap||selected.row.tdlap,
     qrCode:head.qrCode||head.qrcode||''
    };
    bytes=await bridge?.fetchProvider?.(selected.row,window.WebInvoiceApp,lookup);
    if(bytes)origin='issuer';
   }catch(e){failures.push('Engine nhà phát hành: '+(e.message||String(e)))}
  }
  if(!bytes&&selected.viaAddon&&/misa|meinvoice/i.test($('issuerPdfName').value)){
   try{
    const bridge=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
    bytes=await bridge?.fetchMisa?.(selected.row,window.WebInvoiceApp,selected.code);
    if(bytes)origin='issuer';
    else failures.push('MISA chưa trả PDF trực tiếp; có thể cần CAPTCHA/token phiên');
   }catch(e){failures.push('MISA: '+(e.message||String(e)))}
  }
  if(!bytes){
   bytes=sourcePdfFromTax(selected.detail);
   if(bytes)origin='tax';
  }
  if(current!==selected)return;
  // Source registry can resolve provider portals even when the XML has
  // neither a direct URL nor a security code; the actual portal still
  // requires its own CAPTCHA or supplier login when applicable.
  if(!bytes&&allowPortalOpen&&selected.viaAddon){
   const bridge=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
   const head=selected.detail?.head||{};
   const started=await bridge?.openPortal?.(selected.row,window.WebInvoiceApp,{
    link:selected.link,code:selected.code,
    providerName:$('issuerPdfName').value,
    ngcnhat:head.ngcnhat||head.NgcNhat||selected.row.ngcnhat,
    msttcgp:head.msttcgp||head.MSTTCGP||selected.row.msttcgp,
    providerInvoiceId:head.providerInvoiceId||head.dlhhdon||head.idhhdon||'',
    templateCode:head.khmshdon||selected.row.khmshdon,
    date:head.nlap||selected.row.tdlap
   });
   if(current!==selected)return;
   if(started?.ok){
    status('Đã mở đúng hóa đơn tại cổng nhà phát hành bằng Add-on. '+
     'Hãy nhập mã/CAPTCHA nếu được yêu cầu, bấm “Tải PDF gốc” trên bảng AutoTax của cổng. '+
     'Khi nhận được PDF, quay lại Web bấm “PDF Gốc” để xem trước và tải về.');
    return;
   }
   if(started?.error)failures.push('Mở cổng qua Add-on: '+started.error);
  }
  if(!bytes&&download){
   // A GDT XML rendition is never a genuine issuer-origin PDF.
   if(typeof window.Pdf?.buildInvoicePdf!=='function')
    throw Error('Không có PDF nguồn và bộ dựng từ dữ liệu cổng Thuế chưa sẵn sàng.');
   const lookup=window.HDDT.originalLookup(selected.row,selected.detail?.head||{});
   const built=await window.Pdf.buildInvoicePdf(selected.row,selected.detail,lookup);
   if(!isPdf(built))throw Error('Không dựng được bản thể hiện từ dữ liệu Thuế.');
   const name=pdfFilename(selected,'tax').replace(/\.pdf$/i,'_BAN_DUNG_TU_XML_CQT.pdf');
   await window.WebInvoiceApp.saveFile(name,built,'application/pdf');
   status('Đã tải bản thể hiện dựng từ XML/CQT vì không có PDF nguồn. Đây KHÔNG PHẢI PDF GỐC. Bấm Xem PDF thuế để xem lại.');
   $('viewTaxPdf').hidden=false;
   return;
  }
  if(!bytes)throw Error('Chưa có PDF nguồn thật cho hóa đơn này. '+
   (failures.length?failures.join('; ')+'. ':'')+
   'Hãy mở cổng phát hành, hoàn tất xác thực/CAPTCHA và tải PDF qua trang chính thức; nếu dùng Add-on, sau đó bấm thử lại.');
  if(!isPdf(bytes)||bytes.byteLength>MAX_SOURCE_PDF)
   throw Error('Tệp PDF nguồn không hợp lệ hoặc vượt 12 MB.');
  selected.preview={bytes:new Uint8Array(bytes),origin};
  const replay=$('previewIssuerPdf');if(replay)replay.hidden=false;
  if(download){
   await window.WebInvoiceApp.saveFile(pdfFilename(selected,origin),selected.preview.bytes,'application/pdf');
   status(origin==='tax'
    ?'Đã tải PDF thật do cổng Thuế trả về (không phải PDF nhà phát hành).'
    :'Đã tải PDF gốc thực từ nhà phát hành.');
  }else{
   status(origin==='tax'
    ?'Đã nhận PDF thật từ dữ liệu cổng Thuế; đang mở xem trước. Bấm Tải PDF trong trình xem để lưu.'
    :'Đã nhận PDF từ nhà phát hành; đang mở xem trước. Bấm Tải PDF trong trình xem để lưu.');
   await showSourcePreview(selected,selected.preview);
  }
 }catch(err){
  if(current===selected){
    status('Chưa thể lấy PDF gốc: '+(err.message||String(err))+'. Có thể chọn Xem PDF thuế.');
    $('viewTaxPdf').hidden=false;
   }
 }finally{
  if(current===selected)button.disabled=false;
 }
}

async function attachDownloaded(){
 if(!current?.row)return status('Chưa chọn hóa đơn cần gắn tệp.');
 if(!window.WebPdfExport?.attachUserPdf)return status('Bản Lite không lưu tệp gắn thủ công; hãy tải PDF gốc trực tiếp về máy.');
 const file=$('issuerPdfFile').files?.[0];
 if(!file)return status('Hãy chọn PDF đã tải từ trang nhà phát hành trước.');
 if(file.size>12*1024*1024)return status('PDF không được vượt quá 12 MB.');
 const row=current.row,btn=$('issuerPdfAttach');
 btn.disabled=true;
 try{
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(current?.row!==row)return;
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
 $('issuerPdfDialog').addEventListener('close',()=>{sequence++;current=null;const replay=$('previewIssuerPdf');if(replay)replay.hidden=true;$('viewTaxPdf').hidden=true});
 const tax=document.createElement('button');
 tax.id='viewTaxPdf';tax.type='button';tax.className='outline';
 tax.textContent='Xem PDF thuế';tax.hidden=true;
 $('tryIssuerPdf').after(tax);
 tax.addEventListener('click',async()=>{
  const selected=current;if(!selected)return;
  try{
   const pdf=sourcePdfFromTax(selected.detail);
   if(pdf)await showSourcePreview(selected,{bytes:pdf,origin:'tax'});
   else await window.WebPdfPreview.open(selected.row);
  }catch(error){if(current===selected)status('Không mở được PDF thuế: '+(error.message||String(error)))}
 });
 const replay=document.createElement('button');
 replay.id='previewIssuerPdf';replay.type='button';replay.className='outline';
 replay.textContent='Xem lại PDF nguồn';replay.hidden=true;
 $('tryIssuerPdf').after(replay);
 replay.addEventListener('click',()=>{if(current?.preview)void showSourcePreview(current,current.preview)});
 $('closeIssuerPdf').addEventListener('click',()=>$('issuerPdfDialog').close());
 $('issuerPdfAttach').addEventListener('click',()=>void attachDownloaded());
 $('copyIssuerDetails').addEventListener('click',async()=>{
  if(!current?.row)return status('Chưa chọn hóa đơn.');
  const {row,detail,link,code}=current,head=detail?.head||{};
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
  if(!code)return;
  try{await navigator.clipboard.writeText(code);status('Đã sao chép mã bảo mật vào bộ nhớ tạm.')}
  catch{const field=$('issuerPdfCode');field.focus();field.select();
   status('Không thể sao chép tự động. Mã đang được chọn để bạn sao chép bằng Ctrl+C.')}
 });
 $('tryIssuerPdf').addEventListener('click',()=>void tryOriginal({download:true,allowPortalOpen:true}));
}
window.IssuerPdf={open};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();