/* R17API - build a first-party Tendoo inbound request from the LIVE NH pricing
 * request and the server's LIVE pricing response. No XLSX or invented SKU.
 * No writes happen here. A missing/inconsistent field is a hard stop.
 */
(()=>{'use strict';
const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
// First-party Tendoo pricing inputs use the real variant UUID with a
// deterministic _0/_1 row index. The finalized inbound body uses UUID only.
const PRICING_SKU=/^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?:_(\d{1,3}))?$/i;
const canonicalSku=x=>String(x||'').match(PRICING_SKU)?.[1]||'';
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=1e13;
const money=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e13;
const str=v=>String(v??'');
const first=(...xs)=>xs.find(x=>finite(x));
const num=x=>finite(x)?x:null;
function inputOK(p,poId){
 return p&&typeof p==='object'&&!Array.isArray(p)&&p.id===poId&&
 UUID.test(poId)&&Array.isArray(p.po_details)&&p.po_details.length>0&&p.po_details.length<=250&&
 p.po_details.every((row,i)=>{const m=str(row?.sku_id).match(PRICING_SKU);
  return !!m&&(!m[2]||Number(m[2])===i)&&UUID.test(str(row?.product_id))&&
  finite(row.quantity)&&row.quantity>0&&row.quantity<=1e7&&finite(row.new_price)&&row.new_price>=0&&
  UUID.test(str(row.uom_id));});
}
function makeCalculation(input,supplier){
 if(!inputOK(input,input?.id)||!UUID.test(str(supplier?.id)))throw Error('NH thiếu dữ liệu giá/SKU/NCC hợp lệ từ Tendoo.');
 return {...input,contact_id:supplier.id,contact_name:supplier.info.contact_name,
  contact_phone:str(supplier.info.contact_phone),contact_avatar:str(supplier.info.avatar||''),
  supplier_info:{...input.supplier_info,...supplier.info,id:supplier.id},buyer_pay:0,
  payment_source_id:'',payment_source_name:'',payment_state:'un_paid',is_debit:true};
}
function makeInbound({input,calculated,supplier,issuedAt,cash,invoiceTotal}){
 const data=calculated?.data||calculated;
 if(!inputOK(input,input?.id)||!UUID.test(str(supplier?.id))||
   !data||!Array.isArray(data.po_details)||data.po_details.length!==input.po_details.length)
  throw Error('Dữ liệu tính giá Tendoo không khớp SKU/phiếu đầu vào.');
 const price=data.price_info||data.price_snapshot;
 if(!price||!money(price.total_amount_final)||!finite(price.total_amount)||
  !Array.isArray(price.tax_breakdowns))throw Error('Tendoo chưa tính tổng tiền và thuế đáng tin cậy.');
 if(!money(invoiceTotal))throw Error('Hóa đơn chưa có tổng tiền VND nguyên đồng.');
 const complete=price.total_amount_final===invoiceTotal;
 if(complete&&(!cash||!UUID.test(str(cash.id))||!str(cash.name).trim()))
  throw Error('Tendoo chưa xác nhận nguồn tiền mặt để hoàn thành NH.');
 const byPosition=input.po_details.map((line,i)=>{
  const row=data.po_details[i];
  if(str(line.sku_id)!==str(row?.sku_id)||str(line.uom_id)!==str(row?.uom_id)||
     !finite(row?.price_info?.total_amount_after_tax)||!finite(row?.price_info?.total_amount_before_tax)||
     !finite(row?.price_info?.pricing_calculated)||!finite(row?.price_info?.tax_amount_total)||
     !finite(row?.tax_info?.rate))throw Error('Giá/thuế Tendoo trả về không khớp thứ tự hàng '+(i+1)+'.');
  const p=row.price_info,rate=row.tax_info.rate;
  const unitPrice=first(line.new_price,line.normal_price);if(!finite(unitPrice))throw Error('Đơn giá dòng '+(i+1)+' không hợp lệ.');
  return {
   barcode:str(line.barcode),base_price:first(line.normal_price,line.new_price),deleted_at:null,
   image_urls:Array.isArray(line.media)?line.media:[],
   is_discount_overridden:line.is_discount_overridden===true,
   is_tax_overridden:line.is_tax_overridden===true,
   line_metadata:{discount_value:num(line.additional_item_info?.discount_value)??0,
    is_discount_overridden:line.is_discount_overridden===true,
    type:str(line.additional_item_info?.type||'amount')},
   original_unit_cost:unitPrice,price_after_discount:first(line.price_after_discount,p.pricing_calculated),
   price_snapshot:{allocated_discount_amount:first(p.allocated_discount_amount,0),
    item_discount_amount:first(p.item_discount_amount,0),
    pricing_calculated:p.pricing_calculated,pricing_display:first(p.pricing_display,p.pricing_calculated),
    pricing_original:first(p.pricing_original,line.pricing_original,line.normal_price),
    tax_amount:first(p.tax_amount,0),tax_amount_total:p.tax_amount_total,
    total_amount:first(p.total_amount,p.total_amount_after_tax),
    total_amount_after_tax:p.total_amount_after_tax,total_amount_before_tax:p.total_amount_before_tax},
   product_id:str(line.product_id),product_name:str(line.product_name||line.name),
   quantity:line.quantity,retail_price:first(line.selling_price,0),
   tax_snapshot:{amount:p.tax_amount_total,is_overridden:line.is_tax_overridden===true,
    rate,tax_name:str(line.tax_info?.tax_name||'')},
   // The actual Tendoo inbound PUT carries both these prices and the
   // same variant-index unique_id used by native calculate-purchase-order.
   unit_price:unitPrice,total_amount:first(p.total_amount,p.total_amount_before_tax),
   unique_id:/_\d+$/.test(str(line.sku_id))?str(line.sku_id):str(line.sku_id)+'_'+i,
   unit_id:str(line.uom_id),unit_name:str(line.uom),unit_price:unitPrice,
   variant_code:str(line.sku_code),variant_id:canonicalSku(line.sku_id),
   variant_name:str(line.sku_name),variant_unit_id:str(line.sku_uom_id||line.uom_id)
  };
 });
 const issued=str(issuedAt||input.created_po_at);
 if(!issued||Number.isNaN(Date.parse(issued)))throw Error('Thiếu ngày NH hợp lệ.');
 const totalSku=byPosition.reduce((t,x)=>t+x.quantity,0);
 if(!finite(totalSku))throw Error('Số lượng NH không hợp lệ.');
 const snapshot={surcharge:first(price.surcharge,0),tax_breakdowns:price.tax_breakdowns,
  total_amount:price.total_amount,total_amount_final:price.total_amount_final,
  total_discount_amount:first(price.total_discount_amount,0),
  total_tax_amount:first(price.total_tax_amount,0),total_tax_reduction:first(price.total_tax_reduction,0)};
 const body={buyer_amount:complete?price.total_amount_final:0,
  contact_id:supplier.id,discount_amount:first(input.total_discount,snapshot.total_discount_amount,0),
  id:input.id,invoice_id:str(input.invoice_id),invoice_type:str(input.invoice_type||data.invoice_type),
  is_debit:!complete,issued_at:issued,lines:byPosition,material_lines:[],media_urls:Array.isArray(input.media)?input.media:[],
  note:str(input.note),option:'create_po',
  order_metadata:{discount_value:num(input.additional_info?.discount_value)??0,
   skip_notify_negative_stock:false,total_tax_reduction:null,
   type:str(input.additional_info?.type||'amount')},
  order_status:complete?'completed':'processing',payment_status:complete?'paid':'un_paid',
  price_snapshot:snapshot,purchase_order_type:'in',roundingDecimal:input.roundingDecimal===true,
  supplier_id:supplier.id,supplier_info:{...supplier.info,id:supplier.id},
  surcharge:first(input.sur_charge,0),total_quantity_material:0,total_quantity_sku:totalSku,
  ...(complete?{payment_date:new Date().toISOString(),payment_method_id:cash.id,payment_method_name:cash.name}:{})};
 // Never create a final-stock movement with an unverified amount, SKU or supplier.
 if(body.lines.some(x=>!UUID.test(x.variant_id)||!finite(x.total_amount)||!finite(x.quantity)||x.quantity<=0)||
  !UUID.test(body.supplier_id))throw Error('Không đủ bằng chứng để nhập kho qua API.');
 return {body,complete,actual:snapshot.total_amount_final,expected:invoiceTotal,
  precheck:{issued_at:issued,lines:byPosition.map(x=>({variant_id:x.variant_id}))}};
}
const api=Object.freeze({inputOK,makeCalculation,makeInbound});
if(typeof module==='object'&&module.exports)module.exports=api;
globalThis.AutoTaxTendooAiNativeBuild=api;
})();
