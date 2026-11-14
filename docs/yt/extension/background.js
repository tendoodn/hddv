importScripts("hls.js");
/* AutoMedia Companion: captures only public-looking media request URLs.
 * It never reads cookies, modifies headers or bypasses DRM.
 * Network media URLs are ephemeral; session storage is cleared on restart.
 */
"use strict";
const STORAGE_KEY = "captured";
const ALLOWED_REFERRERS = new Set(["youtube.com","youtu.be","zingmp3.vn","mp3.zing.vn"]);
const MAX_ITEMS=40,TTL=30*60*1000;
const ITAG = Object.freeze({
  "18":["MP4","360p"],"22":["MP4","720p"],"37":["MP4","1080p"],
  "133":["MP4","240p"],"134":["MP4","360p"],"135":["MP4","480p"],
  "136":["MP4","720p"],"137":["MP4","1080p"],"140":["M4A","128 kbps"],
  "141":["M4A","256 kbps"],"160":["MP4","144p"],"249":["WebM","50 kbps"],
  "250":["WebM","70 kbps"],"251":["WebM","160 kbps"],
  "242":["WebM","240p"],"243":["WebM","360p"],"244":["WebM","480p"],
  "247":["WebM","720p"],"248":["WebM","1080p"]
});
let recent=[];
const hash=s=>{
  let h=2166136261;
  for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);
  return (h>>>0).toString(36);
};
const classify=details=>{
  let url;try{url=new URL(details.url)}catch{return null}
  if(url.protocol!=="https:")return null;
  const initiator=details.initiator||details.documentUrl||"";
  let origin;try{origin=new URL(initiator).hostname.toLowerCase()}catch{return null}
  if(![...ALLOWED_REFERRERS].some(h=>origin===h||origin.endsWith("."+h)))return null;
  const host=url.hostname.toLowerCase();
  const youtube=origin==="youtu.be"||origin==="youtube.com"||origin.endsWith(".youtube.com");
  const zing=origin==="zingmp3.vn"||origin.endsWith(".zingmp3.vn")||origin==="mp3.zing.vn";
  if(!youtube&&!zing)return null;
  const path=url.pathname.toLowerCase();
  const suffix=path.split(".").pop()||"";
  const videoPlayback=host.endsWith(".googlevideo.com")&&path.includes("videoplayback");
  const file=["mp3","mp4","m4a","aac","webm","ogg","opus","flac","wav"].includes(suffix);
  const playlist=["m3u8","mpd"].includes(suffix);
  if(!videoPlayback&&!file&&!playlist)return null;
  const itag=url.searchParams.get("itag");
  const descriptor=ITAG[itag]||[];
  let type=descriptor[0]||suffix.toUpperCase();
  const mime=url.searchParams.get("mime")||"";
  if(!type&&mime)type=mime.split("/").pop().toUpperCase();
  const label=url.searchParams.get("quality_label")||url.searchParams.get("quality")||descriptor[1]||"";
  const fragmented=url.searchParams.has("range")||url.searchParams.has("sq")||url.searchParams.has("segment");
  // YouTube playback may use a Range request header not visible in onBeforeRequest;
  // always mark those sources as experimental to avoid claiming complete downloads.
  const usable=!fragmented && (file||videoPlayback);
  return {
    id:hash(url.href+"|"+details.tabId),
    url:url.href, source:youtube?"YouTube":"Zing MP3",
    type:type||"MEDIA", quality:label,
    tabId:details.tabId, created:Date.now(),
    experimental:videoPlayback, supported:usable, hls:suffix==="m3u8",
    note:suffix==="m3u8"?"HLS VOD: chọn chất lượng để tải không mã hóa; chỉ một luồng":
      suffix==="mpd"?"DASH tách luồng: chưa hỗ trợ ghép":
      fragmented?"Luồng Range/segment: không hỗ trợ tải trọn vẹn":
      videoPlayback?"Đường dẫn YouTube tạm thời; có thể chỉ là phân đoạn hoặc hết hạn":
      "Liên kết media trực tiếp",
  };
};
const write=async items=>{
  recent=items;
  await chrome.storage.session.set({[STORAGE_KEY]:items});
};
const getItems=async()=>{
  const stored=(await chrome.storage.session.get(STORAGE_KEY))[STORAGE_KEY];
  const items=Array.isArray(stored)?stored:[];
  return items.filter(x=>x.created && Date.now()-x.created<TTL).slice(0,MAX_ITEMS);
};
chrome.webRequest.onBeforeRequest.addListener(details=>{
  if(details.tabId<0)return;
  const item=classify(details);
  if(!item)return;
  // Serialize asynchronous mutations through the storage promise to avoid
  // overwriting events arriving within the same render frame.
  enqueue=enqueue.then(async()=>{
    const list=await getItems();
    if(list.some(x=>x.url===item.url))return;
    list.unshift(item);await write(list.slice(0,MAX_ITEMS));
  }).catch(()=>{});
},{urls:["https://*/*"],types:["media","xmlhttprequest","other"]});
let enqueue=Promise.resolve();
const safeFilename=s=>String(s||"media").replace(/[^a-zA-Z0-9_.-]/g,"_").slice(0,95);

