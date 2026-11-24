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
 app.progress('Đang tải PDF: gốc nhà phát hành → PDF dựng AutoTax '+(index+1)+'/'+total);
 const source=window.AutoTaxPdfSource;
 const resolved=await source.resolve(row,app);
 let {origin,bytes,lookup,detail,reason,timings,sourceMethod,sourceHost}=resolved;
 // The direct issuer link can download a valid PDF into Chrome while CORS
 // prevents Web from reading it for ZIP. If the user explicitly attaches
 // THAT PDF to this invoice, use the identical bytes instead of rendering.
 // Keep the source marked as user-supplied (not independently verified).
 const supplied=suppliedPdf.get(invoiceKey(row));
 if(origin!=='issuer'&&supplied&&isPdf(supplied.bytes)){
  origin='user_supplied';bytes=supplied.bytes;
  sourceMethod='user-attached-issuer-file-unverified';
  sourceHost='';reason='Người dùng gắn PDF đã tải từ cổng nhà phát hành; chưa xác minh chữ ký số.';
 }
 if(!bytes)throw Error(reason);
 // The list can omit nbmst; only a verified seller MST from the invoice
 // detail or the matching signed-in seller account is acceptable.
 let meta=detail;
 let seller=String(meta?.head?.nbmst||row.nbmst||
  (row.kind==='sold'?app.getMst?.():'')||'').replace(/\D/g,'');
 // Real source PDF bytes can arrive before invoice metadata. Fetch detail
 // for the seller's MST, never substitute the buyer's/session MST for purchases.
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(seller)){
  try{
   const lookedUp=await app.fetchDetail(row);
   if(lookedUp&&!lookedUp.error){meta=lookedUp;seller=String(
    lookedUp.head?.nbmst||row.nbmst||(row.kind==='sold'?app.getMst?.():'')).replace(/\D/g,'');}
  }catch{/* Explicit error below; never write PDF_Goc_KhongMST. */}
 }
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(seller))
  throw Error('Thiếu MST người bán; không xuất PDF_Goc_KhongMST.');
 const series=String(meta?.head?.khhdon||row.khhdon||'').replace(/[^0-9A-Za-z]/g,'');
 const number=String(meta?.head?.shdon??row.shdon??'').replace(/\D/g,'').replace(/^0+(?=\d)/,'');
 if(!series||!number)throw Error('Thiếu ký hiệu hoặc số hóa đơn; không xuất PDF tên sai.');
 const stem=safe(series+number+'_'+seller);
 const routes={
  issuer:{directory:'PDF',kind:'original'},
  user_supplied:{directory:'PDF',kind:'user_supplied'},
  rendered:{directory:'PDF',kind:'rendered'}
 };
 if(!routes[origin])throw Error('Không lấy được PDF gốc hoặc không đủ dữ liệu hóa đơn để dựng PDF AutoTax.');
 const {directory,kind}=routes[origin];
 // The file's actual bytes are unchanged. A source provided manually
 // retains unverified provenance in THONG_TIN_NGUON, never 'issuer-verified'.
 // Canonical archive filename: PDF_Goc_MSTban_KyHieuSo or PDF_Dung_Lai_MSTban_KyHieuSo.
 // Keep the original PDF bytes completely unchanged.
 const filename=window.AutoTaxPdfNames.name({...row,nbmst:seller},meta?.head||{},
   kind==='rendered'?'dung_lai':'goc',seller);
 return {name:directory+'/'+filename,data:bytes,kind,reason,
  // Provenance-independent invoice identity ensures original wins over
  // reconstructed PDF even when their file names differ by seller MST.
  identity:invoiceKey(row),
  sourceOriginal:kind==='original',
  ...(kind==='user_supplied'?{originalUserFilename:supplied?.filename||''}:{}),
  timings,sourceMethod,sourceHost,
  resolveMs:Math.round(clock()-started),
  providerName:lookup?.name||'',providerId:lookup?.providerId||'',
  providerLink:lookup?.link||'',lookupCode:lookup?.code||lookup?.secretCode||''};
}

