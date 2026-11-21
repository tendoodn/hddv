#!/usr/bin/env node
/* Deterministic square PWA launcher images from the user's unchanged PNG.
 * Node 20+ built-ins only: zlib, fs and crypto. Supports Adam7 source PNGs. */
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inflateSync,deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const SOURCE=join(ROOT,'docs','assets','autotax-favicon-browser-dark-v13.png');
const EXPECTED=join(ROOT,'docs','assets','autotax-browser-v13.SHA256.json');
const SIGNATURE=Buffer.from([137,80,78,71,13,10,26,10]);
const table=new Uint32Array(256);
for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;table[n]=c>>>0}
function crc32(data){let c=0xffffffff;for(const n of data)c=table[(c^n)&255]^(c>>>8);return(c^0xffffffff)>>>0}
function chunk(type,data){const name=Buffer.from(type,'ascii'),len=Buffer.alloc(4),crc=Buffer.alloc(4);
 len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([name,data])));
 return Buffer.concat([len,name,data,crc])}
function parsePNG(buf){
 if(!buf.subarray(0,8).equals(SIGNATURE))throw Error('Not PNG');
 let width=0,height=0,type=0,depth=0,interlace=0;const ids=[];
 for(let p=8;p<buf.length;){
  if(p+12>buf.length)throw Error('PNG chunk truncated');
  const len=buf.readUInt32BE(p),kind=buf.toString('ascii',p+4,p+8),data=buf.subarray(p+8,p+8+len);p+=len+12;
  if(kind==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);depth=data[8];type=data[9];interlace=data[12]}
  if(kind==='IDAT')ids.push(data);
  if(kind==='IEND')break;
 }
 if(depth!==8||type!==6||![0,1].includes(interlace))throw Error('Expected 8-bit RGBA PNG');
 const raw=inflateSync(Buffer.concat(ids)),pixels=Buffer.alloc(width*height*4);let off=0;
 const paeth=(a,b,c)=>{const p=a+b-c,da=Math.abs(p-a),db=Math.abs(p-b),dc=Math.abs(p-c);return da<=db&&da<=dc?a:db<=dc?b:c};
 const passes=interlace===0?[[0,0,1,1]]:[[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]];
 for(const [x0,y0,stepX,stepY] of passes){
  const passW=Math.max(0,Math.ceil((width-x0)/stepX)),passH=Math.max(0,Math.ceil((height-y0)/stepY));
  if(!passW||!passH)continue;
  const stride=passW*4;let previous=Buffer.alloc(stride);
  for(let py=0;py<passH;py++){
   const filter=raw[off++],row=Buffer.alloc(stride);
   for(let x=0;x<stride;x++){
    const z=raw[off++],a=x>=4?row[x-4]:0,b=previous[x],c=x>=4?previous[x-4]:0;
    if(z===undefined||filter>4)throw Error('Invalid PNG scanline');
    row[x]=(z+(filter===0?0:filter===1?a:filter===2?b:filter===3?((a+b)>>1):paeth(a,b,c)))&255;
   }
   for(let px=0;px<passW;px++)row.copy(pixels,((y0+py*stepY)*width+(x0+px*stepX))*4,px*4,px*4+4);
   previous=row;
  }
 }
 if(off!==raw.length)throw Error('Unexpected PNG pass bytes');
 return {width,height,pixels};
}
function imageToPNG(src,size,fill){
 const W=size,H=size,raw=Buffer.alloc((W*4+1)*H),drawW=Math.round(size*fill),drawH=Math.round(drawW*src.height/src.width),x0=Math.floor((W-drawW)/2),y0=Math.floor((H-drawH)/2);
 const base=[35,38,43];
 function sample(x,y){const clx=Math.max(0,Math.min(src.width-1,x)),cly=Math.max(0,Math.min(src.height-1,y));const off=(cly*src.width+clx)*4;return[src.pixels[off],src.pixels[off+1],src.pixels[off+2],src.pixels[off+3]]}
 for(let y=0;y<H;y++){
  const row=y*(W*4+1);raw[row]=0;
  for(let x=0;x<W;x++){
   const ptr=row+1+x*4;let rgb=base;
   if(x>=x0&&x<x0+drawW&&y>=y0&&y<y0+drawH){
    const fx=(x-x0+.5)*src.width/drawW-.5,fy=(y-y0+.5)*src.height/drawH-.5,ix=Math.floor(fx),iy=Math.floor(fy),dx=fx-ix,dy=fy-iy;
    const taps=[[ix,iy,(1-dx)*(1-dy)],[ix+1,iy,dx*(1-dy)],[ix,iy+1,(1-dx)*dy],[ix+1,iy+1,dx*dy]];
    const mix=[0,0,0];let alpha=0;
    for(const [xx,yy,a] of taps){const v=sample(xx,yy),aa=v[3]/255*a;alpha+=aa;for(let k=0;k<3;k++)mix[k]+=v[k]*aa}
    rgb=base.map((v,k)=>Math.round(mix[k]+v*(1-alpha)));
   }
   raw[ptr]=rgb[0];raw[ptr+1]=rgb[1];raw[ptr+2]=rgb[2];raw[ptr+3]=255;
  }
 }
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(W,0);hdr.writeUInt32BE(H,4);hdr[8]=8;hdr[9]=6;
 return Buffer.concat([SIGNATURE,chunk('IHDR',hdr),chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
export function generateAutoTaxIcons({outputDir,sourceFile=SOURCE,hashFile=EXPECTED}){
 const input=readFileSync(sourceFile),sha=createHash('sha256').update(input).digest('hex');
 if(hashFile){const expected=JSON.parse(readFileSync(hashFile,'utf8'))['autotax-favicon-browser-dark-v13.png'];
  if(!expected||expected.sha256!==sha||expected.bytes!==input.length)throw Error('Original favicon hash mismatch')}
 const src=parsePNG(input),files=[['pwa-icon-192-v17.png',192,.80],['pwa-icon-512-v17.png',512,.82],['pwa-maskable-512-v17.png',512,.64]],results=[];
 for(const [name,size,fill] of files){const out=join(outputDir,'icons',name);mkdirSync(dirname(out),{recursive:true});const bytes=imageToPNG(src,size,fill);writeFileSync(out,bytes);
  results.push({file:'icons/'+name,size,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')})}
 return results;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const arg=process.argv.find(x=>x.startsWith('--output='));
 console.log(JSON.stringify(generateAutoTaxIcons({outputDir:resolve(arg?.slice(9)||join(ROOT,'.cloudflare-pages-dist'))}),null,2));
}
