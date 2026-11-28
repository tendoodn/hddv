// Build-time only: unpack exact npm release assets. No dependency lifecycle scripts.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
export function bundleCccdOcr(dest){
 const tmp=mkdtempSync(join(tmpdir(),'tp-ocr-')),files=[];
 const pack=(name,entries)=>{
  const output=execFileSync('npm',['pack',name,'--ignore-scripts','--json','--pack-destination',tmp],{encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024});
  const archive=join(tmp,JSON.parse(output)[0].filename);
  for(const [member,target] of entries){
   const bytes=execFileSync('tar',['-xOf',archive,'package/'+member],{maxBuffer:32*1024*1024,timeout:30000});
   if(!bytes.length||bytes.length>=25*1024*1024)throw Error('Invalid OCR asset '+target);
   const path=join(dest,target);mkdirSync(join(path,'..'),{recursive:true});writeFileSync(path,bytes);files.push({path,bytes:bytes.length});
  }
 };
 try{
  pack('tesseract.js@5.1.1',[['dist/tesseract.min.js','tesseract.min.js'],['dist/worker.min.js','worker.min.js'],['LICENSE.md','LICENSE-tesseract.txt']]);
  pack('tesseract.js-core@5.1.1',['tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js'].map(name=>[name,'core/'+name]));
  pack('@tesseract.js-data/vie@1.0.0',[['4.0.0_best_int/vie.traineddata.gz','lang/vie.traineddata.gz']]);
  pack('@tesseract.js-data/eng@1.0.0',[['4.0.0_best_int/eng.traineddata.gz','lang/eng.traineddata.gz']]);
  return files;
 }finally{rmSync(tmp,{recursive:true,force:true})}
}