let offscreenCreation=null;
const savingJobs=new Map();
async function ensureOffscreen(){
  const url=chrome.runtime.getURL("offscreen.html");
  const existing=await chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"],documentUrls:[url]});
  if(existing.length)return;
  if(!offscreenCreation){
    offscreenCreation=chrome.offscreen.createDocument({
      url:"offscreen.html",reasons:["BLOBS"],
      justification:"Ghép phân đoạn HLS không mã hóa thành tệp được tải ngay trên thiết bị"
    }).finally(()=>{offscreenCreation=null});
  }
  await offscreenCreation;
}
async function hlsItem(message){
  const items=await getItems();
  const item=items.find(x=>x.id===message.id);
  if(!item||!item.hls)throw Error("Không tìm thấy HLS hợp lệ hoặc URL đã hết hạn.");
  return item;
}
async function hlsDownload(message){
  const item=await hlsItem(message);
  const index=Number(message.index);
  if(!Number.isInteger(index)||index<0||index>30)throw Error("Chất lượng HLS không hợp lệ.");
  const available=await AutoMediaHLS.qualities(item.url);
  if(!available[index]||!available[index].available)throw Error("Chất lượng này không tải được độc lập.");
  await ensureOffscreen();
  const job=crypto.randomUUID();
  const file=await chrome.runtime.sendMessage({target:"offscreen",type:"AM_HLS_ASSEMBLE",url:item.url,index,job});
  if(!file?.ok)throw Error(file?.error||"Không xử lý được danh sách HLS.");
  const filename="AutoMedia/HLS_"+safeFilename(item.source)+"_"+Date.now()+"."+file.extension;
  try{
    const downloadId=await chrome.downloads.download({url:file.blobUrl,filename,saveAs:true,conflictAction:"uniquify"});
    if(!Number.isInteger(downloadId))throw Error("Chrome từ chối tải tệp HLS.");
    savingJobs.set(downloadId,job);
    return {ok:true,downloadId,extension:file.extension,bytes:file.bytes};
  }catch(error){
    void chrome.runtime.sendMessage({target:"offscreen",type:"AM_HLS_RELEASE",id:job}).catch(()=>{});
    throw error;
  }
}
chrome.downloads.onChanged.addListener(change=>{
  if(!savingJobs.has(change.id)||!change.state)return;
  if(!["complete","interrupted"].includes(change.state.current))return;
  const job=savingJobs.get(change.id);savingJobs.delete(change.id);
  void chrome.runtime.sendMessage({target:"offscreen",type:"AM_HLS_RELEASE",id:job}).catch(()=>{});
});

chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  if(!message||typeof message!=="object")return false;
  if(message.type==="AM_LIST"){
    enqueue.then(getItems).then(items=>sendResponse({ok:true,items:items.map(({url,...rest})=>rest)})).catch(()=>sendResponse({ok:false,error:"Không thể đọc danh sách nguồn"}));
    return true;
  }
  if(message.type==="AM_CLEAR"){
    enqueue=enqueue.then(()=>write([]));
    enqueue.then(()=>sendResponse({ok:true})).catch(()=>sendResponse({ok:false}));return true;
  }
  if(message.type==="AM_HLS_QUALITIES"){
    hlsItem(message).then(item=>AutoMediaHLS.qualities(item.url))
      .then(levels=>sendResponse({ok:true,levels})).catch(e=>sendResponse({ok:false,error:e.message}));
    return true;
  }
  if(message.type==="AM_HLS_DOWNLOAD"){
    hlsDownload(message).then(sendResponse).catch(e=>sendResponse({ok:false,error:e.message}));
    return true;
  }
  if(message.type==="AM_DOWNLOAD"){
    (async()=>{
      const items=await getItems();
      const item=items.find(x=>x.id===message.id);
      if(!item||!item.supported)throw Error("Nguồn không hợp lệ hoặc không thể tải đầy đủ.");
      const url=new URL(item.url);
      if(url.protocol!=="https:")throw Error("Chỉ nhận URL HTTPS");
      const suffix=["MP3","MP4","M4A","WEBM","AAC","OGG","WAV","FLAC"].includes(item.type)?item.type.toLowerCase():"bin";
      const filename="AutoMedia/"+safeFilename(item.source+"_"+(item.quality||"original")+"_"+Date.now())+"."+suffix;
      const id=await chrome.downloads.download({url:item.url,filename,saveAs:true,conflictAction:"uniquify"});
      if(typeof id!=="number")throw Error("Chrome từ chối tải. Link có thể đã hết hạn.");
      return {ok:true,downloadId:id};
    })().then(sendResponse).catch(e=>sendResponse({ok:false,error:e?.message||"Không thể tải nguồn"}));
    return true;
  }
  return false;
});
