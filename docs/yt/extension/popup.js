"use strict";
const $=id=>document.getElementById(id);
const show=t=>{$("status").textContent=t};
async function refresh(){
 const reply=await chrome.runtime.sendMessage({type:"AM_LIST"});
 $("list").replaceChildren();
 if(!reply?.ok){show("Không đọc được danh sách.");return}
 if(!reply.items.length){show("Chưa có media. Anh mở video và phát thử, sau đó quét lại.");return}
 show("Đã phát hiện "+reply.items.length+" luồng. Luồng phân đoạn sẽ không được tải như tệp hoàn chỉnh.");
 for(const item of reply.items){
  const card=document.createElement("div");card.className="item";
  const title=document.createElement("strong");title.textContent=item.source+" · "+item.type+" "+(item.quality||"");
  const sub=document.createElement("small");sub.textContent=item.note;
  const btn=document.createElement("button");btn.type="button";btn.disabled=!item.supported;btn.textContent=item.supported?"Tải nguồn này":"Không hỗ trợ";
  btn.onclick=async()=>{btn.disabled=true;try{const r=await chrome.runtime.sendMessage({type:"AM_DOWNLOAD",id:item.id});show(r?.ok?"Chrome đã nhận yêu cầu tải. Kiểm tra Downloads.":r?.error||"Không tải được.");}catch(e){show(e.message)}finally{btn.disabled=!item.supported}};
  card.append(title,sub,btn);$("list").append(card);
 }
}
$("scan").onclick=refresh;
$("clear").onclick=async()=>{await chrome.runtime.sendMessage({type:"AM_CLEAR"});await refresh()};
refresh();
