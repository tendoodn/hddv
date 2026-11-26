/* Observe only Tendoo's own import result, never infer upload type or capture credentials. */
(()=>{'use strict';
 if(window.__autotaxProductImportMonitor)return;
 window.__autotaxProductImportMonitor=true;
 const SOURCE='autotax-tendoo-products-native-v1';
 const MATCH=/^https:\/\/apiv3\.tendoo\.vn\/upload\/api\/v1\/mass-upload\/(?:import|get-detail-upload)(?:\?|$)/;
 function report(url,body){
  if(!MATCH.test(String(url||'')))return;
  try{
   const parsed=typeof body==='string'?JSON.parse(body):body;
   const data=parsed?.data||{};
   const path=new URL(url).pathname;
   // Do not associate another simultaneous Tendoo import with this product file.
   // An unlabelled import cannot be attributed to this AutoTax task. Fail closed
   // rather than accepting a simultaneous warehouse/other-product upload.
   if(path.endsWith('/import')&&
      String(data.file_name_origin||'')!=='Tao_Them_SP_Tendoo.xlsx')return;
   const id=String(data.id||new URL(url).searchParams.get('upload_id')||'');
   if(!/^[0-9a-f-]{36}$/i.test(id))return;
   window.postMessage({source:SOURCE,kind:path.endsWith('/import')?'accepted':'detail',
    uploadId:id,status:String(data.status||'').slice(0,24),
    total:Number(data.total_rows)||0,success:Number(data.success_rows)||0,
    failed:Number(data.fail_rows)||0},location.origin);
  }catch{}
 }
 const fetchOriginal=window.fetch;
 window.fetch=function(...args){
  const url=typeof args[0]==='string'?args[0]:args[0]?.url;
  return fetchOriginal.apply(this,args).then(response=>{
   if(MATCH.test(String(url||'')))void response.clone().text().then(body=>report(url,body)).catch(()=>{});
   return response;
  });
 };
 const openOriginal=XMLHttpRequest.prototype.open;
 XMLHttpRequest.prototype.open=function(method,url,...args){
  this.__autotaxImportUrl=String(url||'');
  return openOriginal.call(this,method,url,...args);
 };
 const sendOriginal=XMLHttpRequest.prototype.send;
 XMLHttpRequest.prototype.send=function(...args){
  if(MATCH.test(this.__autotaxImportUrl||'')){
   this.addEventListener('load',function(){
    if(this.status>=200&&this.status<300){try{report(this.__autotaxImportUrl,this.responseType==='json'?this.response:this.responseText)}catch{}}
   },{once:true});
  }
  return sendOriginal.apply(this,args);
 };
})();