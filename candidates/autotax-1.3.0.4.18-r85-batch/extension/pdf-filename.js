/* AutoTax 1.3.0.4.1 canonical invoice filenames. */
(()=>{'use strict';
const digits=v=>String(v??'').replace(/\D/g,'');
const safe=v=>String(v??'').replace(/[^A-Za-z0-9]/g,'');
function number(v){const d=digits(v);if(!d||d.length>20)throw Error('Thiếu hoặc sai số hóa đơn.');return d.padStart(8,'0');}
function date(v){const s=String(v??'').trim();let m=/^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/.exec(s);let d=m?m[3]+m[2]+m[1]:'';
if(!d){m=/^(\d{2})[\/-](\d{2})[\/-](\d{4})(?:$|T|\s)/.exec(s);d=m?m[1]+m[2]+m[3]:/^\d{8}$/.test(s)?s:'';}
if(!d)return 'KhongRoNgayKy';const day=+d.slice(0,2),month=+d.slice(2,4),year=+d.slice(4),c=new Date(Date.UTC(year,month-1,day));return year>=1900&&c.getUTCFullYear()===year&&c.getUTCMonth()===month-1&&c.getUTCDate()===day?d:'KhongRoNgayKy';}
function signedDate(row={},head={}){for(const v of [head?.seller?.time,head?.signatureTime,head?.nky,head?.ngayKy,row?.signatureTime,row?.nky,row?.ngayKy,row?.ngayky,row?.signedDate]){const d=date(v);if(d!=='KhongRoNgayKy')return d;}return 'KhongRoNgayKy';}
function invoiceStem(row={},head={},sellerOverride=''){const seller=digits(sellerOverride||head?.nbmst||row?.nbmst||''),series=safe(head?.khhdon||row?.khhdon||'');if(!/^(?:\d{10}|\d{12}|\d{13})$/.test(seller)||!series)throw Error('Thiếu MST người bán hoặc ký hiệu hóa đơn.');return series+'_'+number(head?.shdon??row?.shdon??'')+'_'+seller;}
function stem(row={},head={},sellerOverride=''){return invoiceStem(row,head,sellerOverride)+'_'+signedDate(row,head);}
function name(row={},head={},kind='goc',sellerOverride=''){if(!['goc','dung_lai'].includes(kind))throw Error('Loại PDF không hợp lệ.');return stem(row,head,sellerOverride)+'_pdf_'+kind+'.pdf';}
function fileName(row={},head={},ext='xml',sellerOverride=''){if(!['xml','html','png'].includes(ext))throw Error('Định dạng không hợp lệ.');return stem(row,head,sellerOverride)+'.'+ext;}
function parse(filename){const leaf=String(filename||'').replace(/\\/g,'/').split('/').pop();const make=(series,no,seller,day,kind)=>({key:(seller+'_'+series.toUpperCase()+'_'+number(no)).toLowerCase(),kind:kind.toLowerCase(),signedDate:day,name:series+'_'+number(no)+'_'+seller+'_'+day+'_pdf_'+kind.toLowerCase()+'.pdf'});
let m=/^([A-Za-z0-9]+)_(\d{1,20})_(\d{10}|\d{12}|\d{13})_(\d{8}|KhongRoNgayKy)_pdf_(goc|dung_lai)\.pdf$/i.exec(leaf);if(m)return make(m[1],m[2],m[3],date(m[4]),m[5]);
m=/^([A-Za-z0-9]+)_(\d{1,20})_(\d{10}|\d{12}|\d{13})_pdf_(goc|dung_lai)\.pdf$/i.exec(leaf);if(m)return make(m[1],m[2],m[3],'KhongRoNgayKy',m[4]);
const a=/^PDF_(Goc|Dung_Lai)_(\d{10}|\d{12}|\d{13})_([A-Za-z0-9]+)\.pdf$/i.exec(leaf),b=/^([A-Za-z0-9]+)_(\d{10}|\d{12}|\d{13})_PDF_(Goc|Dung_Lai)\.pdf$/i.exec(leaf);const merged=a?a[3]:b?.[1],seller=a?a[2]:b?.[2],kind=a?a[1]:b?.[3],p=merged&&/^(\d?[A-Za-z]\d{2}[A-Za-z]{1,5})(\d{1,20})$/i.exec(merged);return p?make(p[1],p[2],seller,'KhongRoNgayKy',kind):null;}
const pngName=(row={},head={},sellerOverride='')=>invoiceStem(row,head,sellerOverride)+'_PNG_Dung_Lai.png';
function parsePng(filename){const leaf=String(filename||'').replace(/\\/g,'/').split('/').pop(),m=/^([A-Za-z0-9]+)_(\d{8,20})_(\d{10}|\d{12}|\d{13})_(\d{8}|KhongRoNgayKy)\.png$/i.exec(leaf);if(!m){const p=/^([A-Za-z0-9]+)_(\d{8,20})_(\d{10}|\d{12}|\d{13})_PNG_Dung_Lai\.png$/i.exec(leaf);if(p)return {series:p[1],number:p[2],sellerMst:p[3],signedDate:'KhongRoNgayKy',name:leaf};}return m?{series:m[1],number:m[2],sellerMst:m[3],signedDate:date(m[4]),name:leaf}:null;}
globalThis.AutoTaxPdfNames=Object.freeze({number,date,signedDate,stem,name,fileName,parse,pngName,parsePng});
})();