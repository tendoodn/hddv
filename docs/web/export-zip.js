/* AutoTax 1.1.22: deterministic per-format exports, flat ZIP entries and provenance. */
(()=>{
 'use strict';
 let pending=null;
 const enc=new TextEncoder();
 const MIME_XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
 const safe=value=>String(value??'').replace(/[\/\\:*?"<>|\x00-\x1f]/g,'_').replace(/^\.+/,'').trim().slice(0,120)||'KhongRo';
 const basename=path=>safe(String(path||'').replace(/\\/g,'/').split('/').pop());
 const asBytes=async data=>{
  if(data instanceof Uint8Array)return data;
  if(data instanceof ArrayBuffer)return new Uint8Array(data);
  if(ArrayBuffer.isView(data))return new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
  if(data instanceof Blob)return new Uint8Array(await data.arrayBuffer());
  return enc.encode(String(data??''));
 };
 async function capture(name,data,mime){
  if(!pending)throw Error('Không có phiên xuất đang chạy.');
  const path=String(name||'').replace(/\\/g,'/');
  if(!path||path.split('/').some(x=>!x||x==='.'||x==='..'))throw Error('Đường dẫn không an toàn.');
  const bytes=await asBytes(data);
  if(bytes.byteLength>100*1024*1024)throw Error('Tệp vượt 100 MB.');
  pending.push({name:path,data:bytes,mime:mime||'application/octet-stream'});
  return path;
 }
 function period(){
  const p=window.WebInvoiceApp?.getPeriod?.()||{};
  const date=s=>{
   const raw=String(s||'');
   const iso=/^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
   if(iso)return iso[3]+iso[2]+iso[1];
   const vn=/^(\d{2})\/(\d{2})\/(\d{4})/.exec(raw);
   return vn?vn[1]+vn[2]+vn[3]:'KhongRoNgay';
  };
  const mst=String(window.WebInvoiceApp?.getMst?.()||'').replace(/\D/g,'')||'KhongRoMST';
  const alias=document.querySelector('.mst-picker-card.selected .mst-picker-choice small')?.textContent?.trim()||
   (document.querySelector('#mst option:checked')?.value?document.querySelector('#mst option:checked')?.textContent?.replace(mst,'').replace(/^[-–\s]+/,'').trim():'')||
   (window.WebInvoiceApp?.getRows?.()||[]).find(x=>x.kind==='purchase')?.nmten||
   (window.WebInvoiceApp?.getRows?.()||[]).find(x=>x.kind==='sold')?.nbten||'TenMST';
  return {mst,from:date(p.from),to:date(p.to),alias:safe(alias).slice(0,75)};
 }
 function names(){
  const p=period(),base=p.mst+'_'+p.from+'_'+p.to;
  return {
   excel:'Bang_ke_chi_tiet_'+base+'.xlsx',
   xml:'XML_'+base+'.zip',html:'HTML_'+base+'.zip',
   pdfTax:'PDF_Dung_Tu_Thue_'+base+'.zip',
   pdf:'PDF_'+base+'.zip',
   all:'Tai_tat_ca_'+base+'.zip'
  };
 }
 function isKind(file,kind){
  const n=file.name.toLowerCase();
  if(kind==='excel')return /\.xlsx$/i.test(n)&&!/\/(?:nhap_hang|nhapkho|nhaphang)\//i.test(file.name)&&!/^nhap_kho_/i.test(basename(file.name))&&!/tao_them_sp/i.test(n);
  if(kind==='xml')return /\.xml$/i.test(n);
  if(kind==='html')return /\.html?$/i.test(n);
  // Unified PDF export. Both ORIGINAL and reconstructed AutoTax PDF
  // must belong to the same PDF ZIP. The previous split silently excluded
  // the fallback PDF and caused "Không có dữ liệu PDF để xuất".
  if(kind==='pdf'){
    const name=basename(file.name);
    // Canonical PDF_Goc_MST_KyHieuSo and legacy KyHieuSo_MST_PDF_Goc.
    return /^PDF_(?:Goc|Dung_Lai)_[0-9]{10,13}_.+\.pdf$/i.test(name)||
      /^.+_[0-9]{10,13}_PDF_(?:Goc|Dung_Lai)\.pdf$/i.test(name);
   }
  if(kind==='pdfTax')return false; // retired internal export mode
  return false;
 }
 function group(files,kind){
  // PDF is a strict one-invoice/one-file output. Legacy PDF attached to
  // HTML/XML packages is not an independent issuer original; ignore it.
  // If both versions arrive for one seller+series+number, only PDF_Goc wins.
  if(kind==='pdf'){
   const selected=new Map();
   for(const f of files.filter(f=>isKind(f,'pdf'))){
    const name=basename(f.name);
    const canonical=/^PDF_(Goc|Dung_Lai)_([0-9]{10,13})_(.+)\.pdf$/i.exec(name);
    const legacy=/^(.+)_([0-9]{10,13})_PDF_(Goc|Dung_Lai)\.pdf$/i.exec(name);
    if(!canonical&&!legacy)continue;
    // A pathname that names a PDF but holds no real PDF bytes cannot
    // silently pass into the archive or suppress another valid source.
    const data=f.data;
    if(!(data instanceof Uint8Array)||data.byteLength<5||
       data[0]!==37||data[1]!==80||data[2]!==68||data[3]!==70||data[4]!==45)continue;
    const origin=(canonical?canonical[1]:legacy[3]).toLowerCase()==='goc';
    const seller=canonical?canonical[2]:legacy[2];
    const seriesAndNo=canonical?canonical[3]:legacy[1];
    const invoiceKey=(seller+'_'+seriesAndNo).toLocaleLowerCase('vi-VN');
    const canonicalName='PDF_'+(origin?'Goc':'Dung_Lai')+'_'+seller+'_'+seriesAndNo+'.pdf';
    const old=selected.get(invoiceKey);
    if(!old||(origin&&!old.original))
      selected.set(invoiceKey,{name:'PDF/'+canonicalName,data,originalPath:f.name,original:origin});
   }
   return [...selected.values()].map(({original,...entry})=>entry);
  }
  const out=[],used=new Set();
  for(const f of files.filter(f=>isKind(f,kind))){
   const pieces=f.name.replace(/\\/g,'/').split('/').filter(Boolean);
   let name=basename(f.name);
   // Invoice-specific HTML packages often repeat the same "index.html" filename.
   if(kind==='html'&&pieces.length>2){const invoice=safe(pieces.at(-2));name=/^index\.html?$/i.test(name)?invoice+'.html':invoice+'_'+name;}
   const dot=name.lastIndexOf('.'),stem=dot===-1?name:name.slice(0,dot),ext=dot===-1?'':name.slice(dot);
   let suffix=2;
   while(used.has(name.toLocaleLowerCase('vi-VN')))name=stem+'_'+suffix+++ext;
   used.add(name.toLocaleLowerCase('vi-VN'));
   out.push({name,data:f.data,originalPath:f.name});
  }
  return out;
 }
 function sourceText(kind,items,extra=''){
  const p=period();
  const source=kind==='pdfTax'?'PDF dựng từ dữ liệu hóa đơn do cổng Thuế cung cấp, KHÔNG PHẢI PDF GỐC.':
    kind==='xml'?'XML từ gói hóa đơn điện tử của cổng Thuế.':
    kind==='html'?'HTML được lấy từ dữ liệu gói tra cứu cổng Thuế.':
    'Bảng kê được AutoTax tạo từ dữ liệu tra cứu.';
  return [
   'AutoTax '+(document.querySelector('meta[name="application-version"]')?.content||'1.2.30.4.12')+' - TONG HOP NGUON TEP',
   'Dinh dang: '+kind.toUpperCase(),
   'Ma so thue: '+p.mst,
   'Khoang ngay: '+p.from+' - '+p.to,
   'Nguon: https://hoadondientu.gdt.gov.vn/',
   source,
   'So tep: '+items.length,
   'Danh sach:',
   ...items.map(f=>'- '+f.name+' | '+f.originalPath),
   extra
  ].join('\r\n');
 }
 function category(files,kind){
  const entries=group(files,kind);
  if(!entries.length)throw Error('Không có dữ liệu '+kind.toUpperCase()+' để xuất.');
  return entries.map(f=>({name:f.name,data:f.data})).concat([{
   name:'THONG_TIN_NGUON.txt',data:enc.encode(sourceText(kind,entries,
    files.filter(f=>/nguon_pdf_ma_tra_cuu\.txt$/i.test(f.name)).map(f=>new TextDecoder().decode(f.data)).join('\n')))
  }]);
 }
 async function saveResult(files,label){
  const output=names(),storage=window.AutoTaxDownloadFolder;
  if(label==='excel'){
   const x=group(files,'excel');
   if(x.length!==1)throw Error('Mỗi lần xuất Excel cần đúng một tệp XLSX.');
   await storage.saveRootFile(output.excel,x[0].data,MIME_XLSX);
   return output.excel;
  }
  if(label==='all'||label==='TatCa'){
   const books=group(files,'excel');
   if(books.length!==1)throw Error('Gói tổng thiếu đúng một bảng kê Excel.');
   const all=[{name:output.excel,data:books[0].data}];
   for(const kind of ['xml','html']){
    const selected=group(files,kind);
    if(selected.length)all.push({name:output[kind],data:window.Zip.writeZip(category(files,kind))});
   }
   const pdfEntries=[],pdfNotes=[];
   for(const kind of ['pdf']){
    if(!group(files,kind).length)continue;
    const selected=category(files,kind);
    for(const file of selected){
     if(file.name==='THONG_TIN_NGUON.txt'){
      pdfNotes.push(new TextDecoder().decode(file.data));
      continue;
     }
     pdfEntries.push(file);
    }
   }
   if(pdfEntries.length)pdfEntries.push({
    name:'THONG_TIN_NGUON.txt',
    data:enc.encode(['AUTOTAX - TONG HOP NGUON PDF','Moi file PDF chi duoc phan loai mot lan.',
     ...pdfNotes].join('\n\n'))
   });
   if(pdfEntries.length){
    const used=new Set(),normalized=[];
    for(const file of pdfEntries){let name=file.name,n=2;
     const dot=name.lastIndexOf('.'),stem=dot<0?name:name.slice(0,dot),ext=dot<0?'':name.slice(dot);
     while(used.has(name.toLowerCase()))name=stem+'_'+n+++ext;
     used.add(name.toLowerCase());normalized.push({name,data:file.data});
    }
    all.push({name:'PDF_'+[period().mst,period().from,period().to].join('_')+'.zip',data:window.Zip.writeZip(normalized)});
   }
   for(const f of files)if(/\.xlsx$/i.test(f.name)&&!isKind(f,'excel'))all.push({name:basename(f.name),data:f.data});
   await storage.saveRootArchive(output.all,window.Zip.writeZip(all));
   return output.all;
  }
  if(['xml','html','pdf'].includes(label)){
   // When every invoice fails, keep the diagnostic report downloadable
   // instead of masking its real errors with the generic "no PDF data".
   const failedPdf=label==='pdf'&&!group(files,'pdf').length;
   const entries=failedPdf?[{
    name:'THONG_TIN_NGUON.txt',
    data:enc.encode('Không tải được PDF nào.\n'+files
      .filter(f=>/nguon_pdf_ma_tra_cuu\.txt$/i.test(f.name))
      .map(f=>new TextDecoder().decode(f.data)).join('\n'))
   }]:category(files,label);
   const zip=window.Zip.writeZip(entries);
   await storage.saveRootArchive(output[label],zip);
   return output[label];
  }
  if(!files.length)throw Error('Không có tệp xuất phiếu nhập kho.');
  const p=period(),name='Nhap_kho_'+p.mst+'_'+p.from+'_'+p.to+'.zip';
  await storage.saveRootArchive(name,window.Zip.writeZip(files.map(f=>({name:basename(f.name),data:f.data}))));
  return name;
 }
 async function batch(job,label){
  if(pending)throw Error('Đang có phiên xuất dữ liệu khác.');
  if(!window.Zip?.writeZip||!window.AutoTaxDownloadFolder?.saveRootArchive||
    !window.AutoTaxDownloadFolder?.saveRootFile)throw Error('Chưa có bộ ZIP hoặc quyền lưu file.');
  pending=[];
  try{
   const result=await job();
   const files=pending;
   if(files.reduce((sum,f)=>sum+f.data.byteLength,0)>350*1024*1024)
    throw Error('Tổng dữ liệu vượt 350 MB. Hãy xuất theo tháng.');
   pending=null;
   window.WebInvoiceApp?.progress?.('Đang đóng gói và ghi tệp xuống thiết bị…');
   const written=await saveResult(files,label);
   window.WebInvoiceApp?.progress?.('Đã lưu hoàn tất: '+written);
   return result;
  }finally{pending=null}
 }
 const mark=()=>pending?pending.length:0;
 const rollback=n=>{if(pending&&Number.isInteger(n))pending.length=Math.max(0,Math.min(n,pending.length))};
 window.AutoTaxZipExport=Object.freeze({isCapturing:()=>pending!==null,capture,batch,mark,rollback});
})();
