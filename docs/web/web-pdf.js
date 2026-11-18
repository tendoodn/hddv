/* AutoTax source-PDF routing.
 * Priority: issuer original PDF -> source PDF returned by hoadondientu/CQT.
 * If neither source returns a real PDF, report an error; do not synthesize a replacement here.
 */
(()=>{
'use strict';
const safe=v=>String(v||'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,65);

/* PDF downloaded by the user from an official issuer portal.
   It stays in this browser tab's memory; NO backend upload, localStorage or
   automatic claims about the document's issuer/signature/provenance. */
const suppliedPdf=new Map();
let suppliedBytes=0,activeAccount='';
const MAX_SUPPLIED_FILES=16, MAX_SUPPLIED_TOTAL=64*1024*1024, MAX_PDF_BYTES=12*1024*1024;
// Clear in-memory files when the logged-in account changes, including logout.
function scopedAccount(){
 const id=String(window.WebInvoiceApp?.getAccount?.()?.id||'');
 if(id!==activeAccount){suppliedPdf.clear();suppliedBytes=0;activeAccount=id}
 return id;
}
const invoiceKey=row=>JSON.stringify([
 scopedAccount(),row?.kind||'',row?.form||'',
 String(row?.nbmst||'').replace(/\D/g,''),
 String(row?.nmmst||'').replace(/\D/g,''),
 row?.khmshdon||'',row?.khhdon||'',String(row?.shdon??'')
]);
const isPdf=bytes=>bytes instanceof Uint8Array&&bytes.byteLength>=5&&
 bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45;
function attachUserPdf(row,bytes,filename=''){
 if(!scopedAccount())throw Error('Cần đăng nhập AutoTax trước khi gắn PDF.');
 if(!row?.shdon||!row?.nbmst)throw Error('Chọn hóa đơn có số và MST bên bán trước khi gắn tệp.');
 if(!isPdf(bytes)||bytes.byteLength>MAX_PDF_BYTES)
  throw Error('Tệp phải là PDF hợp lệ và không vượt quá 12 MB.');
 const key=invoiceKey(row),old=suppliedPdf.get(key);
 if(!old&&suppliedPdf.size>=MAX_SUPPLIED_FILES)
  throw Error('Một phiên chỉ giữ tối đa 16 tệp. Hãy xuất các tệp đã chọn trước.');
 if(suppliedBytes-(old?.bytes.byteLength||0)+bytes.byteLength>MAX_SUPPLIED_TOTAL)
  throw Error('Tổng tệp PDF trong bộ nhớ vượt 64 MB. Hãy tải báo cáo rồi làm mới trang.');
 suppliedBytes=suppliedBytes-(old?.bytes.byteLength||0)+bytes.byteLength;
 suppliedPdf.set(key,{bytes,filename:safe(filename||'NguoiDungTaiLen.pdf')});
 return {count:suppliedPdf.size,bytes:suppliedBytes};
}
const hasUserPdf=row=>suppliedPdf.has(invoiceKey(row));

// Do not fetch arbitrary URLs from invoice metadata. A PDF is source-origin
// eligible only on one of the issuer domains explicitly listed in our catalog.
const readPdf=async url=>{
 const source=new URL(url);
 if(source.protocol!=='https:'||source.username||source.password||
    (source.port&&source.port!=='443')||
    !window.IssuerPortals?.describe(source.href)||
    !(/\.(?:pdf|zip)$/i.test(source.pathname)||/\/(?:download|export)[^/]*|\/pdf(?:\/|$)|format=(?:pdf|zip)/i.test(source.pathname+source.search)))return null;
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),12000);
 try{
  const res=await fetch(source.href,{credentials:'omit',mode:'cors',redirect:'error',
   signal:abort.signal,cache:'no-store'});
  if(!res.ok)throw Error('HTTP '+res.status);
  const max=24*1024*1024;
  if(Number(res.headers.get('content-length')||0)>max)throw Error('PDF/ZIP vượt 24 MB.');
  // Enforce the limit while streaming, not after allocating an unbounded body.
  const chunks=[];let size=0;
  if(res.body){
   const reader=res.body.getReader();
   for(;;){
    const {value,done}=await reader.read();if(done)break;
    size+=value.byteLength;
    if(size>max){await reader.cancel();throw Error('PDF/ZIP vượt 24 MB.')}
    chunks.push(value);
   }
  }else{
   const data=new Uint8Array(await res.arrayBuffer());
   size=data.byteLength;chunks.push(data);
  }
  if(size>max||size<5)throw Error('PDF/ZIP không hợp lệ.');
  const b=new Uint8Array(size);let at=0;
  for(const chunk of chunks){b.set(chunk,at);at+=chunk.byteLength}
  if(b[0]===80&&b[1]===75&&b[2]===3&&b[3]===4)
   return (await window.AutoTaxIssuerArchive.extractPdf(b)).pdf;
  if(b.byteLength>MAX_PDF_BYTES||b[0]!==37||b[1]!==80||
     b[2]!==68||b[3]!==70||b[4]!==45)throw Error('Nguồn không phải PDF hợp lệ.');
  return b;
 }finally{clearTimeout(timer)}
};
const validPdf=b=>b instanceof Uint8Array&&b.byteLength>=5&&
 b[0]===37&&b[1]===80&&b[2]===68&&b[3]===70&&b[4]===45;
function fromSourceFiles(inv){
 for(const [name,data] of Object.entries(inv?.files||{})){
  if(!/\.pdf$/i.test(name))continue;
  const u=data instanceof Uint8Array?data:data instanceof ArrayBuffer?new Uint8Array(data):null;
  if(u&&u.byteLength<=MAX_PDF_BYTES&&validPdf(u))return u;
 }
 return null;
}
async function pdfForInvoice(row,index,total,mode){
 const invoice=[row.khhdon,row.shdon].filter(Boolean).join('_');
 const app=window.WebInvoiceApp;
 app.progress((mode==='tax'?'Đang lấy PDF từ cổng Thuế ':'Đang lấy PDF gốc nhà phát hành ')+
  (index+1)+'/'+total);
 const detail=await app.fetchDetail(row);
 const signature=detail?.head?.seller?.time||detail?.head?.signatureTime||'';
 const dateForFilename=window.Report.dateVN(signature||detail?.head?.nlap||row.tdlap).split('/').join('');
 const sellerMst=String(row.nbmst||detail?.head?.seller?.mst||'KhongRoMST').replace(/\D/g,'')||'KhongRoMST';
 const invoiceCode=safe(String(row.mhdon||row.mccqt||[row.khhdon,row.shdon].filter(Boolean).join('_')||'KhongRoMa'));
 const direction=row.kind==='purchase'?'MuaVao':'BanRa';
 const name=safe(sellerMst+'_'+(row.khhdon||'KhongKyHieu')+'_'+(row.shdon||'KhongSo'));
 const lookup=window.HDDT.originalLookup(row,detail.head);

 const taxPdf=fromSourceFiles(detail);
 if(mode==='tax'){
  // Reuse the generator used by the View PDF dialog; preserve its layout.
  if(!window.Pdf?.buildInvoicePdf)
   throw Error('Bộ dựng PDF chưa tải. Vui lòng làm mới trang.');
  const built=await window.Pdf.buildInvoicePdf(row,detail,lookup);
  if(!validPdf(built))throw Error('Bộ dựng PDF không tạo được tệp PDF hợp lệ: '+invoice);
  return {name:'PDF_Dung_Lai_Tu_CQT_Khong_Phai_Goc/'+name+'.pdf',
   data:built,kind:'rendered',sourceOriginal:false,
   providerName:lookup.name||'',providerLink:lookup.link||'',lookupCode:lookup.code||''};
 }

 let bytes=null,failure='';
 if(window.AutoTaxIssuerBridge?.matches?.(lookup,row,detail)||
    window.AutoTaxVinvoiceBridge?.matches?.(lookup,row,detail)){
  const bridge=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
  try{
   bytes=await bridge.retrieve(row,app);
   if(!bytes)failure='Add-on chưa có PDF gốc đã nhận từ phiên nhà phát hành.';
  }catch(e){failure=e.message||String(e)}
 }
 if(!bytes&&lookup.link){
  try{
   bytes=await readPdf(lookup.link);
   if(!bytes&&!failure)failure='Liên kết nhà phát hành chưa trả PDF trực tiếp.';
  }catch(e){if(!failure)failure=e.message||String(e)}
 }else if(!bytes&&!failure){
  failure='Không có liên kết nhà phát hành trong dữ liệu hóa đơn.';
 }
 if(bytes&&validPdf(bytes)){
  return {name:'PDF_goc_nha_phat_hanh/'+name+'.pdf',
   data:bytes,kind:'original',providerName:lookup.name||'',
   providerLink:lookup.link||'',lookupCode:lookup.code||''};
 }

 // Quy tắc AutoTax: nếu không lấy được PDF gốc từ nhà phát hành,
 // chỉ dùng PDF thật do cổng hoadondientu/CQT trả về.
 // All supplier registry from hd goc.zip: try its verified official
 // direct PDF route for EVERY mapped TVAN/seller, not just MISA.
 // This runs only after cache/direct source checks and before CQT fallback.
 if(!bytes){
  const addon=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
  const head=detail?.head||{};
  try{
   bytes=await addon?.fetchProvider?.(row,app,{
    ...lookup,
    templateCode:head.khmshdon||row.khmshdon,
    date:head.nlap||row.tdlap,
    ngcnhat:head.ngcnhat||head.NgcNhat||row.ngcnhat,
    msttcgp:head.msttcgp||head.MSTTCGP||row.msttcgp,
    providerInvoiceId:head.providerInvoiceId||head.dlhhdon||head.idhhdon||'',
    qrCode:head.qrCode||head.qrcode||''
   });
   if(bytes&&validPdf(bytes))
    return {name:'PDF_goc_nha_phat_hanh/'+name+'.pdf',
      data:bytes,kind:'original',sourceOriginal:true,
      providerName:lookup.name||'Nhà phát hành',
      providerLink:lookup.link||'',lookupCode:lookup.code||''};
  }catch(e){failure='Engine nhiều nhà phát hành: '+(e.message||String(e))}
 }
 // MISA can expose its official DownloadHandler PDF by lookup code.
 // The extension fetch is fixed to MISA's allowlisted origin, no cookies.
 if(!bytes&&/misa|meinvoice/i.test(String(lookup.name||lookup.link||''))&&lookup.code){
  const addon=window.AutoTaxIssuerBridge||window.AutoTaxVinvoiceBridge;
  try{
   bytes=await addon?.fetchMisa?.(row,app,lookup.code);
   if(bytes&&validPdf(bytes))
    return {name:'PDF_goc_nha_phat_hanh/'+name+'.pdf',
     data:bytes,kind:'original',providerName:lookup.name||'MISA meInvoice',
     providerLink:lookup.link||'',lookupCode:lookup.code||''};
  }catch(e){failure='MISA: '+(e.message||String(e))}
 }
 if(taxPdf){
  return {name:'PDF_NGUON_TU_CONG_THUE/'+name+'.pdf',
   data:taxPdf,kind:'tax_attachment',sourceOriginal:true,
   reason:failure||'Không lấy được PDF gốc nhà phát hành',
   providerName:lookup.name||'',providerLink:lookup.link||'',lookupCode:lookup.code||''};
 }

 // The supplied hd goc.zip uses XML export for GDT; when its archive has no
 // PDF attachment, preserve the downloadable tax rendition with a clear label.
 if(typeof window.Pdf?.buildInvoicePdf!=='function')
  throw Error('Không có PDF nguồn và bộ dựng từ XML Thuế chưa sẵn sàng. '+failure);
 const generated=await window.Pdf.buildInvoicePdf(row,detail,lookup);
 if(!validPdf(generated))throw Error('Không dựng được PDF từ dữ liệu Thuế: '+invoice);
 return {name:'PDF_Dung_Lai_Tu_CQT_Khong_Phai_Goc/'+name+'.pdf',
  data:generated,kind:'rendered',sourceOriginal:false,reason:failure,
  providerName:lookup.name||'',providerLink:lookup.link||'',lookupCode:lookup.code||''};
}

async function create(rows,mode='original'){
 if(!['tax','original'].includes(mode))throw Error('Chế độ xuất PDF không hợp lệ.');
 if(!rows.length)throw Error('Không có hóa đơn trong phạm vi xuất.');
 const app=window.WebInvoiceApp,outputs=new Array(rows.length),errors=[];
 let offset=0;
 // Two workers: faster than sequential while limiting pressure on the tax portal.
 const worker=async()=>{
  for(;;){
   const index=offset++;
   if(index>=rows.length)return;
   try{outputs[index]=await pdfForInvoice(rows[index],index,rows.length,mode)}
   catch(e){errors.push('Hóa đơn '+(rows[index].khhdon||'')+' / '+
    (rows[index].shdon||'')+': '+(e.message||String(e)))}
  }
 };
 await Promise.all(Array.from({length:Math.min(2,rows.length)},worker));
 const results=outputs.filter(Boolean),
  originals=results.filter(x=>x.kind==='original').length,
  attachments=results.filter(x=>x.kind==='tax_attachment').length,
  userSupplied=0,
  sourceOriginals=results.filter(x=>x.sourceOriginal).length,
  rendered=results.filter(x=>x.kind==='rendered').length;
 // Save every PDF independently; preserve a separate provenance report for rebuilt files.
 const guide=[
  'AutoTax - BAO CAO NGUON PDF',
  'Thu tu nguon PDF GOC: NHA PHAT HANH -> CONG HOADONDIENTU/CQT.',
  'PDF_Dung_Lai_Tu_CQT_Khong_Phai_Goc: ban the hien tu du lieu thue, KHONG PHAI PDF GOC.',
  'PDF_goc_nha_phat_hanh: PDF nhan truc tiep tu nguon nha phat hanh.',
  'PDF_NGUON_TU_CONG_THUE: PDF that do cong hoadondientu/CQT tra ve khi khong lay duoc ban nha phat hanh.',
  'Neu ca hai nguon PDF goc khong co, chi che do PDF dung moi dung du lieu hoa don.',
  'Tong: '+results.length+' tep PDF; NPH '+originals+'; CQT '+attachments+'; Dung lai '+rendered+'; loi '+errors.length+'.'
 ];
 for(const x of results.filter(x=>x.kind==='tax_attachment')){
  guide.push('',x.name,
   'Loai: PDF NGUON TU CONG HOADONDIENTU/CQT',
   'Nha phat hanh: '+(x.providerName||'Chua xac dinh'),
   'Link tra cuu: '+(x.providerLink||'Khong co'),
   'Ma bao mat: '+(x.lookupCode||'Khong co'),
   'Ly do dung nguon CQT: '+(x.reason||'Yeu cau truc tiep PDF tu cong Thue'));
 }
 for(const x of results.filter(x=>x.kind==='rendered')){
  guide.push('',x.name,'Loai: BAN DUNG TU XML/CQT — KHONG PHAI PDF GOC',
   'Ly do khong co PDF nguon: '+(x.reason||'Co quan Thue chi tra du lieu XML'));
 }
 if(errors.length)guide.push('LOI KHONG XUAT DUOC:',...errors);
 if(!results.length)throw Error('Không lấy được PDF từ nhà phát hành hoặc cổng hoadondientu/CQT.');
 for(const file of results)
  await app.saveFile(file.name,file.data,'application/pdf');
 if(errors.length||attachments||rendered)
  await app.saveFile('NGUON_PDF_MA_TRA_CUU.txt',guide.join('\n'),'text/plain');

 return {mode,count:results.length,originals,rendered,attachments,userSupplied,sourceOriginals,errors};
}

window.WebPdfExport={create,attachUserPdf,hasUserPdf};
})();