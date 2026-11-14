import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const source=readFileSync(new URL("./hls.js",import.meta.url),"utf8");
const base="https://cdn.zmdcdn.me/demo/";
const master=[
 "#EXTM3U",
 "#EXT-X-VERSION:4",
 '#EXT-X-STREAM-INF:BANDWIDTH=950000,RESOLUTION=1280x720,AUDIO="stereo"',
 "720.m3u8",
 "#EXT-X-STREAM-INF:BANDWIDTH=640000,RESOLUTION=640x360",
 "360.m3u8",
 '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="stereo",URI="audio.m3u8"'
].join("\n");
const media=["#EXTM3U","#EXT-X-TARGETDURATION:6","#EXTINF:6,","part1.ts","#EXTINF:4,","part2.ts","#EXT-X-ENDLIST"].join("\n");
const fixtures=new Map([
 [base+"master.m3u8",master],
 [base+"360.m3u8",media],
 [base+"part1.ts",new Uint8Array([1,2,3])],
 [base+"part2.ts",new Uint8Array([4,5])]
]);
function setup(){
 const ctx={
   URL,Blob,AbortController,setTimeout,clearTimeout,
   fetch:async url=>{
     if(!fixtures.has(url))return new Response("not found",{status:404});
     const value=fixtures.get(url);
     return new Response(value,{status:200,headers:{"Content-Type":typeof value==="string"?"application/vnd.apple.mpegurl":"video/mp2t"}});
   }
 };
 ctx.globalThis=ctx;
 runInNewContext(source,ctx,{filename:"hls.js",timeout:2500});
 return ctx.AutoMediaHLS;
}
test("master detects qualities and external audio group after variants",()=>{
 const parsed=setup().parseManifest(master,base+"master.m3u8");
 assert.equal(parsed.master,true);
 assert.deepEqual(Array.from(parsed.variants.map(v=>v.label)),["720p","360p"]);
 assert.equal(parsed.variants[0].separateAudio,true);
 assert.equal(parsed.variants[1].separateAudio,false);
});
test("VOD TS media manifest resolves two fragments",()=>{
 const parsed=setup().parseManifest(media,base+"360.m3u8");
 assert.equal(parsed.master,false);
 assert.equal(parsed.format,"ts");
 assert.equal(parsed.segments.length,2);
 assert.equal(parsed.segments[0],base+"part1.ts");
});
test("encrypted/live/byterange/local hosts are refused",()=>{
 const h=setup();
 const bad=[
  ["#EXTM3U",'#EXT-X-KEY:METHOD=AES-128,URI="key.key"',"#EXTINF:2,","a.ts","#EXT-X-ENDLIST"].join("\n"),
  ["#EXTM3U","#EXTINF:2,","a.ts"].join("\n"),
  ["#EXTM3U","#EXT-X-BYTERANGE:1000@0","#EXTINF:2,","a.ts","#EXT-X-ENDLIST"].join("\n"),
  ["#EXTM3U","#EXTINF:2,","https://127.0.0.1/internal.ts","#EXT-X-ENDLIST"].join("\n")
 ];
 for(const item of bad) assert.throws(()=>h.parseManifest(item,base+"m.m3u8"));
});
test("quality list disables streams with external audio",async()=>{
 const levels=await setup().qualities(base+"master.m3u8");
 assert.equal(levels.length,2);
 assert.equal(levels[0].available,false);
 assert.equal(levels[1].available,true);
});
test("assembled unencrypted TS matches all segment bytes",async()=>{
 const out=await setup().assemble(base+"360.m3u8",0);
 assert.equal(out.extension,"ts");
 assert.equal(out.bytes,5);
 assert.deepEqual(Array.from(new Uint8Array(await out.blob.arrayBuffer())),[1,2,3,4,5]);
});
