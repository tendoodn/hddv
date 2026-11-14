"use strict";
let encoder = null;
const chunks = [];
const toInt16 = source => {
  const out = new Int16Array(source.length);
  for (let i = 0; i < source.length; i++) {
    const sample = Math.max(-1, Math.min(1, source[i]));
    out[i] = sample < 0 ? sample * 32768 : sample * 32767;
  }
  return out;
};
self.onmessage = ({data}) => {
  try {
    if (data.type === "init") {
      try {
        importScripts("https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js");
      } catch {
        importScripts("https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js");
      }
      if (!self.lamejs?.Mp3Encoder) throw Error("Không tải được bộ mã hóa MP3.");
      encoder = new self.lamejs.Mp3Encoder(data.channels, data.rate, data.bitrate);
      postMessage({type:"ready"});
    } else if (data.type === "chunk") {
      if (!encoder) throw Error("Bộ mã hóa chưa sẵn sàng.");
      const left = toInt16(new Float32Array(data.left));
      const right = data.right ? toInt16(new Float32Array(data.right)) : undefined;
      const result = right ? encoder.encodeBuffer(left,right) : encoder.encodeBuffer(left);
      if (result.length) chunks.push(new Uint8Array(result));
      postMessage({type:"next"});
    } else if (data.type === "finish") {
      if (!encoder) throw Error("Bộ mã hóa chưa sẵn sàng.");
      const tail = encoder.flush();
      if (tail.length) chunks.push(new Uint8Array(tail));
      postMessage({type:"done",blob:new Blob(chunks,{type:"audio/mpeg"})});
      encoder = null; chunks.length = 0;
    }
  } catch (e) {
    postMessage({type:"error",message:e?.message || "Mã hóa MP3 bị lỗi."});
    encoder = null; chunks.length = 0;
  }
};