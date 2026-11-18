/* Export the selected PDF source or the existing AutoTax rendition. */
(()=>{
'use strict';
const safe=v=>String(v||'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,65);
const clock=()=>globalThis.performance?.now?.()??Date.now();
// SHA-256 is computed over the exact Uint8Array handed to the downloader.
// This is a source manifest, not a claim that an unreadable disk file was verified.
async function sha256(bytes){
 if(!globalThis.crypto?.subtle?.digest)return 'Chua_ho_tro_tren_trinh_duyet';
 const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
}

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

async function pdfForInvoice(row,index,total,mode){
 const started=clock();
 const app=window.WebInvoiceApp;
 app.progress((mode==='tax'?'Đang dựng PDF AutoTax ':'Đang tìm PDF hóa đơn ')+(index+1)+'/'+total);
 const stem=safe(String(row.nbmst||'KhongRoMST').replace(/\D/g,'')+'_'+String(row.khhdon||'KhongKyHieu')+String(row.shdon??'KhongSo'));
 const source=window.AutoTaxPdfSource;
 if(mode==='tax'){
  const detail=await app.fetchDetail(row);
  const lookup=window.HDDT.originalLookup(row,detail.head);
  if(!window.Pdf?.buildInvoicePdf)
   throw Error('Bộ dựng PDF chưa tải. Vui lòng làm mới trang.');
  const built=await window.Pdf.buildInvoicePdf(row,detail,lookup);
  if(!source.validPdf(built))throw Error('Bộ dựng PDF không tạo được tệp PDF hợp lệ.');
  return {name:'PDF_Dung_Lai_Tu_CQT_Khong_Phai_Goc/PDF_Dung_Lai_'+stem+'.pdf',
   data:built,kind:'rendered',sourceOriginal:false,resolveMs:Math.round(clock()-started),
   providerName:lookup.name||'',providerLink:lookup.link||'',lookupCode:lookup.code||''};
 }

 const {origin,bytes,lookup,reason,timings,sourceMethod,sourceHost}=await source.resolve(row,app);
 if(!bytes)throw Error(reason);
 const routes={
  issuer:{directory:'PDF_goc_nha_phat_hanh',kind:'original'},
  tax:{directory:'PDF_NGUON_TU_CONG_THUE',kind:'tax_attachment'},
  rendered:{directory:'PDF_Dung_Lai_Tu_CQT_Khong_Phai_Goc',kind:'rendered'}
 };
 if(!routes[origin])throw Error('Không thể lấy PDF gốc, PDF nguồn CQT hoặc dựng PDF từ dữ liệu hóa đơn.');
 const {directory,kind}=routes[origin];
 const prefix=kind==='original'?'PDF_Goc_':kind==='tax_attachment'?'PDF_CQT_':'PDF_Dung_Lai_';
 const filename=prefix+stem+'.pdf';
 return {name:directory+'/'+filename,data:bytes,kind,reason,sourceOriginal:origin!=='rendered',
  timings,sourceMethod,sourceHost,
  resolveMs:Math.round(clock()-started),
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
   catch(e){
    const row=rows[index];
    let official='';
    try{
     const lookup=window.AutoTaxPdfSource.lookupFor(row);
     official=window.AutoTaxIssuerStandalone?.portalUrl?.(row,lookup)||'';
    }catch{/* A missing registry must not break the failure report. */}
    errors.push('Hóa đơn '+(row.khhdon||'')+' / '+(row.shdon||'')+
      ': '+(e.message||String(e))+
      (official?' · Cổng nhà phát hành để tải thủ công: '+official:''));
   }
  }
 };
 await Promise.all(Array.from({length:Math.min(2,rows.length)},worker));
 const results=outputs.filter(Boolean),
  originals=results.filter(x=>x.kind==='original').length,
  attachments=results.filter(x=>x.kind==='tax_attachment').length,
  userSupplied=0,
  sourceOriginals=results.filter(x=>x.sourceOriginal).length,
  rendered=results.filter(x=>x.kind==='rendered').length;
 const issuerCounts=new Map();
 for(const file of results.filter(x=>x.kind==='original')){
  const provider=String(file.providerName||file.sourceHost||'Chưa xác định nhà phát hành').slice(0,100);
  issuerCounts.set(provider,(issuerCounts.get(provider)||0)+1);
 }
 // Save every PDF independently; preserve a separate provenance report for rebuilt files.
 const guide=[
  'AutoTax - BAO CAO NGUON PDF',
  'Thu tu nut TAI HD GOC: PDF GOC NHA PHAT HANH -> PDF BYTE NGUON CQT -> PDF DUNG AUTOTAX.',
  'PDF_Dung_Lai_Tu_CQT_Khong_Phai_Goc: CHI KHI KHONG CO 2 NGUON TREN; ban dung AutoTax, KHONG PHAI PDF GOC.',
  'PDF_goc_nha_phat_hanh: PDF nhan truc tiep tu nguon nha phat hanh.',
  'PDF_NGUON_TU_CONG_THUE: PDF that do cong hoadondientu/CQT tra ve khi khong lay duoc ban nha phat hanh.',
  'Tong: '+results.length+' tep PDF; NPH '+originals+'; CQT '+attachments+'; Dung lai '+rendered+'; loi '+errors.length+'.',
  'SO NHA PHAT HANH CO BYTE PDF GOC TRONG LAN XUAT NAY: '+issuerCounts.size,
  ...[...issuerCounts].sort((a,b)=>b[1]-a[1]).map(([provider,n])=>provider+': '+n+' tep PDF goc')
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
  guide.push('',x.name,'Loai: BAN DUNG AUTOTAX TU DU LIEU HOA DON - KHONG PHAI PDF GOC HOAC PDF NGUON CQT.',
   'Ly do dung: '+(x.reason||'Khong the lay PDF nha phat hanh va PDF nguon CQT'));
 }
 if(errors.length)guide.push('LOI KHONG XUAT DUOC:',...errors);
 if(!results.length){
  await app.saveFile('NGUON_PDF_MA_TRA_CUU.txt',guide.join('\n'),'text/plain');
  return {mode,count:0,originals:0,rendered:0,attachments:0,userSupplied:0,
    sourceOriginals:0,errors};
 }
 for(const file of results){
  const contentHash=await sha256(file.data).catch(()=>'Khong_tinh_duoc');
  const saveStart=clock();
  await app.saveFile(file.name,file.data,'application/pdf');
  guide.push('', 'TEP: '+file.name,
   'Nguon: '+(file.kind==='original'?'PDF nha phat hanh':file.kind==='tax_attachment'?'PDF nguon CQT':'PDF dung AutoTax (KHONG PHAI GOC)'),
   'Dung luong byte: '+file.data.byteLength,
   'SHA-256 byte nguon: '+contentHash,
   'Kenh nguon: '+(file.sourceMethod||'khong ro'),
   'Host nha phat hanh/CQT: '+(file.sourceHost||'khong co / PDF dung'),
   'Thoi gian truy xuat PDF (ms): '+Math.round(file.resolveMs||0),
   ...(file.timings?[ 'Chi tiet CQT (ms): '+file.timings.detailMs,
      'Nhan PDF nha phat hanh (ms): '+file.timings.issuerMs,
      'Tong resolve (ms): '+file.timings.totalMs]:[]),
   'Thoi gian ban giao cho bo tai (ms): '+Math.round(clock()-saveStart));
 }
 guide.push('Luu y: SHA-256 tren byte nguon dung de doi chieu voi tep tai ve; trinh duyet khong doc lai tep tren o dia.');
 await app.saveFile('NGUON_PDF_MA_TRA_CUU.txt',guide.join('\n'),'text/plain');

 return {mode,count:results.length,originals,rendered,attachments,userSupplied,sourceOriginals,
  issuerProviderCount:issuerCounts.size,issuerByProvider:Object.fromEntries(issuerCounts),errors};
}

window.WebPdfExport={create,attachUserPdf,hasUserPdf};
})();