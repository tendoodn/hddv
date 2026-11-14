(() => {
"use strict";
const list=document.getElementById("ext-list");
const status=document.getElementById("ext-status");
const scan=document.getElementById("ext-scan");
let extensionReady=false, seq=0, pending=new Map();
const say=t=>{status.textContent=t};
function request(type,id){
 return new Promise((resolve,reject)=>{
  const requestId=String(++seq);
  const timer=setTimeout(()=>{pending.delete(requestId);reject(Error("Tiện ích không phản hồi. Anh hãy cài và bật AutoMedia Companion."))},2500);
  pending.set(requestId,{resolve,reject,timer});
  window.postMessage({source:"automedia-web",type,id,requestId},location.origin);
 });
}
window.addEventListener("message",event=>{
 if(event.source!==window||event.origin!==location.origin||event.data?.source!=="automedia-extension")return;
 if(event.data.type==="READY"){extensionReady=true;say("Đã kết nối AutoMedia Companion. Phát video trong tab YouTube/Zing rồi bấm Quét lại.");return}
 if(event.data.type!=="REPLY")return;
 const item=pending.get(event.data.requestId);
 if(!item)return;
 clearTimeout(item.timer);pending.delete(event.data.requestId);
 item.resolve(event.data.response||{ok:false,error:"Không nhận được dữ liệu."});
});
async function refresh(){
 scan.disabled=true;
 try{
  const response=await request("AM_LIST");
  if(!response.ok)throw Error(response.error||"Không xem được danh sách nguồn.");
  list.replaceChildren();
  if(!response.items?.length){say("Chưa tìm thấy media. Mở video YouTube/Zing, bấm phát, quay lại đây và chọn Quét lại.");return}
  say("Tìm thấy "+response.items.length+" luồng. Những nguồn phân đoạn hoặc không hoàn chỉnh sẽ không có nút tải.");
  for(const entry of response.items){
   const row=document.createElement("div");row.className="ext-row";
   const desc=document.createElement("div");desc.className="ext-desc";
   const title=document.createElement("strong");title.textContent=String(entry.source||"Media")+" · "+String(entry.type||"")+" "+String(entry.quality||"");
   const small=document.createElement("small");small.textContent=String(entry.note||"");
   desc.append(title,small);
   const btn=document.createElement("button");btn.type="button";btn.disabled=!entry.supported;btn.textContent=entry.supported?"Tải nguồn":"Không hỗ trợ";
   btn.addEventListener("click",async()=>{btn.disabled=true;try{const result=await request("AM_DOWNLOAD",entry.id);
    say(result.ok?"Chrome đã nhận lệnh tải. Anh kiểm tra mục Downloads.":result.error||"Nguồn tải không khả dụng.");
   }catch(err){say(err.message)}finally{btn.disabled=!entry.supported}});
   row.append(desc,btn);list.append(row);
  }
 }catch(err){say(err.message)}finally{scan.disabled=false}
}
scan.addEventListener("click",refresh);
setTimeout(()=>{if(!extensionReady)say("Chưa kết nối tiện ích. Anh có thể dùng chế độ Chọn tệp ngay, hoặc cài AutoMedia Companion để nhận diện media trên Chrome.")},1200);
})();