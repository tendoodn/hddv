/* AutoTax 1.2.30.5 Candidate: per-user/MST encrypted, device-only SKU catalogs.
 * DATA365 cloud synchronization is retired; user Auth and licenses remain server side.
 */
(()=>{
'use strict';
const validPlatform=p=>p==='misa'||p==='tendoo';
const normMst=v=>String(v||'').replace(/\D/g,'');
const validMst=v=>/^(?:\d{10}|\d{12}|\d{13})$/.test(normMst(v));
const cacheKey=(user,platform,mst)=>'stock-catalog-v1242:'+user+':'+platform+':'+normMst(mst);
const valid=payload=>!!payload&&Array.isArray(payload.products)&&payload.products.length>0&&
 payload.products.every(x=>x&&typeof x.sku==='string'&&typeof x.name==='string')&&
 typeof payload.updatedAt==='string'&&validMst(payload.mst);
function check(user,platform,mst){
 if(!user||!validPlatform(platform)||!validMst(mst))
  throw Error('Thiếu tài khoản, MST hoặc phần mềm nhập kho.');
}
async function loadLocal(user,platform,mst){
 check(user,platform,mst);
 const current=normMst(mst),key=cacheKey(user,platform,current);
 let raw=await globalThis.DemoSecureStorage?.getItem(key);
 if(!raw){
  // One-time compatibility: adopt the old user+platform entry only when its payload
  // explicitly identifies this same MST. Never lend an unscoped file to another MST.
  const legacy=await globalThis.DemoSecureStorage?.getItem('stock-catalog-v113:'+user+':'+platform);
  try{
   const value=legacy?JSON.parse(legacy):null;
   if(valid(value)&&normMst(value.mst)===current){
    await globalThis.DemoSecureStorage.setItem(key,JSON.stringify(value));raw=JSON.stringify(value);
   }
  }catch{}
 }
 if(!raw)return null;
 try{const value=JSON.parse(raw);return valid(value)&&normMst(value.mst)===current?value:null}catch{return null}
}
async function saveLocal(user,platform,mst,value){
 check(user,platform,mst);
 const current=normMst(mst);
 if(!valid(value)||normMst(value.mst)!==current)throw Error('Danh mục sản phẩm không đúng MST hiện tại.');
 await globalThis.DemoSecureStorage.setItem(cacheKey(user,platform,current),JSON.stringify(value));
 return value;
}
// 1.2.30.5 Candidate: DATA365 retired. Catalog and SKU stay ONLY in local
// encrypted device storage; no auth token or product data is sent to Supabase.
// Verified Tendoo product creation may append SKU to the encrypted, MST-scoped
// local catalog. A manually imported BC file remains a FULL replacement.
// Only the API-confirmed SKU set may enter this function.
const merges=new Map();
async function appendConfirmed(user,platform,mst,confirmed,{expectedRevision='',uploadId=''}={}){
 check(user,platform,mst);
 if(platform!=='tendoo')throw Error('Chỉ tự bổ sung SKU đã xác nhận từ Tendoo.');
 const scope=cacheKey(user,platform,mst);
 const last=merges.get(scope)||Promise.resolve();
 const next=last.catch(()=>{}).then(async()=>{
  if(!Array.isArray(confirmed)||!confirmed.length||confirmed.length>2000)
   throw Error('Không có danh sách sản phẩm Tendoo đã xác minh.');
  const current=await loadLocal(user,platform,mst);
  // Prevent a late API completion from overwriting an explicitly uploaded BC
  // file or another catalog revision after the product job was started.
  if(String(current?.revisionId||current?.updatedAt||'')!==String(expectedRevision||''))
   return {added:0,skipped:confirmed.length,reason:'catalog_updated_by_user'};
  const original=Array.isArray(current?.products)?current.products:[];
  const seen=new Map(original.map(p=>[p.sku.toUpperCase(),p]));
  const appended=[];let conflicts=0;
  for(const raw of confirmed){
   const sku=String(raw?.sku||'').trim().toUpperCase();
   const name=String(raw?.name||'').trim();
   const unit=String(raw?.unit||'').trim().slice(0,80);
   if(!/^SPN[0-9]{1,10}$/.test(sku)||!name||name.length>300)
    throw Error('Dữ liệu SKU tạo thành công không hợp lệ.');
   if(seen.has(sku)){
    if(String(seen.get(sku).name||'').trim()!==name)conflicts++;
    continue;
   }
   const product={sku,name,unit,type:'Sản phẩm'};
   seen.set(sku,product);appended.push(product);
  }
  if(original.length+appended.length>8000)
   return {added:0,skipped:confirmed.length,reason:'catalog_limit'};
  if(!appended.length)return {added:0,skipped:confirmed.length,conflicts};
  const payload={
   filename:current?.filename||'Danh_muc_SKU_Tendoo_AutoTax',
   products:[...original,...appended],mst:normMst(mst),
   updatedAt:new Date().toISOString(),
   revisionId:crypto.randomUUID(),
   source:'tendoo_api_confirmed',
   lastUploadId:String(uploadId||'').slice(0,80)
  };
  await saveLocal(user,platform,mst,payload);
  return {added:appended.length,skipped:confirmed.length-appended.length,
   conflicts,updatedAt:payload.updatedAt};
 });
 merges.set(scope,next);
 try{return await next}finally{if(merges.get(scope)===next)merges.delete(scope)}
}
async function entitled(){return false}
async function loadCloud(){return null}
async function saveCloud(){return false}
async function restore(user,platform,mst){
 check(user,platform,mst);
 const local=await loadLocal(user,platform,mst);
 return {catalog:local,mode:local?'local':'none'};
}
globalThis.AutoTaxStockCatalog=Object.freeze({
 loadLocal,saveLocal,appendConfirmed,loadCloud,saveCloud,restore,entitled,
 makePayload:(filename,products,mst)=>({
  filename:String(filename||'danh-muc.xlsx').slice(0,180),products,mst:normMst(mst),
  updatedAt:new Date().toISOString(),
  revisionId:crypto.randomUUID()
 })
});
})();
