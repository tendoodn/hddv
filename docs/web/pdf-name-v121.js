/* AutoTax canonical PDF filename: KY_HIEU_00000000_MST_PDF_Goc|Dung_Lai.pdf
 * Preserve all leading zeroes; pad shorter numeric API invoice values to 8.
 * Backward-compatible parser handles older PDF_Goc_MST_KyHieuSo layouts.
 */
(()=>{'use strict';
const safe=v=>String(v??'').replace(/[^A-Za-z0-9]/g,'');
const digits=v=>String(v??'').replace(/\D/g,'');
const validSeller=v=>/^(?:\d{10}|\d{12}|\d{13})$/.test(v);
function number(v){
 const d=digits(v);
 if(!d||d.length>20)throw Error('Thiếu hoặc sai số hóa đơn.');
 return d.padStart(8,'0');
}
function stem(row={},head={},sellerOverride=''){
 const seller=digits(sellerOverride||head?.nbmst||row?.nbmst||'');
 const series=safe(head?.khhdon||row?.khhdon||'');
 if(!validSeller(seller))throw Error('Thiếu MST người bán khi đặt tên PDF.');
 if(!series)throw Error('Thiếu ký hiệu hóa đơn.');
 return series+'_'+number(head?.shdon??row?.shdon??'')+'_'+seller;
}
function name(row={},head={},kind='goc',sellerOverride=''){
 const suffix=kind==='goc'?'Goc':kind==='dung_lai'?'Dung_Lai':null;
 if(!suffix)throw Error('Chỉ đặt tên PDF_Goc hoặc PDF_Dung_Lai.');
 return stem(row,head,sellerOverride)+'_PDF_'+suffix+'.pdf';
}
function parse(filename){
 const leaf=String(filename||'').replace(/\\/g,'/').split('/').pop();
 let match=/^([A-Za-z0-9]+)_(\d{1,20})_(\d{10}|\d{12}|\d{13})_PDF_(Goc|Dung_Lai)\.pdf$/i.exec(leaf);
 const make=(series,no,seller,kind)=>({
  key:(seller+'_'+series.toUpperCase()+'_'+number(no)).toLowerCase(),
  kind:kind.toLowerCase(),name:series+'_'+number(no)+'_'+seller+'_PDF_'+(kind.toLowerCase()==='goc'?'Goc':'Dung_Lai')+'.pdf'
 });
 if(match)return make(match[1],match[2],match[3],match[4]);
 // Old Web: PDF_Goc_MST_KyHieuSo; old TEST19: KyHieuSo_MST_PDF_Goc.
 const oldWeb=/^PDF_(Goc|Dung_Lai)_(\d{10}|\d{12}|\d{13})_([A-Za-z0-9]+)\.pdf$/i.exec(leaf);
 const oldTest=/^([A-Za-z0-9]+)_(\d{10}|\d{12}|\d{13})_PDF_(Goc|Dung_Lai)\.pdf$/i.exec(leaf);
 const merged=oldWeb?oldWeb[3]:oldTest?.[1];
 const seller=oldWeb?oldWeb[2]:oldTest?.[2];
 const kind=oldWeb?oldWeb[1]:oldTest?.[3];
 if(merged){
  const parts=/^(\d?[A-Za-z]\d{2}[A-Za-z]{1,5})(\d{1,20})$/i.exec(merged);
  if(parts)return make(parts[1],parts[2],seller,kind);
 }
 return null;
}
function pngName(row={},head={},sellerOverride=''){
 return stem(row,head,sellerOverride)+'_PNG_Dung_Lai.png';
}
function parsePng(filename){
 const leaf=String(filename||'').replace(/\\/g,'/').split('/').pop();
 const match=/^([A-Za-z0-9]+)_(\\d{8,20})_(\\d{10}|\\d{12}|\\d{13})_PNG_Dung_Lai\\.png$/i.exec(leaf);
 return match?{series:match[1],number:match[2],sellerMst:match[3],name:leaf}:null;
}
globalThis.AutoTaxPdfNames=Object.freeze({number,stem,name,parse,pngName,parsePng});
})();
