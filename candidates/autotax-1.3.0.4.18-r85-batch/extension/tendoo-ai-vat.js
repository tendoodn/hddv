/* AutoTax TEST28-R5: pure, deterministic VAT planner for authenticated Tendoo AI.
 * No guessed rates: every tax code, label and value comes from GET rate-list.
 * No duplicate/order guessing: match exactly one source invoice line to each row.
 */
(()=>{'use strict';
const norm=s=>String(s??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
 .replace(/đ/gi,'d').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\s+/g,' ');
const rate=s=>{
 const v=String(s??'').trim().normalize('NFKC').toLocaleLowerCase('vi-VN');
 if(!v)return null;
 const n=norm(v);
 if(['kct','khong chiu thue','khong chiu thue gtgt'].includes(n))return {kind:'exempt'};
 if(['kktnt','kkknt','khong ke khai tinh nop thue','khong tinh thue','khong ke khai'].includes(n))return {kind:'notdeclared'};
 const match=/(?:^|\s)(0|5|8|10)(?:[.,]0+)?\s*%?(?:\s|$)/.exec(v);
 return match?{kind:'percent',value:Number(match[1])}:null;
};
function equalRate(a,b){return !!a&&!!b&&a.kind===b.kind&&(a.kind!=='percent'||a.value===b.value)}
function matchCatalog(source,rates){
 const options=rates.filter(r=>r&&typeof r.code==='string'&&r.code&&
   typeof r.label==='string'&&r.label&&r.value!==undefined&&r.value!==null&&
   Number.isFinite(Number(String(r.value).replace('%',''))));
 const matches=options.filter(x=>equalRate(source,rate(x.label)));
 if(matches.length!==1)return null;
 const o=matches[0];return {code:o.code,label:o.label,value:Number(String(o.value).replace('%',''))};
}
function plan(invoiceLines,products,rates){
 if(!Array.isArray(invoiceLines)||!Array.isArray(products)||!Array.isArray(rates)||
  !products.length||invoiceLines.length!==products.length)
  return {ready:false,reason:'Số dòng hóa đơn và dòng Tendoo không khớp; kiểm tra VAT thủ công.'};
 const used=new Set(),updates=[];
 for(const p of products){
  const options=invoiceLines.map((line,i)=>({line,i})).filter(({line,i})=>!used.has(i)&&
   norm(line.name)===norm(p.product_name)&&Math.abs(Number(line.quantity)-Number(p.quantity))<1e-8);
  if(options.length!==1)return {ready:false,reason:'Tên hoặc số lượng sản phẩm trùng/khác hóa đơn; không tự chọn mức thuế.'};
  const {line,i}=options[0];used.add(i);
  const source=rate(line.vatRate);
  if(!source)return {ready:false,reason:'Hóa đơn thiếu thuế suất của một hoặc nhiều dòng; cần người dùng xác minh.'};
  const selected=matchCatalog(source,rates);
  if(!selected)return {ready:false,reason:'Không tìm thấy duy nhất thuế suất tương ứng trong danh mục thuế Tendoo.'};
  const id=Number(p.extracted_product_id??p.extractedProductId);
  const price=Number(p.price),quantity=Number(p.quantity);
  if(!Number.isSafeInteger(id)||id<=0||!Number.isFinite(price)||price<0||
      !Number.isFinite(quantity)||quantity<=0)
   return {ready:false,reason:'Thiếu mã sản phẩm, giá hoặc số lượng đáng tin cậy.'};
  const code=String(p.tax_rate_code??p.taxRateCode??'').trim();
  const label=String(p.tax_rate_label??p.taxRateLabel??'').trim();
  const value=p.tax_rate_value??p.taxRateValue;
  const empty=!code&&!label&&(value===null||value===undefined||value==='');
  if(!empty){
   if(code===selected.code&&label===selected.label&&
      Math.abs(Number(value)-selected.value)<1e-8)continue;
   return {ready:false,reason:'Tendoo đã có thuế suất khác hóa đơn; cần kiểm tra thủ công trước khi tạo phiếu.'};
  }
  updates.push({extractedProductId:id,price,quantity,
   taxRateCode:selected.code,taxRateLabel:selected.label,taxRateValue:selected.value});
 }
 return {ready:updates.length===0,updates,reason:updates.length?'Đang ghi và xác minh thuế GTGT theo hóa đơn.':''};
}
const api=Object.freeze({rate,plan,matchCatalog});
if(typeof module==='object'&&module.exports)module.exports=api;
globalThis.AutoTaxTendooVat=api;
})();
