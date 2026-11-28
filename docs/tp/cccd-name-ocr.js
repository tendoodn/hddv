// Local-only CCCD name OCR. Never log, transmit or persist recognized document contents.
const ROOT='/tp/vendor/cccd-ocr-v5/';
let library;
function loadLibrary(){
 if(!library)library=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src=ROOT+'tesseract.min.js';
  script.onload=()=>globalThis.Tesseract?.createWorker?resolve(globalThis.Tesseract):reject(Error('OCR chưa khởi tạo'));
  script.onerror=()=>{script.remove();reject(Error('Không tải được OCR cục bộ'))};document.head.append(script);
 }).catch(e=>{library=null;throw e});
 return library;
}
export const foldName=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'D').toUpperCase().replace(/[^A-Z]/g,'');
function validName(s){
 s=String(s||'').normalize('NFC').replace(/\s+/g,' ').trim();
 if(!/^[\p{L}\p{M}' -]{5,80}$/u.test(s)||s.split(' ').length<2||s.split(' ').length>7)return '';
 const fold=foldName(s);
 if(/^(HOTEN|HOVATEN|FULLNAME|NGAYSINH|DATEOFBIRTH|QUOCTICH|NATIONALITY|GIOITINH|SEX|CONGHOA|CANCUOC|VIETNAM|QUEQUAN|NOITHUONGTRU)/.test(fold))return '';
 return s;
}
export function parseFrontName(raw){
 const lines=String(raw||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 for(let i=0;i<lines.length;i++){
  const label=lines[i];
  if(!/HOVATEN|HOCHUDEMVATEN|HOCHUDEMVATEN|FULLNAME/.test(foldName(label)))continue;
  const inline=label.replace(/^.*?(?:full\s*name|họ\s*(?:và|,?\s*chữ\s*đệm\s*và)\s*tên)\s*[:：.-]?\s*/iu,'');
  if(inline!==label){const n=validName(inline);if(n)return n}
  const n=validName(lines[i+1]);if(n)return n;
 }
 return '';
}
export function parseMrzName(raw){
 for(const l of String(raw||'').toUpperCase().split(/\r?\n/)){
  const line=l.replace(/[«‹]/g,'<').replace(/\s/g,'');
  // A TD1 name line is surname<<given<names followed by fillers.
  const m=line.match(/^([A-Z]+(?:<[A-Z]+)*)<<([A-Z]+(?:<[A-Z]+)*)(?:<){2,}$/);
  if(!m)continue;
  const name=validName((m[1]+' '+m[2]).replace(/</g,' '));
  if(name)return name;
 }
 return '';
}
export function parseFrontNumber(raw){
 const lines=String(raw||'').split(/\r?\n/);
 const candidates=lines.map(l=>l.trim().replace(/\s/g,'')).filter(l=>/^\d{12}$/.test(l));
 return new Set(candidates).size===1?candidates[0]||'':'';
}
export function chooseOcrName(front,back){
 if(front&&back&&foldName(front)!==foldName(back))return {name:'',conflict:true};
 return front?{name:front,source:'dòng Họ và tên mặt trước'}:back?{name:back,source:'dòng MRZ mặt sau'}:{name:''};
}
async function crop(src,box){
 const im=new Image();im.src=src;await im.decode();
 const [x,y,w,h]=box,sw=Math.max(1,Math.round(im.naturalWidth*w)),sh=Math.max(1,Math.round(im.naturalHeight*h));
 const scale=Math.min(3,2000/sw),c=document.createElement('canvas');
 c.width=Math.max(1,Math.round(sw*scale));c.height=Math.max(1,Math.round(sh*scale));
 const ctx=c.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
 ctx.filter='grayscale(1) contrast(1.25)';ctx.drawImage(im,im.naturalWidth*x,im.naturalHeight*y,sw,sh,0,0,c.width,c.height);
 return c;
}
export async function recognizeCccdName(faces,valid,signal,{readNumber=false}={}){
 let worker=null,closed=false,timer=null;
 const stop=()=>{closed=true;clearTimeout(timer);if(worker)void worker.terminate().catch(()=>{})};
 signal?.addEventListener('abort',stop,{once:true});
 const ensure=()=>{if(closed||signal?.aborted||!valid())throw Error('OCR đã hủy')};
 const bounded=promise=>new Promise((resolve,reject)=>{
  timer=setTimeout(()=>{stop();reject(Error('OCR quá thời gian'))},60000);
  promise.then(v=>{clearTimeout(timer);resolve(v)},e=>{clearTimeout(timer);reject(e)});
 });
 try{
  ensure();const lib=await bounded(loadLibrary());ensure();
  worker=await bounded(lib.createWorker('vie+eng',1,{workerPath:ROOT+'worker.min.js',corePath:ROOT+'core',langPath:ROOT+'lang',workerBlobURL:false,logger:()=>{},errorHandler:()=>{}}).then(w=>{if(closed){void w.terminate();throw Error('OCR đã hủy')}return w}));
  const read=async(sources,side)=>{
   const boxes=side==='back'?[[.025,.80,.95,.13],[0,.56,1,.44],[0,0,1,1]]:[[.27,.48,.69,.23],[.27,.54,.69,.18],[.20,.29,.79,.53],[0,0,1,1]];
   await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:side==='back'?'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789< ':''});
   for(const src of sources)for(const box of boxes){
    ensure();const c=await crop(src,box);
    try{
     const {data}=await bounded(worker.recognize(c));ensure();
     const name=side==='back'?parseMrzName(data.text):parseFrontName(data.text);
     if(name&&Number(data.confidence)>=45)return name;
    }finally{c.width=c.height=0}
   }
   return '';
  };
  async function readFrontNumber(sources){
   await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789 '});
   const found=new Set();
   for(const src of sources){for(const box of [[.36,.38,.42,.12],[.28,.445,.45,.105]]){
    ensure();const c=await crop(src,box);
    try{const {data}=await bounded(worker.recognize(c));ensure();const n=parseFrontNumber(data.text);if(n&&Number(data.confidence)>=65)found.add(n)}finally{c.width=c.height=0}
   }if(found.size)break}
   return {cccd:found.size===1?[...found][0]:'',numberConflict:found.size>1};
  }
  // MRZ uses a constrained alphabet; also read the printed Vietnamese name and compare.
  const back=await read(faces[1]||[],'back');
  const front=await read(faces[0]||[],'front');
  const result=chooseOcrName(front,back);
  if(readNumber&&!result.conflict)Object.assign(result,await readFrontNumber(faces[0]||[]));
  return result;
 }finally{signal?.removeEventListener('abort',stop);stop()}
}
