"use strict";
const $=id=>document.getElementById(id);
const show=t=>{$("status").textContent=t};
async function refresh(){
 const reply=await chrome.runtime.sendMessage({type:"AM_LIST"});
 $("list").replaceChildren();
 if(!reply?.ok){show("Không đọc được danh sách.");return}
 if(!reply.items?.length){show("Chưa có media. Mở và phát nội dung được phép tải, sau đó quét lại.");return}
 show("Đã phát hiện "+reply.items.length+" luồng. HLS VOD không mã hóa có thể chọn chất lượng.");
 for(const item of reply.items){
  const card=document.createElement("div");card.className="item";
  const title=document.createElement("strong");title.textContent=item.source+" · "+item.type+" "+(item.quality||"");
  const sub=document.createElement("small");sub.textContent=item.note;
  card.append(title,sub);
  if(item.hls){
   const view=document.createElement("button");view.type="button";view.textContent="Chọn chất lượng HLS";
   view.onclick=async()=>{
    view.disabled=true;
    try{
     const info=await chrome.runtime.sendMessage({type:"AM_HLS_QUALITIES",id:item.id});
     if(!info.ok)throw Error(info.error||"Không thể đọc playlist.");
     view.hidden=true;
     for(const quality of info.levels){
      const btn=document.createElement("button");btn.type="button";btn.disabled=!quality.available;
      btn.textContent=quality.available?"Tải "+quality.label:quality.label+" (âm thanh tách)";
      btn.title=quality.description;
      btn.onclick=async()=>{
       btn.disabled=true;show("Đang tải và ghép HLS trên máy; không đóng Chrome.");
       try{
        const saved=await chrome.runtime.sendMessage({type:"AM_HLS_DOWNLOAD",id:item.id,index:quality.index});
        show(saved?.ok?"Chrome đã nhận tệp "+saved.extension.toUpperCase()+". Kiểm tra Downloads.":saved?.error||"Lỗi tải HLS.");
       }catch(e){show(e.message)}finally{btn.disabled=!quality.available}
      };
      card.append(btn);
     }
    }catch(e){show(e.message);view.disabled=false}
   };
   card.append(view);
  }else{
   const btn=document.createElement("button");btn.type="button";
   btn.disabled=!item.supported;btn.textContent=item.supported?"Tải nguồn trực tiếp":"Không hỗ trợ";
   btn.onclick=async()=>{btn.disabled=true;try{const r=await chrome.runtime.sendMessage({type:"AM_DOWNLOAD",id:item.id});show(r?.ok?"Chrome đã nhận yêu cầu tải. Kiểm tra Downloads.":r?.error||"Không tải được.")}catch(e){show(e.message)}finally{btn.disabled=!item.supported}};
   card.append(btn);
  }
  $("list").append(card);
 }
}
$("scan").onclick=refresh;
$("clear").onclick=async()=>{await chrome.runtime.sendMessage({type:"AM_CLEAR"});await refresh()};
refresh();
