// Each member's comparison signature ("Cài đặt hồ sơ"). Stored privately in R2 at
// profile/<user id>/signature; the TP API lets only its owner read, replace or delete it.
// The image is cleaned on this device first: margins trimmed, paper made transparent.
const MAX_INPUT=10*1024*1024;

async function sniff(file){
 const b=new Uint8Array(await file.slice(0,12).arrayBuffer());
 if(b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return 'image/jpeg';
 if(b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47)return 'image/png';
 if(String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP')return 'image/webp';
 return '';
}
// Trim to the ink, scale to at most 1000 × 600 px and turn the paper transparent.
export async function cleanSignature(file){
 if(!file||file.size>MAX_INPUT)throw Error('Ảnh chữ ký tối đa 10 MB.');
 if(!await sniff(file))throw Error('Chỉ nhận ảnh PNG, JPG hoặc WEBP.');
 const bmp=await createImageBitmap(file);
 const k=Math.min(1,1600/Math.max(bmp.width,bmp.height));
 const c=document.createElement('canvas');c.width=Math.max(1,Math.round(bmp.width*k));c.height=Math.max(1,Math.round(bmp.height*k));
 const x=c.getContext('2d',{willReadFrequently:true});x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0,c.width,c.height);bmp.close?.();
 const {width:w,height:h}=c,im=x.getImageData(0,0,w,h),d=im.data,n=w*h,luma=new Uint8Array(n),chroma=new Uint8Array(n);
 for(let i=0,j=0;i<n;i++,j+=4){luma[i]=Math.round(.299*d[j]+.587*d[j+1]+.114*d[j+2]);chroma[i]=Math.max(d[j],d[j+1],d[j+2])-Math.min(d[j],d[j+1],d[j+2])}
 // Paper brightness = 90th percentile, so a grey photo of paper also becomes transparent.
 const hist=new Uint32Array(256);for(const v of luma)hist[v]++;
 let acc=0,paper=255;for(let v=255;v>=0;v--){acc+=hist[v];if(acc>=n*.1){paper=v;break}}
 const ink=i=>chroma[i]>60||luma[i]<paper-45;
 let x0=w,y0=h,x1=-1,y1=-1,count=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(ink(y*w+x)){count++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
 if(count<w*h*.0005||x1<0)throw Error('Ảnh không có nét chữ ký rõ ràng.');
 const pad=Math.round(Math.max(x1-x0,y1-y0)*.04);
 x0=Math.max(0,x0-pad);y0=Math.max(0,y0-pad);x1=Math.min(w-1,x1+pad);y1=Math.min(h-1,y1+pad);
 for(let i=0,j=0;i<n;i++,j+=4){
  const a=chroma[i]>60?1:Math.max(0,Math.min(1,(paper-12-luma[i])/50));
  d[j+3]=Math.round(a*255);
 }
 x.putImageData(im,0,0);
 const cw=x1-x0+1,ch=y1-y0+1,s=Math.min(1,1000/cw,600/ch);
 const out=document.createElement('canvas');out.width=Math.max(1,Math.round(cw*s));out.height=Math.max(1,Math.round(ch*s));
 const o=out.getContext('2d');o.imageSmoothingQuality='high';o.drawImage(c,x0,y0,cw,ch,0,0,out.width,out.height);
 c.width=c.height=0;
 const blob=await new Promise((ok,no)=>out.toBlob(b=>b?ok(b):no(Error('Không tạo được ảnh chữ ký.')),'image/png'));
 out.width=out.height=0;
 if(blob.size>2*1024*1024)throw Error('Ảnh chữ ký sau khi xử lý vẫn quá lớn.');
 return blob;
}

export function createSignatureStore({getDb}){
 let owner=null,cache,loading=null;
 const enabled=()=>window.TP_CONFIG?.r2Enabled===true;
 async function session(){
  const {data,error}=await getDb().auth.getSession();
  if(error||!data?.session)throw Error('Vui lòng đăng nhập lại.');
  if(owner!==data.session.user.id){owner=data.session.user.id;cache=undefined}
  return data.session;
 }
 async function call(method,body){
  const s=await session();
  return fetch('/tp/_files/profile/'+s.user.id+'/signature',{method,headers:{Authorization:'Bearer '+s.access_token},body});
 }
 async function failed(response,what){
  const detail=await response.json().catch(()=>null);
  if(detail?.code==='storage_busy')return Error('Đang có thao tác với giấy tờ. Vui lòng thử lại sau vài giây.');
  if(detail?.code==='storage_quota_exceeded')return Error('Kho giấy tờ đã đầy 9,5 GB.');
  return Error('Không '+what+' chữ ký (HTTP '+response.status+').');
 }
 // Blob of the signature, or null when the member has none yet.
 async function get({fresh=false}={}){
  if(!enabled())return null;
  const s=await session();
  if(fresh){
   const response=await fetch('/tp/_files/profile/'+s.user.id+'/signature',{method:'GET',headers:{Authorization:'Bearer '+s.access_token}});
   if(response.status===404)return null;
   if(!response.ok)throw await failed(response,'tải được');
   const blob=await response.blob();
   const current=await session();if(current.user.id!==s.user.id)throw Error('Tài khoản đã thay đổi. Vui lòng xuất lại PDF.');
   return blob;
  }
  if(cache!==undefined)return cache;
  if(!loading)loading=(async()=>{
   const response=await call('GET');
   if(response.status===404){cache=null;return null}
   if(!response.ok)throw await failed(response,'tải được');
   cache=await response.blob();return cache;
  })().finally(()=>{loading=null});
  return loading;
 }
 async function save(file){
  if(!enabled())throw Error('Cần bật kho R2 để lưu chữ ký.');
  const png=await cleanSignature(file);
  const response=await call('PUT',png);
  if(!response.ok)throw await failed(response,'lưu được');
  cache=png;return png;
 }
 async function remove(){
  const response=await call('DELETE');
  if(!response.ok&&response.status!==404)throw await failed(response,'xóa được');
  cache=null;
 }
 function reset(){owner=null;cache=undefined}
 return {get,save,remove,reset,enabled};
}
