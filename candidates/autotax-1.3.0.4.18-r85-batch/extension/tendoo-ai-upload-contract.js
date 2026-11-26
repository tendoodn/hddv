/* TEST26: source-backed Tendoo PNG upload acknowledgement.
 * First-party recordings 2026-11-20 show validate-files (optional),
 * POST ai-extractions/upload -> uploadedImages[].s3Url,
 * POST ai-vouchers using imageUrls. No network requests in this module.
 */
(function(root){'use strict';
 function checkedUrl(raw){
  if(typeof raw!=='string'||!raw||raw.length>4096)return '';
  try{
   const u=new URL(raw);
   // The URL comes ONLY from the authenticated Tendoo upload response;
   // we do not fetch this URL or accept a caller/user-supplied URL.
   if(u.protocol!=='https:'||!u.hostname||u.username||u.password||
     (u.port&&u.port!=='443')||u.hash)return '';
   return u.href;
  }catch{return ''}
 }
 function interpret(payload){
  const data=payload?.data;
  if(!data||typeof data!=='object')return {state:'unknown',reason:'Thiếu phản hồi upload có cấu trúc từ Tendoo.'};
  const uploaded=Number(data.totalUploaded),failed=Number(data.totalFailed);
  const images=Array.isArray(data.uploadedImages)?data.uploadedImages:[];
  if(uploaded===0&&failed>0&&images.length===0)
   return {state:'rejected',reason:'Tendoo báo không upload được ảnh; '+failed+' tệp lỗi.'};
  if(uploaded!==1||failed!==0||images.length!==1)
   return {state:'unknown',reason:'Tendoo chưa xác nhận duy nhất một PNG đã upload.'};
  const url=checkedUrl(images[0]?.s3Url);
  if(!url)return {state:'unknown',reason:'URL ảnh Tendoo trả về không hợp lệ hoặc không phải HTTPS.'};
  return {state:'accepted',url};
 }
 function makeTicketBody(accepted){
  if(!accepted||accepted.state!=='accepted'||checkedUrl(accepted.url)!==accepted.url)
   throw Error('Chưa có URL ảnh upload được Tendoo xác nhận.');
  // Later observed first-party create-voucher request uses imageUrls.
  return {imageUrls:[accepted.url]};
 }
 root.AutoTaxTendooAiUploadContract=Object.freeze({interpret,makeTicketBody});
})(globalThis);
