/* AutoTax 1.2.4.17: thống nhất tên file và các ZIP theo định dạng Web / Add-on. */
(()=>{'use strict';
let current=null;
const safe=s=>String(s??'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().slice(0,130)||'KhongRo';
const fileDate=value=>{const v=String(value||'').trim();
 const iso=/^(\d{4})-(\d{2})-(\d{2})/.exec(v);if(iso)return iso[3]+iso[2]+iso[1];
 const vn=/^(\d{2})\/(\d{2})\/(\d{4})/.exec(v);if(vn)return vn[1]+vn[2]+vn[3];
 return v.replace(/\D/g,'')||'KhongRoNgay';};
const bytes=async v=>v instanceof Uint8Array?v:v instanceof ArrayBuffer?new Uint8Array(v):
 v instanceof Blob?new Uint8Array(await v.arrayBuffer()):
 ArrayBuffer.isView(v)?new Uint8Array(v.buffer,v.byteOffset,v.byteLength):new TextEncoder().encode(String(v??''));
function begin(mst,alias='',from='',to=''){
 if(current)throw Error('Đang có một đợt tải chưa hoàn tất.');
 const digits=String(mst||'').replace(/\D/g,'');
 if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(digits))throw Error('MST không hợp lệ khi tạo ZIP.');
 current={mst:digits,alias:safe(alias),from:String(from||''),to:String(to||''),files:[],total:0};
}
async function capture(name,data,mime,invoiceIdentity=''){
 if(!current)throw Error('Chưa khởi tạo ZIP.');
 const nameStr=String(name||'').replace(/\\/g,'/');
 if(!nameStr||nameStr.split('/').includes('..'))throw Error('Tên tệp không hợp lệ.');
 const content=await bytes(data);if(content.length>100*1024*1024)throw Error('Tệp vượt 100 MB.');
 current.total+=content.length;if(current.total>350*1024*1024)throw Error('Dữ liệu quá 350 MB.');
 current.files.push({name:nameStr,data:content,mime,invoiceIdentity:String(invoiceIdentity||'')});return nameStr;
}
const unique=(entries)=>{const used=new Set(),out=[];
 for(const entry of entries){let name=entry.name,n=2;const dot=name.lastIndexOf('.'),root=dot<0?name:name.slice(0,dot),ext=dot<0?'':name.slice(dot);
  while(used.has(name.toLowerCase()))name=root+'_'+n+++ext;
  used.add(name.toLowerCase());out.push({name,data:entry.data});}
 return out;
};
function categorized(batch){
 const groups={excel:[],stock:[],xml:[],pdf:[],html:[],note:[],other:[]};
 for(const f of batch.files){
  const path=f.name.replace(/\\/g,'/'),parts=path.split('/').filter(Boolean),leaf=parts.at(-1)||'file';
  const lower=leaf.toLowerCase();
  if(/\.xlsx$/i.test(leaf)){
   if(/^Nhap_kho_/i.test(leaf)||/\/(?:nhap_hang|nhapkho|nhaphang)\//i.test(path))groups.stock.push({name:safe(leaf),data:f.data});
   else groups.excel.push({name:safe(leaf),data:f.data});
  }else if(/\.xml$/i.test(leaf))groups.xml.push({name:safe(leaf),data:f.data});
  else if(/\.pdf$/i.test(leaf)){
    // The user selected ONLY two tiers: PDF_Goc or PDF_Dung_Lai.
    // Drop obsolete CQT PDFs when processing a legacy job.
    // Never export tax-portal PDF nor accidental HTML saved as .pdf.
    const parsed=globalThis.AutoTaxPdfNames.parse(leaf);
    if(!parsed)continue;
    if(!(f.data.length>=5&&f.data[0]===37&&f.data[1]===80&&f.data[2]===68&&f.data[3]===70&&f.data[4]===45))continue;
    groups.pdf.push({name:parsed.name,data:f.data,identity:f.invoiceIdentity});
   }
  else if(/\.html?$/i.test(leaf)){
   // HTML nguồn thường gọi index.html: đặt theo MST người bán_ký hiệu_số HĐ.
   const parent=parts.at(-2)||'';
   const invoice=parent&&parent.toLowerCase()!=='html'?parent.replace(/\.(?:html?)$/i,''):'';
   const name=invoice&&/^index\.html?$/i.test(leaf)?safe(invoice)+'.html':
    invoice?safe(invoice)+'_'+safe(leaf):safe(leaf);
   groups.html.push({name,data:f.data});
  }else if(/(?:nguon|tra_cuu|thong_tin).*\.txt$/i.test(lower)||
            /\.txt$/i.test(lower)&&/^PDF_/i.test(parts.at(-2)||'')){
    const dir=parts.at(-2)||'';
    groups.note.push({name:/^PDF_/i.test(dir)?safe(dir)+'/'+safe(leaf):safe(leaf),data:f.data});
   }
  else groups.other.push({name:safe(leaf),data:f.data});
 }
 // One invoice identity -> ONE output. Publisher-original bytes always
 // defeat a reconstructed PDF, even if both were captured in legacy runs.
 const selected=new Map();
 for(const f of groups.pdf){
  const parsed=globalThis.AutoTaxPdfNames.parse(f.name);
  if(!parsed)continue;
  const key=f.identity||parsed.key;
  const old=selected.get(key);
  if(!old||parsed.kind==='goc'&&old.kind!=='goc')
   selected.set(key,{...f,kind:parsed.kind});
 }
 groups.pdf=[...Array.from(selected.values(),({kind,identity,...file})=>file)];
 return Object.fromEntries(Object.entries(groups).map(([key,v])=>[key,unique(v)]));
}
async function finish(){
 if(!current)throw Error('Chưa có đợt tải.');
 const batch=current;current=null;
 if(!batch.files.length)return {name:'',count:0,archive:false};
 const part=[batch.mst,fileDate(batch.from),fileDate(batch.to)].join('_');
 const g=categorized(batch),archive=(name,files)=>({name,data:Zip.writeZip(files)});
 const excel=g.excel.map((f,i)=>({name:f.name,data:f.data}));
 const formats=[];
 const formatReport=(type,entries)=>({name:'THONG_TIN_NGUON.txt',
  data:new TextEncoder().encode([
   'AUTOTAX 1.2.30.1 - TONG HOP NGUON '+type,
   'Nguon: https://hoadondientu.gdt.gov.vn/',
   'MST: '+batch.mst+' | TU: '+batch.from+' | DEN: '+batch.to,
   'So tep: '+entries.length,
   ...entries.map(f=>'- '+f.name)
  ].join('\n'))
 });
 if(g.xml.length)formats.push(archive(batch.mst+'_xml.zip',[...g.xml,formatReport('XML',g.xml)]));
 if(g.pdf.length||g.note.some(f=>/NGUON\.txt$/i.test(f.name))){
  const allSources=g.note.map(f=>f.name+'\n'+new TextDecoder().decode(f.data));
  const provenance=new TextEncoder().encode([
   'AutoTax - PDF nhà phát hành hoặc PDF dựng AutoTax',
   'MST: '+batch.mst+' | TU: '+batch.from+' | DEN: '+batch.to,
   'PDF_Goc_: PDF gốc nhận trực tiếp từ nhà phát hành.',
   'PDF_Dung_Lai_: bản dựng AutoTax, KHÔNG PHẢI PDF GỐC.',
   'Bỏ qua PDF nguồn Cổng Thuế theo lựa chọn người dùng.',
   'Chỉ một PDF cho mỗi hóa đơn, ưu tiên PDF_Goc_.',
   'Số tệp PDF: '+g.pdf.length,
   ...allSources
  ].join('\n\n'));
  formats.push(archive(batch.mst+'_pdf.zip',
    [...g.pdf,{name:'THONG_TIN_NGUON.txt',data:provenance}]));
 }
 if(g.html.length)formats.push(archive(batch.mst+'_html.zip',[...g.html,formatReport('HTML',g.html)]));
 const individual=[...excel,...g.stock,...formats];
 const count=g.excel.length+g.stock.length+g.xml.length+g.pdf.length+g.html.length+
  Number(g.pdf.length===0&&g.note.some(f=>/NGUON\.txt$/i.test(f.name)));
 if(!individual.length)throw Error('Không có tệp Excel/XML/PDF/HTML để lưu.');
 if(individual.length===1){const only=individual[0];
  if(/\.xlsx$/i.test(only.name))await AutoTaxDownloadFolder.saveRootFile(only.name,only.data,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  else await AutoTaxDownloadFolder.saveRootArchive(only.name,only.data);
  return {name:only.name,count,archive:/\.zip$/i.test(only.name)};
 }
 const name=batch.mst+'_tat_ca.zip';
 await AutoTaxDownloadFolder.saveRootArchive(name,Zip.writeZip(unique(individual)));
 return {name,count,archive:true};
}
const cancel=()=>{current=null};
window.NativeZipBatch=Object.freeze({begin,capture,finish,cancel,capturing:()=>!!current});
})();
