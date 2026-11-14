(() => {
"use strict";
const $=id=>document.getElementById(id);
const ALLOWED=new Set(["mp3","wav","m4a","aac","ogg","opus","flac","mp4","m4v","webm","mov"]);
const AUDIO=new Set(["mp3","wav","m4a","aac","ogg","opus","flac"]);
const MAX=200*1024*1024;
const state={file:null,format:"mp3",worker:null,controller:null,output:null,busy:false,seq:0,cancelEncoding:null};
const ext=n=>String(n).split(".").pop().toLowerCase();
const safe=n=>(String(n||"media").replace(/[<>:"/\\|?*\x00-\x1f]/g,"").trim().slice(0,100)||"media");
const size=n=>(n/1024/1024).toFixed(1)+" MB";
const props=f=>({audio:f.type.startsWith("audio/")||AUDIO.has(ext(f.name)),mp4:f.type==="video/mp4"||["mp4","m4v"].includes(ext(f.name)),video:f.type.startsWith("video/")||["mp4","m4v","webm","mov"].includes(ext(f.name))});
function message(text,error=false){$("notice").textContent=text;$("notice").hidden=!text;$("notice").classList.toggle("error",error)}
function progress(title,percent,detail=""){
 $("progress-panel").hidden=false;$("progress-title").textContent=title;
 const n=Math.min(100,Math.max(0,Math.round(percent)));
 $("progress-number").textContent=n+"%";$("progress-fill").style.width=n+"%";
 $("progress-panel").querySelector(".progress-bar").setAttribute("aria-valuenow",String(n));
 $("progress-text").textContent=detail;
}
function controls(){
 const t=state.file&&props(state.file),authorized=$("rights-checkbox").checked;
 $("download-btn").disabled=state.busy||!authorized||!(state.format==="mp3"?t?.audio&&state.file.size<=60*1024*1024:t?.mp4);
 $("original-btn").disabled=state.busy||!authorized||!state.file;
}
function busy(v){state.busy=Boolean(v);$("analyze-btn").disabled=state.busy;$("media-file").disabled=state.busy;$("cancel-btn").hidden=!state.busy;controls()}
function forget(){if(state.output)URL.revokeObjectURL(state.output);state.output=null;$("file-link").hidden=true;$("file-link").removeAttribute("href")}
function download(blob,name){
 forget();state.output=URL.createObjectURL(blob);$("file-link").href=state.output;
 $("file-link").download=safe(name);$("file-link").hidden=false;
 progress("Tệp đã sẵn sàng",100,"Bấm nút bên dưới để lưu tệp.");$("file-link").focus();
}
function stop(){
 state.seq++;state.cancelEncoding?.(new Error("Đã hủy tác vụ."));state.cancelEncoding=null;state.worker?.terminate();state.worker=null;state.controller?.abort();state.controller=null;
 busy(false);$("progress-panel").hidden=true;
}
$("cancel-btn").addEventListener("click",()=>{stop();message("Đã hủy tác vụ.")});
function mode(next){
 for(const k of ["file","url"]){$("tab-"+k).setAttribute("aria-selected",String(next===k));$(k+"-mode").hidden=next!==k}
 message("");
}
$("tab-file").onclick=()=>mode("file");$("tab-url").onclick=()=>mode("url");
function options(){
 const p=state.file&&props(state.file),a=Boolean(p?.audio&&state.file.size<=60*1024*1024),v=Boolean(p?.mp4);
 $("mp3-tab").disabled=!a;$("mp4-tab").disabled=!v;
 if(state.format==="mp3"&&!a&&v)state.format="mp4";
 if(state.format==="mp4"&&!v&&a)state.format="mp3";
 for(const k of ["mp3","mp4"])$(k+"-tab").setAttribute("aria-selected",String(state.format===k));
 $("quality-list").replaceChildren();
 if(state.format==="mp3"&&a){
   for(const b of [128,192,320]){
    const label=document.createElement("label"),radio=document.createElement("input");
    radio.type="radio";radio.name="quality";radio.value=String(b);radio.checked=b===192;
    label.className="quality-choice";label.append(radio,document.createTextNode(b+" kbps"));$("quality-list").append(label);
   }
   $("download-btn").textContent="♫ Chuyển sang MP3";
   $("quality-hint").textContent="128/192/320 kbps là bitrate xuất MP3, không nâng chất lượng tệp gốc. Chỉ hỗ trợ tệp âm thanh có codec trình duyệt đọc được.";
 }else if(state.format==="mp4"&&v){
   const option=document.createElement("div");option.className="quality-choice";option.textContent="✓ MP4 chất lượng gốc";
   $("quality-list").append(option);$("download-btn").textContent="▣ Lưu MP4 gốc";
   $("quality-hint").textContent="Giữ nguyên MP4 đầu vào. Không có tùy chọn 720p/1080p giả nếu không có luồng riêng.";
 }else{
   $("download-btn").textContent="Không có định dạng tương thích";
   $("quality-hint").textContent="Nguồn này chưa chuyển đổi được trong trình duyệt. Có thể tải tệp gốc.";
 }
 controls();
}
for(const kind of ["mp3","mp4"])$(kind+"-tab").onclick=()=>{if(state.busy||$(kind+"-tab").disabled)return;state.format=kind;forget();options()};
$("rights-checkbox").onchange=controls;
function pick(file,fromURL=false){
 if(!file)return;if(state.busy)stop();
 const p=props(file);
 if(!file.size||(!p.audio&&!p.video)){message("Hãy chọn tệp âm thanh hoặc video hợp lệ.",true);return}
 if(file.size>MAX){message("Tệp vượt giới hạn 200 MB.",true);return}
 forget();state.file=file;state.format=p.audio?"mp3":"mp4";
 $("file-title").textContent=file.name;$("file-size").textContent=size(file.size)+" · "+(file.type||"media");
 $("file-details").textContent=fromURL?"Đã lấy qua CORS; lưu trên thiết bị":"Tệp cá nhân · không gửi lên server";
 $("file-icon").textContent=p.video?"▣":"♫";
 $("platform-card").hidden=true;$("selection").hidden=false;$("progress-panel").hidden=true;
 $("rights-checkbox").checked=false;options();
 message(p.video&&!p.mp4?"Chỉ hỗ trợ tải tệp video gốc ở định dạng này.":"Đã nạp tệp. Chọn định dạng và xác nhận quyền sử dụng.");
 $("selection").scrollIntoView({behavior:"smooth",block:"nearest"});
}
$("media-file").onchange=e=>pick(e.target.files?.[0]);
const drop=$("drop-zone");
for(const name of ["dragover","dragenter"])drop.addEventListener(name,e=>{e.preventDefault();drop.classList.add("dragging")});
for(const name of ["drop","dragleave"])drop.addEventListener(name,e=>{e.preventDefault();drop.classList.remove("dragging")});
drop.addEventListener("drop",e=>pick(e.dataTransfer?.files?.[0]));
$("paste-btn").onclick=async()=>{try{$("media-url").value=(await navigator.clipboard.readText()).trim()}catch{message("Anh hãy nhấn giữ ô URL để dán.")}};
function parseLink(raw){
 let u;try{u=new URL(raw.trim())}catch{throw Error("Liên kết không hợp lệ.")}
 if(u.protocol!=="https:"||u.username||u.password||u.port||u.href.length>2048)throw Error("Chỉ hỗ trợ liên kết HTTPS hợp lệ.");
 const h=u.hostname.toLowerCase();
 if(h==="localhost"||h.endsWith(".local")||h.endsWith(".localhost")||/^[\d.]+$/.test(h)||h.includes(":"))
  throw Error("Không đọc liên kết mạng nội bộ hoặc địa chỉ IP.");
 return u;
}
function platform(u){
 state.file=null;forget();$("selection").hidden=true;$("progress-panel").hidden=true;
 const yt=u.hostname==="youtu.be"||u.hostname==="youtube.com"||u.hostname.endsWith(".youtube.com");
 $("platform-card").hidden=false;$("platform-title").textContent=yt?"Liên kết YouTube":"Liên kết Zing MP3";
 $("platform-message").textContent="Trang nguồn hạn chế trích xuất luồng media trên website thuần trình duyệt. Hãy dùng chức năng tải chính thức khi được phép, rồi chọn tệp đã có để chuyển đổi.";
 $("platform-open").href=u.href;
 const img=$("platform-thumb");img.hidden=true;img.removeAttribute("src");
 if(yt){const id=u.hostname==="youtu.be"?u.pathname.split("/")[1]:u.pathname.startsWith("/shorts/")?u.pathname.split("/")[2]:u.searchParams.get("v");
   if(/^[\w-]{11}$/.test(id||"")){img.src="https://i.ytimg.com/vi/"+id+"/hqdefault.jpg";img.hidden=false}}
 message("Liên kết YouTube/Zing đã nhận diện, nhưng không thể tải trực tiếp nếu không có dịch vụ xử lý.",true);
}
async function fetchDirect(u){
 const c=new AbortController();state.controller=c;busy(true);progress("Đang nhận dữ liệu",0,"Kiểm tra quyền truy cập CORS…");
 try{
 const r=await fetch(u.href,{mode:"cors",credentials:"omit",cache:"no-store",signal:c.signal});
 if(!r.ok||r.type==="opaque")throw Error("Nguồn từ chối tải tệp, HTTP "+r.status);
 let name="media";try{name=decodeURIComponent(u.pathname.split("/").pop()||"media")}catch{}
 const mime=(r.headers.get("content-type")||"").split(";")[0].toLowerCase().trim();
 const valid=mime.startsWith("audio/")||mime.startsWith("video/")||((!mime||mime==="application/octet-stream")&&ALLOWED.has(ext(name)));
 if(!valid)throw Error("Liên kết không trỏ đến tệp âm thanh/video có thể tải.");
 const total=Number(r.headers.get("content-length")||0);
 if(total>MAX)throw Error("Tệp lớn hơn 200 MB.");
 if(!r.body?.getReader)throw Error("Trình duyệt không hỗ trợ tải theo luồng.");
 const parts=[],reader=r.body.getReader();let amount=0;
 while(true){const {done,value}=await reader.read();if(done)break;amount+=value.byteLength;
   if(amount>MAX){await reader.cancel();throw Error("Tệp vượt 200 MB.")}parts.push(value);
   progress("Đang nhận dữ liệu",total?amount/total*100:15,size(amount)+(total?" / "+size(total):""));
 }
 if(!amount)throw Error("Tệp rỗng.");
 if(!ALLOWED.has(ext(name)))name+=(mime.startsWith("video/")?".mp4":".mp3");
 pick(new File(parts,safe(name),{type:mime||"application/octet-stream"}),true);
 }catch(e){if(e.name!=="AbortError")message(e instanceof TypeError?"Nguồn không cho phép CORS. Browser không thể đọc luồng này trực tiếp.":e.message,true)}
 finally{state.controller=null;busy(false);if($("selection").hidden)$("progress-panel").hidden=true}
}
$("link-form").onsubmit=async e=>{e.preventDefault();if(state.busy)return;
 try{const u=parseLink($("media-url").value),h=u.hostname.toLowerCase();
 if(h==="youtu.be"||h==="youtube.com"||h.endsWith(".youtube.com")||h==="zingmp3.vn"||h.endsWith(".zingmp3.vn"))platform(u);
 else{$("platform-card").hidden=true;await fetchDirect(u)}
 }catch(err){message(err.message,true)}
};
$("original-btn").onclick=()=>{if(state.file&&!state.busy&&$("rights-checkbox").checked)download(state.file,state.file.name)};
$("download-btn").onclick=async()=>{
 if(!state.file||state.busy||!$("rights-checkbox").checked)return;
 if(state.format==="mp4"){if(props(state.file).mp4)download(state.file,state.file.name);return}
 if(!props(state.file).audio||state.file.size>60*1024*1024)return;
 const bitrate=Number(document.querySelector('input[name="quality"]:checked')?.value||192);
 if(![128,192,320].includes(bitrate))return;
 await encodeMp3(bitrate);
};
async function encodeMp3(bitrate){
 forget();busy(true);const run=++state.seq;let ctx;
 try{
  progress("Giải mã âm thanh",4,"Đọc âm thanh ngay trong trình duyệt…");
  const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error("Máy không hỗ trợ AudioContext.");
  ctx=new Audio({sampleRate:44100});
  const raw=await state.file.arrayBuffer();if(run!==state.seq)return;
  const data=await ctx.decodeAudioData(raw);if(run!==state.seq)return;
  if(!Number.isFinite(data.duration)||data.duration>1500)throw Error("Giới hạn 25 phút để tránh hết RAM trên điện thoại.");
  const channels=Math.min(2,data.numberOfChannels),left=data.getChannelData(0),right=channels===2?data.getChannelData(1):null;
  const worker=new Worker("/yt/mp3-worker.js?v=browser1");state.worker=worker;
  let offset=0,ending=false;progress("Mã hóa MP3",15,"Đang nạp thư viện mã hóa miễn phí…");
  const result=await new Promise((resolve,reject)=>{
   state.cancelEncoding=reject;
   worker.onerror=()=>reject(Error("Không tải được thư viện MP3. Kiểm tra Internet hoặc trình duyệt."));
   worker.onmessage=e=>{
    if(run!==state.seq)return;const event=e.data||{};
    if(event.type==="error"){reject(Error(event.message||"Bộ mã hóa gặp lỗi."));return}
    if(event.type==="ready"||event.type==="next"){
     if(offset<data.length){
      const end=Math.min(data.length,offset+1152*96),l=left.slice(offset,end),r=right?.slice(offset,end);offset=end;
      worker.postMessage({type:"chunk",left:l.buffer,right:r?.buffer},r?[l.buffer,r.buffer]:[l.buffer]);
      progress("Mã hóa MP3",15+80*offset/data.length,"Đã xử lý "+Math.round(100*offset/data.length)+"% · "+bitrate+" kbps");
     }else if(!ending){ending=true;worker.postMessage({type:"finish"})}
    }else if(event.type==="done")resolve(event.blob);
   };
   worker.postMessage({type:"init",channels,rate:data.sampleRate,bitrate});
  });
  if(run!==state.seq)return;
  if(!(result instanceof Blob)||!result.size)throw Error("Không tạo được tệp MP3.");
  download(result,safe(state.file.name.replace(/\.[^.]+$/,""))+"-"+bitrate+"kbps.mp3");
  message("Đã mã hóa MP3 trên thiết bị, không dùng máy chủ.");
 }catch(e){if(run===state.seq){$("progress-panel").hidden=true;message(e.name==="EncodingError"?"Trình duyệt không giải mã được codec của tệp này. Thử WAV, MP3 hoặc M4A.":e.message,true)}}
 finally{if(run===state.seq){state.cancelEncoding=null;if(state.worker){state.worker.terminate();state.worker=null}busy(false)}if(ctx){try{await ctx.close()}catch{}}}
}
window.addEventListener("beforeunload",()=>{state.worker?.terminate();if(state.output)URL.revokeObjectURL(state.output)});
})();