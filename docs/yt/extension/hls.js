/* AutoMedia HLS VOD parser: one unencrypted track at a time, no DRM.
 * Purposefully rejects unsupported BYTERANGE, external audio and encryption
 * instead of producing a corrupt MP4 or a file without sound.
 */
"use strict";
globalThis.AutoMediaHLS = (() => {
  const MAX_BYTES = 120 * 1024 * 1024;
  const MAX_SEGMENTS = 400;
  const CDNS = ["zingmp3.vn","zing.vn","zmdcdn.me","zmdcdn.com","googlevideo.com","youtube.com"];
  const ends = (host,domain) => host === domain || host.endsWith("." + domain);
  function urlFor(raw,base) {
    let u;
    try { u = new URL(raw,base); } catch { throw Error("URL nguồn HLS không hợp lệ."); }
    if (u.protocol!=="https:" || u.username || u.password || u.port || !CDNS.some(d=>ends(u.hostname.toLowerCase(),d))) {
      throw Error("Nguồn HLS nằm ngoài danh sách máy chủ hỗ trợ.");
    }
    return u.href;
  }
  const lines = value => String(value||"").replace(/\r/g,"").split("\n").map(x=>x.trim()).filter(Boolean);
  function attributes(value) {
    const attrs = {};
    const re = /([A-Z0-9-]+)=("[^"]*"|[^,]+)/g;
    let match;
    while ((match = re.exec(value)) !== null) attrs[match[1]] = match[2].replace(/^"|"$/g,"");
    return attrs;
  }
  function parseManifest(text,base) {
    const entries=lines(text);
    if(entries[0]!=="#EXTM3U") throw Error("Dữ liệu không phải danh sách HLS hợp lệ.");
    const variants=[], groups=new Map();
    let nextVariant=null;
    for (const item of entries.slice(1)) {
      if(item.startsWith("#EXT-X-SESSION-KEY:")) {
        const attrs=attributes(item.slice(19));
        if(attrs.METHOD && attrs.METHOD!=="NONE") throw Error("HLS sử dụng mã hóa; không hỗ trợ.");
      }
      if(item.startsWith("#EXT-X-MEDIA:")) {
        const attrs=attributes(item.slice(13));
        if(attrs.TYPE==="AUDIO" && attrs["GROUP-ID"] && attrs.URI)groups.set(attrs["GROUP-ID"],attrs.URI);
      }
      if(item.startsWith("#EXT-X-STREAM-INF:")) {
        nextVariant=attributes(item.slice(18));continue;
      }
      if(nextVariant && !item.startsWith("#")) {
        const res=nextVariant.RESOLUTION||"";
        const h=Number(res.split("x")[1]||0);
        const bandwidth=Number(nextVariant.BANDWIDTH||0);
        const audioGroup=nextVariant.AUDIO||"";
        variants.push({
          url:urlFor(item,base),
          label:h?h+"p":bandwidth?Math.round(bandwidth/1000)+" kbps":"Mặc định",
          height:h,bandwidth,
          audioGroup,
        });
        nextVariant=null;
      }
    }
    const master = variants.length>0;
    if(master) return {master:true,variants:variants.map(v=>({...v,separateAudio:!!(v.audioGroup && groups.has(v.audioGroup))})).sort((a,b)=>(b.height-a.height)||(b.bandwidth-a.bandwidth))};
    if(entries.some(x=>x.startsWith("#EXT-X-STREAM-INF:")))throw Error("Không đọc được mức chất lượng HLS.");
    if(!entries.includes("#EXT-X-ENDLIST"))throw Error("Chỉ hỗ trợ danh sách phát đã kết thúc (VOD), không hỗ trợ live.");
    let map=null, encrypted=false,unsupported=false;
    const segments=[];
    for(const item of entries.slice(1)) {
      if(item.startsWith("#EXT-X-KEY:")) {
        const m=attributes(item.slice(11));
        encrypted=m.METHOD!=="NONE";
      } else if(item.startsWith("#EXT-X-MAP:")) {
        const data=attributes(item.slice(11));
        if(data.BYTERANGE)unsupported=true;
        if(data.URI)map=urlFor(data.URI,base);
      } else if(item.startsWith("#EXT-X-BYTERANGE")||item.startsWith("#EXT-X-DISCONTINUITY")||
               item.startsWith("#EXT-X-PART:")||item.startsWith("#EXT-X-PRELOAD-HINT:")) {
        unsupported=true;
      } else if(!item.startsWith("#")) {
        segments.push(urlFor(item,base));
      }
    }
    if(encrypted||entries.some(x=>x.startsWith("#EXT-X-KEY:")&&!x.includes("METHOD=NONE")))
      throw Error("Luồng HLS mã hóa/DRM; không thể tải bằng công cụ này.");
    if(unsupported)throw Error("HLS dùng BYTERANGE, discontinuity hoặc low-latency chưa được hỗ trợ.");
    if(!segments.length)throw Error("Danh sách HLS không có phân đoạn.");
    if(segments.length>MAX_SEGMENTS)throw Error("Luồng có quá nhiều phân đoạn.");
    const format=map?"mp4":(/\.aac(?:\?|$)/i.test(segments[0])?"aac":/\.mp3(?:\?|$)/i.test(segments[0])?"mp3":"ts");
    return {master:false,map,segments,format};
  }
  async function fetchText(url) {
    const target=urlFor(url);
    const c=new AbortController(),timer=setTimeout(()=>c.abort(),18000);
    try {
      const response=await fetch(target,{credentials:"omit",cache:"no-store",redirect:"error",signal:c.signal});
      if(!response.ok)throw Error("Không đọc được playlist HLS (HTTP "+response.status+").");
      const length=Number(response.headers.get("content-length")||0);
      if(length>2*1024*1024)throw Error("Playlist HLS quá lớn.");
      const text=await response.text();
      if(text.length>2*1024*1024)throw Error("Playlist HLS quá lớn.");
      return text;
    } finally {clearTimeout(timer)}
  }
  async function qualities(manifestUrl) {
    const source=urlFor(manifestUrl);
    const info=parseManifest(await fetchText(source),source);
    return info.master
      ? info.variants.map((x,index)=>({index,label:x.label,available:!x.separateAudio,
              description:x.separateAudio?"Âm thanh tách rời; chưa ghép được":"Video/âm thanh cùng playlist"}))
      : [{index:0,label:"Chất lượng gốc",available:true,description:"Danh sách VOD đơn"}];
  }
  async function resolveQuality(source,index) {
    const url=urlFor(source);
    const first=parseManifest(await fetchText(url),url);
    if(!first.master) {
      if(index!==0)throw Error("Mức chất lượng không tồn tại.");
      return {playlist:first};
    }
    const choice=first.variants[index];
    if(!choice)throw Error("Mức chất lượng không tồn tại.");
    if(choice.separateAudio)throw Error("Nguồn này dùng âm thanh tách rời, chưa hỗ trợ ghép.");
    const next=parseManifest(await fetchText(choice.url),choice.url);
    if(next.master)throw Error("Playlist lồng nhau chưa hỗ trợ.");
    return {playlist:next};
  }
  async function assemble(source,index,progress) {
    const {playlist}=await resolveQuality(source,index);
    const urls=playlist.map?[playlist.map,...playlist.segments]:playlist.segments;
    const chunks=[],amount=urls.length;let total=0;
    for(let i=0;i<amount;i++){
      const response=await fetch(urlFor(urls[i]),{credentials:"omit",redirect:"error",cache:"no-store"});
      if(!response.ok)throw Error("Phân đoạn "+(i+1)+" lỗi HTTP "+response.status);
      const part=await response.arrayBuffer();
      total+=part.byteLength;
      if(total>MAX_BYTES)throw Error("Vượt giới hạn 120 MB của trình duyệt.");
      chunks.push(part);
      if(progress && (i%3===0||i===amount-1))progress({received:i+1,total:amount,bytes:total});
    }
    const type=playlist.format==="mp4"?"video/mp4":playlist.format==="mp3"?"audio/mpeg":playlist.format==="aac"?"audio/aac":"video/mp2t";
    return {blob:new Blob(chunks,{type}),extension:playlist.format,bytes:total};
  }
  return {MAX_BYTES,MAX_SEGMENTS,urlFor,attributes,parseManifest,qualities,assemble};
})();
