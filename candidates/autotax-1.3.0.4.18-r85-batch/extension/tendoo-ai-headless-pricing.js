/* R18API: API-only pricing source from the actual authenticated
 * create-stock-in response. No tab, request interception, fake SKU or guessed ID.
 * If the endpoint no longer exposes an explicit variant ID and UOM, STOP.
 */
(()=>{'use strict';
const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id=x=>String(x??'');
const num=x=>typeof x==='number'&&Number.isFinite(x)?x:null;
const val=(...xs)=>xs.find(x=>x!==undefined&&x!==null);
function fromCreatedOrder(raw,expectedId){
 const order=raw?.data?.id?raw.data:raw;
 if(!order||id(order.id)!==expectedId||!UUID.test(expectedId))
  throw Error('Phản hồi create-stock-in không khớp phiếu NH.');
 // Prefer the actual order lines: list_item often has only a row ID, NOT
 // a documented sku_id; using list_item.id as SKU would import wrong stock.
 const list=[order.po_details,order.lines,order.order_details,order.list_item]
  .find(xs=>Array.isArray(xs)&&xs.length>0&&xs.length<=250&&xs.every(line=>
   UUID.test(id(val(line.variant_id,line.sku_id,line.variant?.id)))&&
   UUID.test(id(val(line.product_id,line.variant_info?.product_id,line.product?.id)))&&
   UUID.test(id(val(line.unit_id,line.uom_id,line.variant_unit_id)))));
 if(!list)throw Error('Phiếu NH thiếu ID sản phẩm liên kết hoặc đơn vị; không ghi kho bằng ID tự tạo.');
 const rows=list.map((line,i)=>{
  const candidateTax=(Array.isArray(order.list_item)?order.list_item:[])
   .filter(item=>item&&id(item.product_id)===id(line.product_id)&&
    num(item.quantity)===num(line.quantity)&&
    id(item.variant_code||'')===id(line.variant_code||line.sku_code||''));
  const matchedTax=candidateTax.length===1?candidateTax[0]:null;
  const sku=id(val(line.variant_id,line.sku_id,line.variant?.id));
  const product=id(val(line.product_id,line.variant_info?.product_id,line.product?.id));
  const uom=id(val(line.unit_id,line.uom_id,line.variant_unit_id));
  const quantity=num(line.quantity);
  // create-stock-in lines[].unit_price is VAT-inclusive in real captures;
  // native calculate-purchase-order takes pricing_original as new_price.
  const price=num(val(line.price_snapshot?.pricing_original,
   line.price_snapshot?.pricing_display,line.new_price,line.original_unit_cost));
  const rate=num(val(line.tax_info?.rate,line.tax_snapshot?.rate,
   matchedTax?.tax_snapshot?.rate));
  if(!UUID.test(sku)||!UUID.test(product)||!UUID.test(uom))
   throw Error('Thiếu ID sản phẩm đã liên kết hoặc đơn vị ở dòng '+(i+1)+'. Không ghi kho.');
  if(quantity===null||quantity<=0||price===null||price<0)
   throw Error('Tendoo chưa trả đủ số lượng và giá ở dòng '+(i+1)+'.');
  if(rate===null||rate<0)
   throw Error('Tendoo chưa trả thuế suất của dòng '+(i+1)+'. Không đoán giá trị thuế.');
  const discount=num(val(line.line_metadata?.discount_value,
   line.additional_item_info?.discount_value))??0;
  return {
   additional_item_info:{discount_value:discount,
    type:id(val(line.line_metadata?.type,line.additional_item_info?.type,'amount'))},
   barcode:id(val(line.variant_info?.barcode,line.barcode)),deleted_at:null,has_ingredient:line.has_ingredient===true,
   is_discount_overridden:line.is_discount_overridden===true,
   is_tax_overridden:line.is_tax_overridden===true,
   media:Array.isArray(val(line.variant_info?.media,line.image_urls,line.media))?
    val(line.variant_info?.media,line.image_urls,line.media):[],
   name:id(val(line.variant_info?.product_name,line.product_name,line.name)),new_price:price,
   normal_price:num(val(line.base_price,line.normal_price,price))??price,
   price_after_discount:num(val(line.price_snapshot?.pricing_display,line.price_after_discount,price))??price,
   pricing_original:num(val(line.price_snapshot?.pricing_original,line.pricing_original,price))??price,
   product_id:product,product_name:id(val(line.variant_info?.product_name,line.product_name,line.name)),
   product_type:id(val(line.variant_info?.product_type,line.product_type,'non_variant')),quantity,
   selling_price:num(val(line.retail_price,line.selling_price))??0,
   sku_code:id(val(line.variant_info?.variant_code,line.variant_code,line.sku_code)),
   // Tendoo's actual calculate-purchase-order request tags each verified
   // variant ID with its stable line index; this is NOT an invented SKU.
   sku_id:sku+'_'+i,
   sku_name:id(val(line.variant_info?.variant_name,line.variant_name,line.sku_name,'')),sku_uom_id:uom,
   tax_info:{rate},total_amount:num(val(line.total_amount,line.price_snapshot?.total_amount_after_tax))??0,
   uom:id(val(line.unit_name,line.variant_info?.unit_name,line.uom)),uom_id:uom,wholesale_price:0
  };
 });
 const issued=id(val(order.issued_at,order.created_at));
 if(!issued||Number.isNaN(Date.parse(issued)))throw Error('Tendoo không trả ngày NH hợp lệ.');
 const input={id:expectedId,created_po_at:issued,po_details:rows,
  po_detail_ingredient:[],additional_info:{discount_value:num(order.order_metadata?.discount_value)??0,
   total_tax_reduction:null,type:id(order.order_metadata?.type||'amount')},
  total_discount:num(order.discount_amount)??0,sur_charge:num(order.surcharge)??0,
  price_info:order.price_snapshot||{},roundingDecimal:false,
  invoice_id:id(order.invoice_id),invoice_type:id(order.invoice_type||'purchase'),
  media:Array.isArray(order.media_urls)?order.media_urls:[],note:id(order.note),
  option:'create_po',po_type:'in',buyer_pay:0,is_debit:true,payment_state:'un_paid',
  contact_id:'',contact_name:'',contact_phone:'',contact_avatar:'',
  payment_source_id:'',payment_source_name:''};
 if(!globalThis.AutoTaxTendooAiNativeBuild.inputOK(input,expectedId))
  throw Error('Không dựng được yêu cầu tính giá từ create-stock-in đã xác minh.');
 return input;
}
const api=Object.freeze({fromCreatedOrder});
if(typeof module==='object'&&module.exports)module.exports=api;
globalThis.AutoTaxTendooHeadlessPricing=api;
})();