async function create(rows,mode='original'){
 if(!['pdf','original'].includes(mode))throw Error('Chế độ xuất PDF không hợp lệ.');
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
 // One invoice/filename identity -> one PDF. When the same invoice occurs
 // twice in the export rows, the issuer original takes precedence over the
 // AutoTax rebuilt copy. Never save both for the same invoice.
 const byInvoice=new Map();
 for(const file of outputs.filter(Boolean)){
  const identity=file.identity||file.name.replace(/^PDF\//,'')
   .replace(/^PDF_(?:Goc|Dung_Lai)_/i,'').toLocaleLowerCase('vi-VN');
  const previous=byInvoice.get(identity);
  const rank={rendered:0,user_supplied:1,original:2};
  if(!previous||(rank[file.kind]??-1)>(rank[previous.kind]??-1))
   byInvoice.set(identity,file);
 }
 const results=[...byInvoice.values()],
  originals=results.filter(x=>x.kind==='original').length,
  attachments=results.filter(x=>x.kind==='tax_attachment').length,
  userSupplied=results.filter(x=>x.kind==='user_supplied').length,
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
  'Thu tu nut TAI PDF: PDF GOC NHA PHAT HANH -> PDF DUNG AUTOTAX.',
  'PDF_Dung_Lai: chi khi nha phat hanh khong tra PDF; ban dung AutoTax KHONG PHAI PDF GOC.',
  'PDF_Goc: byte PDF nguon, bao gom tep nguoi dung chu dong gan; nguon gan CHUA XAC MINH chu ky.',
  'NPH DA XAC MINH: '+originals+'; NGUOI DUNG GAN PDF: '+userSupplied+'.',
  'Bo qua PDF nguon CQT theo lua chon nguoi dung.',
  'Tong: '+results.length+' tep PDF; NPH '+originals+'; Nguoi dung '+userSupplied+
   '; CQT '+attachments+'; Dung lai '+rendered+'; loi '+errors.length+'.',
  'SO NHA PHAT HANH CO BYTE PDF GOC TRONG LAN XUAT NAY: '+issuerCounts.size,
  ...[...issuerCounts].sort((a,b)=>b[1]-a[1]).map(([provider,n])=>provider+': '+n+' tep PDF goc')
 ];
 for(const x of results.filter(x=>x.kind==='tax_attachment')){
  guide.push('',x.name,
   'Loai: PDF NGUON CQT (LEGACY)',
   'Nha phat hanh: '+(x.providerName||'Chua xac dinh'),
   'Link tra cuu: '+(x.providerLink||'Khong co'),
   'Ma bao mat: '+(x.lookupCode||'Khong co'),
   'Ly do dung nguon CQT: '+(x.reason||'Yeu cau truc tiep PDF tu cong Thue'));
 }
 for(const x of results.filter(x=>x.kind==='user_supplied')){
  guide.push('',x.name,'Loai: PDF DO NGUOI DUNG GAN TU LINK TAI NHA PHAT HANH; CHUA XAC MINH CHU KY/NGUON DOC LAP.',
   'Ten tep da gan: '+(x.originalUserFilename||'Khong ro'),
   'SHA-256 se duoc tinh tren byte PDF chinh xac da gan.',
   'Ly do: '+(x.reason||'Nguoi dung chu dong gan PDF'));
 }
 for(const x of results.filter(x=>x.kind==='rendered')){
  let host='';
  try{host=new URL(String(x.providerLink||'')).hostname}catch{}
  guide.push('',x.name,'Loai: BAN DUNG AUTOTAX TU DU LIEU HOA DON - KHONG PHAI PDF GOC HOAC PDF NGUON CQT.',
   'Nha phat hanh nhan dien: '+(x.providerName||'Chua biet')+
    ' ('+(x.providerId||'unknown')+')',
   'Host cong phat hanh: '+(host||'Khong co'),
   'Ma tra cuu trong du lieu: '+(x.lookupCode?'Co':'Khong'),
   'Ly do dung: '+(x.reason||'Khong the lay PDF nha phat hanh'));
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
   'Nguon: '+(file.kind==='original'?'PDF nha phat hanh':file.kind==='user_supplied'?'PDF do nguoi dung gan - CHUA XAC MINH NGUON/CHU KY':file.kind==='tax_attachment'?'PDF nguon CQT':'PDF dung AutoTax (KHONG PHAI GOC)'),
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

window.WebPdfExport={create,attachUserPdf,hasUserPdf,one:row=>pdfForInvoice(row,0,1,'original')};
})();