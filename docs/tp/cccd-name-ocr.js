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
  if(!/HOVATEN|HOCHUDEMVATEN|HOCHUDEMVATENKHAISINH|FULLNAME/.test(foldName(label)))continue;
  const inline=label.replace(/^.*?(?:full\s*name|họ\s*(?:và|,?\s*chữ\s*đệm\s*và)\s*tên)\s*[:：.-]?\s*/iu,'');
  if(inline!==label){const n=validName(inline);if(n)return n}
  const n=validName(lines[i+1]);if(n&&n===n.toLocaleUpperCase('vi-VN'))return n;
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
// Strict name-only region: no labels, dates, ID digits or address lines.
export function parseNameLine(raw){
 const lines=String(raw||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
 if(lines.length!==1)return '';
 const s=lines[0];
 if(s!==s.toLocaleUpperCase('vi-VN'))return '';
 return validName(s);
}
// VN TD1: IDVNM + 9-digit document number + its check digit + full 12-digit ID.
export function parseMrzNumber(raw){
 const weight=[7,3,1];
 for(const l of String(raw||'').toUpperCase().split(/\r?\n/)){
  const m=l.replace(/\s/g,'').match(/^IDVNM(\d{9})(\d)(\d{12})[<«‹]{2}[\d<]$/);
  if(!m||m[3].slice(-9)!==m[1])continue;
  if([...m[1]].reduce((n,c,i)=>n+Number(c)*weight[i%3],0)%10===Number(m[2]))return m[3];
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
export async function recognizeCccdName(faces,valid,signal,{readNumber=false,onProgress=()=>{}}={}){
 let worker=null,closed=false,timer=null,rejectPending=null;
 const stop=()=>{closed=true;clearTimeout(timer);const reject=rejectPending;rejectPending=null;reject?.(Error('OCR đã hủy'));if(worker)void worker.terminate().catch(()=>{})};
 signal?.addEventListener('abort',stop,{once:true});
 const ensure=()=>{if(closed||signal?.aborted||!valid())throw Error('OCR đã hủy')};
 const bounded=promise=>new Promise((resolve,reject)=>{
  if(closed){reject(Error('OCR đã hủy'));return}
  rejectPending=reject;const done=()=>{clearTimeout(timer);if(rejectPending===reject)rejectPending=null};
  timer=setTimeout(()=>{done();reject(Error('OCR quá thời gian'));stop()},45000);
  promise.then(v=>{done();resolve(v)},e=>{done();reject(e)});
 });
 try{
  ensure();onProgress('Đang tải bộ OCR tiếng Việt…');const lib=await bounded(loadLibrary());ensure();
  worker=await bounded(lib.createWorker('vie+eng',1,{workerPath:ROOT+'worker.min.js',corePath:ROOT+'core',langPath:ROOT+'lang',workerBlobURL:false,logger:()=>{},errorHandler:()=>{}}).then(w=>{if(closed){void w.terminate();throw Error('OCR đã hủy')}return w}));
  const recognize=async(src,box,psm,whitelist='')=>{
   ensure();
   await bounded(worker.setParameters({tessedit_pageseg_mode:String(psm),tessedit_char_whitelist:whitelist}));
   const c=await crop(src,box);
   try{const {data}=await bounded(worker.recognize(c));ensure();return {text:data.text||'',confidence:Number(data.confidence)||0}}
   finally{c.width=c.height=0}
  };
  const backSources=faces[1]||[],frontSources=faces[0]||[];
  let back='',backNumber='',front='',frontNumber='',numberConflict=false;
  const backAlphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789< ';
  if(backSources.length)onProgress('OCR: đang đọc dòng MRZ mặt sau…');
  for(const src of backSources){
   const full=await recognize(src,[.025,.64,.95,.31],6,backAlphabet);
   if(full.confidence>=40){back=parseMrzName(full.text)||back;backNumber=parseMrzNumber(full.text)||backNumber}
   if(!back){const line=await recognize(src,[.025,.81,.95,.12],7,backAlphabet);if(line.confidence>=40)back=parseMrzName(line.text)}
   if(back&&(!readNumber||backNumber))break;
  }
  if(frontSources.length)onProgress('OCR: đang đọc Họ và tên mặt trước…');
  for(const src of frontSources){
   // Read the label and printed name together for both card generations.
   for(const box of [[.27,.475,.70,.16],[.27,.545,.70,.17],[.22,.30,.77,.48]]){
    const v=await recognize(src,box,6);
    if(v.confidence>=48&&(front=parseFrontName(v.text)))break;
   }
   // Label missed? Read the highlighted name line directly. Accept only strong OCR
   // with agreement against MRZ or a second targeted read.
   if(!front){
    const candidates=[];
    for(const box of [[.28,.535,.68,.09],[.28,.60,.69,.10],[.28,.525,.68,.105],[.28,.595,.69,.115]]){
     const v=await recognize(src,box,7),n=v.confidence>=70?parseNameLine(v.text):'';
     if(n&&(back&&foldName(n)===foldName(back)||candidates.some(x=>foldName(x)===foldName(n)))){front=n;break}
     if(n)candidates.push(n);
    }
   }
   if(front)break;
  }
  if(readNumber&&frontSources.length){
   onProgress('OCR: đang đọc 12 chữ số định danh…');
   for(const src of frontSources){
    const found=new Set();
    for(const box of [[.36,.39,.43,.105],[.28,.445,.45,.105],[.34,.39,.46,.105],[.28,.445,.49,.105]]){
     const v=await recognize(src,box,7,'0123456789 '),n=v.confidence>=65?parseFrontNumber(v.text):'';
     if(n)found.add(n);
     if(n&&backNumber&&n===backNumber)break;
    }
    if(found.size>1){numberConflict=true;break}
    if(found.size===1){frontNumber=[...found][0];break}
   }
  }
  const result=chooseOcrName(front,back);
  if(readNumber)Object.assign(result,{cccd:frontNumber||backNumber,numberConflict:numberConflict||Boolean(frontNumber&&backNumber&&frontNumber!==backNumber)});
  return result;
 }finally{signal?.removeEventListener('abort',stop);stop()}
}

// Explicit side evidence. QR alone is NOT a side marker (different card generations).
export function cccdSideFromText(raw){
 const t=String(raw||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'D').toUpperCase();
 const words=t.replace(/[^A-Z0-9]+/g,' ').trim();
 const front=/\b(?:CAN CUOC CONG DAN|THE CAN CUOC|CITIZEN IDENTITY CARD|IDENTITY CARD)\b/.test(words)
   ||(/\b(?:HO VA TEN|HO CHU DEM VA TEN|FULL NAME)\b/.test(words)&&/\b(?:NGAY SINH|DATE OF BIRTH|QUOC TICH|NATIONALITY)\b/.test(words));
 const back=/\b(?:DAC DIEM NHAN DANG|PERSONAL IDENTIFICATION|DATE OF ISSUE|NGAY CAP|NGAY THANG NAM CAP)\b/.test(words)
   ||t.split(/\r?\n/).some(l=>/^I[D<]VNM[0-9A-Z<]{12,}/.test(l.replace(/\s/g,'')))
   ||Boolean(parseMrzName(t));
 return front===back?'unknown':front?'front':'back';
}
// One local OCR worker per import, reused for every cropped candidate. Never transmit images.
export async function classifyCccdImages(sources,valid,signal){
 let worker,stopped=false,timer,rejectWait;
 const stop=()=>{stopped=true;clearTimeout(timer);rejectWait?.(Error('Đã hủy nhận diện mặt CCCD'));rejectWait=null;if(worker)void worker.terminate().catch(()=>{})};
 const check=()=>{if(stopped||signal?.aborted||!valid())throw Error('Đã hủy nhận diện mặt CCCD')};
 const bounded=p=>new Promise((resolve,reject)=>{
  if(stopped)return reject(Error('Đã hủy nhận diện mặt CCCD'));
  rejectWait=reject;const done=()=>{clearTimeout(timer);rejectWait=null};
  timer=setTimeout(()=>{done();reject(Error('Nhận diện mặt CCCD quá thời gian'));stop()},45000);
  p.then(v=>{done();resolve(v)},e=>{done();reject(e)});
 });
 signal?.addEventListener('abort',stop,{once:true});
 try{
  check();const lib=await bounded(loadLibrary());check();
  worker=await bounded(lib.createWorker('vie+eng',1,{workerPath:ROOT+'worker.min.js',corePath:ROOT+'core',langPath:ROOT+'lang',workerBlobURL:false,logger:()=>{},errorHandler:()=>{}}).then(w=>{if(stopped){void w.terminate();throw Error('Đã hủy')}return w}));
  await bounded(worker.setParameters({tessedit_pageseg_mode:'11'}));
  const results=[];
  for(const src of sources){
   check();const c=await crop(src,[0,0,1,1]);
   try{
    const read=async canvas=>{const {data}=await bounded(worker.recognize(canvas));check();return Number(data.confidence)>=35?cccdSideFromText(data.text):'unknown'};
    let side=await read(c),rotate=0;
    if(side==='unknown'){
     const flip=document.createElement('canvas');flip.width=c.width;flip.height=c.height;
     const ctx=flip.getContext('2d');ctx.translate(flip.width,flip.height);ctx.rotate(Math.PI);ctx.drawImage(c,0,0);
     try{side=await read(flip);if(side!=='unknown')rotate=180}finally{flip.width=flip.height=0}
    }
    results.push({side,rotate});
   }finally{c.width=c.height=0}
  }
  return results;
 }finally{signal?.removeEventListener('abort',stop);stop()}
}

// Only one proven face may be committed; never pick a candidate by page order.
export function selectCccdCandidate(candidates,slot){
 if(slot!==0&&slot!==1)return null;
 const wanted=slot===0?'front':'back';
 const matches=candidates.filter(c=>!c.manual&&!c.qrUnsafe&&c.side===wanted);
 return matches.length===1?matches[0]:null;
}
