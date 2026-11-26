/* R8: strict VND comparison for AutoTax AI NH import. A one-dong difference
 * MUST result in a draft, never in a completed inventory purchase order. */
(()=>{'use strict';
 function dong(value){
  if(typeof value==='number')return Number.isSafeInteger(value)&&Math.abs(value)<=1e13?value:null;
  let s=String(value??'').trim();
  if(!s)return null;
  s=s.replace(/(?:₫|đ|VND)\s*$/i,'').trim().replace(/[\s\u00a0]/g,'');
  if(!/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,0+)?$/.test(s))return null;
  const num=Number(s.replace(/\./g,'').replace(/,0+$/,''));
  return Number.isSafeInteger(num)&&Math.abs(num)<=1e13?num:null;
 }
 function decide(source,nh){
  const invoice=dong(source),tendoo=dong(nh);
  if(invoice===null||tendoo===null)return {ok:false,reason:'Chưa đọc được số tiền VND nguyên đồng của cả hóa đơn và Tendoo.'};
  return {ok:true,invoice,tendoo,difference:tendoo-invoice,
    action:tendoo===invoice?'IMPORT':'DRAFT'};
 }
 function display(n){return Number(n).toLocaleString('vi-VN')+' đ'}
 const api=Object.freeze({dong,decide,display});
 if(typeof module==='object'&&module.exports)module.exports=api;
 globalThis.AutoTaxTendooMoneyR8=api;
})();
