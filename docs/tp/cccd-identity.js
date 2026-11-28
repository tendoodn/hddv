// Shared local QR / OCR identity reader for TP customer and teacher forms.
import {recognizeCccdName,foldName} from '/tp/cccd-name-ocr.js?v=ocr31';
import {createScanner} from '/tp/opencv-scanner.js?v=record29';
export {foldName};
export async function readCccdIdentity(sources,valid,signal,{onProgress}={}){
 let scanner=null,result={};
 const stop=()=>scanner?.close();
 signal?.addEventListener('abort',stop,{once:true});
 try{
  if(!valid())return {};
  onProgress?.('Đang đọc QR CCCD…');
  try{
   scanner=createScanner({opTimeout:12000,initTimeout:30000});
   for(const src of sources.flat()){
    if(!valid())return {};
    const img=new Image();img.src=src;await img.decode();if(!valid())return {};
    const c=document.createElement('canvas'),scale=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight));
    c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
    try{
     const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0,c.width,c.height);
     const q=await scanner.qrName(ctx.getImageData(0,0,c.width,c.height));
     if(q.name&&/^\d{12}$/.test(q.cccd||'')){
      if(result.name&&(foldName(result.name)!==foldName(q.name)||result.cccd!==q.cccd))return {conflict:true};
      result={name:q.name,cccd:q.cccd,source:'mã QR'};
     }
    }finally{c.width=c.height=0}
   }
  }catch{}finally{scanner?.close();scanner=null}
  if(!valid())return {};
  if(result.name&&result.cccd)return result;
  onProgress?.('QR chưa đủ thông tin · chuyển sang OCR…');
  const scanned=await recognizeCccdName(sources,valid,signal,{readNumber:true,onProgress:s=>{if(valid())onProgress?.(s)}});
  return {...scanned,name:result.name||scanned.name,cccd:result.cccd||scanned.cccd};
 }finally{scanner?.close();signal?.removeEventListener('abort',stop)}
}
