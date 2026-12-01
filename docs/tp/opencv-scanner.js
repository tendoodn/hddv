// Page-side client for /tp/scan-worker.js (OpenCV.js 4.12.0, self-hosted).
// Pixels go only to a same-origin worker; nothing is sent to a network service.
// close() terminates the worker, which frees every OpenCV Mat and the WASM heap.
const WORKER_URL='/tp/scan-worker.js?v=cccd-side1';

export function createScanner({initTimeout=90000,opTimeout=45000}={}){
 let worker=null,seq=0,info=null;
 const pending=new Map();
 const failAll=err=>{for(const [id,p] of pending){clearTimeout(p.timer);p.reject(err)}pending.clear()};
 function start(){
  worker=new Worker(WORKER_URL);
  worker.onmessage=e=>{
   const {id,ok,result,error}=e.data||{},p=pending.get(id);
   if(!p)return;
   pending.delete(id);clearTimeout(p.timer);
   ok?p.resolve(result):p.reject(new Error(error||'Lỗi xử lý ảnh.'));
  };
  worker.onerror=e=>{e.preventDefault?.();const w=worker;worker=null;w?.terminate();failAll(new Error('Không chạy được OpenCV.js trên trình duyệt này.'))};
 }
 function call(op,payload={},transfer=[],timeout=opTimeout){
  if(!worker)start();
  const id=++seq;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{if(pending.delete(id)){reject(new Error('Xử lý ảnh quá thời gian.'));close()}},timeout);
   pending.set(id,{resolve,reject,timer});
   worker.postMessage({id,op,...payload},transfer);
  });
 }
 // The caller's ImageData is transferred (detached) for zero-copy; pass a fresh copy.
 const own=image=>[image.data.buffer];
 function close(){if(worker){worker.terminate();worker=null}info=null;failAll(new Error('Đã đóng bộ xử lý ảnh.'))}
 return {
  async init(){if(!info)info=await call('init',{},[],initTimeout);return info},
  detect:(image,kind='card')=>call('detect',{image,kind},own(image)),
  detectCards:image=>call('detectCards',{image},own(image)),
  scan:(image,corners,{kind='card',maxWidth=1200,rotate}={})=>call('scan',{image,corners,kind,maxWidth,rotate},own(image)),
  rotate:image=>call('rotate',{image},own(image)),
  enhance:(image,boxes,qrBox,qrHash)=>call('enhance',{image,boxes,qrBox,qrHash},own(image)),
  qr:image=>call('qr',{image},own(image)),
  qrName:image=>call('qrName',{image},own(image)),
  stats:()=>call('stats'),
  close,
  get running(){return !!worker}
 };
}
