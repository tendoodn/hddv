/* Locale-safe Tendoo currency parser for first-party ticket UI only.
 * Vietnamese rules: dot groups thousands, comma marks decimals.
 * No parseFloat("2.806") and no mutation of PDF numeric data.
 */
(()=>{'use strict';
function parse(value){
 const text=String(value??'').trim().replace(/\s|\u00a0|₫|đ|vnd/gi,'');
 if(!text||!/^[-+]?\d[\d.,]*$/.test(text))return null;
 const neg=/^-/.test(text),u=text.replace(/^[-+]/,'');
 if(!(/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,4})?$/.test(u)))return null;
 const normalized=u.replace(/\./g,'').replace(',','.');
 const result=Number(normalized)*(neg?-1:1);
 return Number.isFinite(result)&&Math.abs(result)<=1e13?result:null;
}
const display=value=>new Intl.NumberFormat('vi-VN',{useGrouping:true,maximumFractionDigits:4}).format(value);
const equal=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(.0001,Math.abs(b)*1e-8);
const consistent=line=>{
 const q=Number(line?.quantity),price=Number(line?.price),amount=Number(line?.amount);
 return Number.isFinite(q)&&q>0&&Number.isFinite(price)&&price>=0&&
  Number.isFinite(amount)&&Math.abs(q*price-amount)<=Math.max(1,Math.abs(amount)*.001);
};
globalThis.AutoTaxPriceVi=Object.freeze({parse,display,equal,consistent});
})();
