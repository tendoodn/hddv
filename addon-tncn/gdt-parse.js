/* Parse tracuunnt.gdt.gov.vn result pages (mstcn.jsp TNCN, mstdn.jsp DN/HKD).
   Same rules as the Supabase function autotax-mst-lookup. Shared by the
   extension service worker and Node tests (no DOM needed). */
(function(root){
'use strict';
const decodeHtml=s=>String(s)
 .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"')
 .replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>')
 .replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n)||32))
 .replace(/\s+/g,' ').trim();
const textCell=html=>decodeHtml(String(html).replace(/<script\b[\s\S]*?<\/script>/gi,' ')
 .replace(/<style\b[\s\S]*?<\/style>/gi,' ').replace(/<[^>]+>/g,' '));
function normalize(value){
 const x=String(value||'').trim();
 if(!/^\d{10}(?:-\d{3}|\d{3})?$/.test(x)&&!/^\d{12}$/.test(x))return null;
 const digits=x.replace(/\D/g,'');
 return {digits,display:digits.length===13?digits.slice(0,10)+'-'+digits.slice(10):digits,
  kind:digits.length===12?'personal':digits.length===13?'branch':'business'};
}
function officialRows(html){
 const rows=[];
 for(const table of String(html).matchAll(/<table\b[^>]*class\s*=\s*["'][^"']*\bta_border\b[^"']*["'][^>]*>([\s\S]*?)<\/table>/gi)){
  for(const m of table[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
   if(/<th\b/i.test(m[1]))continue;
   const cells=[...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(x=>textCell(x[1]));
   if(cells.length>=5&&cells.some(Boolean))rows.push(cells);
  }
 }
 return rows;
}
function captchaSrc(html){
 const m=String(html).match(/<img\b[^>]*src\s*=\s*["']([^"']*captcha[^"']*)["']/i);
 return m?m[1].replace(/&amp;/gi,'&'):'';
}
// Returns {ok:false,error:'captcha_invalid'} | {ok:true,found:false} |
// {ok:true,found:true,record} | throws Error('official_response_unrecognized').
function parseLookup(html,kind,identifier){
 const n=normalize(identifier);if(!n)throw new Error('invalid_tax_code');
 const plain=textCell(html);
 if(/(?:vui\s*lòng\s*)?nhập\s*đúng\s*mã\s*xác\s*nhận|mã\s*(?:xác\s*nhận|kiểm\s*tra)\s*(?:không\s*đúng|không\s*chính\s*xác|sai)|captcha\s*(?:không\s*đúng|sai)/i.test(plain))
  return {ok:false,error:'captcha_invalid'};
 const personal=kind==='personal';
 const rows=officialRows(html);
 const ids=row=>row.map(x=>String(x||'').replace(/\D/g,''));
 const candidates=personal?
  rows.filter(r=>[1,4].some(i=>ids(r)[i]===n.digits)):
  rows.filter(r=>ids(r)[1]===n.digits);
 if(!candidates.length){
  if(!/không tìm thấy|không có dữ liệu|không tồn tại|không có thông tin/i.test(plain))
   throw new Error('official_response_unrecognized');
  return {ok:true,found:false};
 }
 const row=candidates[0];
 const record=personal?{
  mst:row[1]||n.display,name:row[2]||'',office:row[3]||'',address:'',
  status:row[6]||row[5]||row[4]||'',
  previousTaxCode:n.digits.length===12&&/^\d{10}$/.test(ids(row)[1]||'')?row[1]:''
 }:{mst:row[1]||n.display,name:row[2]||'',address:row[3]||'',office:row[4]||'',
  status:row.slice(5).join(' · ')};
 if(!/[\p{L}]/u.test(record.name))throw new Error('official_response_unrecognized');
 return {ok:true,found:true,record};
}
const api={normalize,officialRows,captchaSrc,parseLookup,textCell};
if(typeof module==='object'&&module.exports)module.exports=api;
root.AutoTaxGdtParse=api;
})(typeof self!=='undefined'?self:globalThis);
