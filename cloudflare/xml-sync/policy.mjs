// Isolated reference policy; not a deployed Worker and not an authorization provider.
export const LIMIT_BYTES=1_000_000_000;
export const MAX_XML_BYTES=5*1024*1024;
const mstPattern=/^(?:[0-9]{10}|[0-9]{12}|[0-9]{13})$/;
const hashPattern=/^[a-f0-9]{64}$/;
const identityFields=['kind','form','khmshdon','khhdon','shdon','nbmst','nmmst'];
export function invoiceIdentity(row){
 const parts=identityFields.map(k=>String(row?.[k]??'').trim());
 if(!['purchase','sold'].includes(parts[0])||parts.slice(1,6).some(x=>!x||x.length>128)||parts[6].length>128||!mstPattern.test(parts[5]))throw Error('invalid_invoice_identity');
 return JSON.stringify(parts);
}
export function invoiceLookupRanges(identity,mst){
 if(typeof identity!=='string'||identity.length>2048)throw Error('invalid_invoice_identity');
 const parts=JSON.parse(identity);
 if(!Array.isArray(parts)||parts.length!==identityFields.length||parts.some(part=>typeof part!=='string'))throw Error('invalid_invoice_identity');
 const row=Object.fromEntries(identityFields.map((key,index)=>[key,parts[index]]));
 if(invoiceIdentity(row)!==identity||(row.kind==='purchase'?row.nmmst:row.nbmst)!==mst||
  !/^[0-9]{1,8}$/.test(row.shdon))throw Error('invalid_invoice_identity');
 const number=row.shdon.replace(/^0+(?=\d)/,'');
 // The Tax list can return a number without the zero padding present in the original XML.
 return Array.from({length:9-number.length},(_,offset)=>{
  parts[4]=number.padStart(number.length+offset,'0');
  if(row.kind==='sold'&&!row.nmmst){
   const prefix=JSON.stringify(parts.slice(0,-1)).slice(0,-1)+',"';
   return [prefix,prefix+'\uffff'];
  }
  const exact=JSON.stringify(parts);
  return [exact,exact];
 });
}
export function assertGrant(grant,{subject,mst,operation,now=Date.now()}){
 if(!grant||!subject||grant.subject!==subject||grant.mst!==mst||!mstPattern.test(mst)||!grant.vaultId||grant.active!==true||!Number.isFinite(grant.expiresAt)||grant.expiresAt<=now||!Array.isArray(grant.operations)||!grant.operations.includes(operation))throw Error('cloud_access_denied');
 return grant.vaultId;
}
// All parameters come from authenticated server-side state, NOT request-supplied quotas or hashes.
export function planUpload({grant,subject,mst,now,identity,sha256,compressedBytes,rawBytes,usedBytes,reservedBytes,currentRevision,currentHash,expectedRevision,existingObject=false,globalUsedBytes,globalReservedBytes,globalLimitBytes}){
 const vaultId=assertGrant(grant,{subject,mst,operation:'write',now});
 if(typeof identity!=='string'||!identity||!hashPattern.test(sha256)||!Number.isSafeInteger(rawBytes)||rawBytes<1||rawBytes>MAX_XML_BYTES||!Number.isSafeInteger(compressedBytes)||compressedBytes<1||compressedBytes>MAX_XML_BYTES+65536)throw Error('invalid_xml');
 const nums=[usedBytes,reservedBytes,currentRevision,expectedRevision,globalUsedBytes,globalReservedBytes,globalLimitBytes];
 if(nums.some(x=>!Number.isSafeInteger(x)||x<0))throw Error('invalid_server_state');
 if(currentRevision>0&&currentHash===sha256)return {action:'unchanged',revision:currentRevision,reserve:0};
 if(expectedRevision!==currentRevision)return {action:'conflict',revision:currentRevision,reserve:0};
 const reserve=existingObject?0:compressedBytes;
 if(usedBytes+reservedBytes+reserve>LIMIT_BYTES||globalUsedBytes+globalReservedBytes+reserve>globalLimitBytes)return {action:'quota',reserve:0};
 return {action:'reserve',vaultId,mst,identity,sha256,reserve,revision:currentRevision+1,warning:usedBytes+reservedBytes+reserve>=LIMIT_BYTES*0.9};
}
