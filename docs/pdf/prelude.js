// TP Office "PDF nhanh": loaded before the /pdf code (see cloudflare/tp-standalone/pdf-nhanh.mjs).
// Classic-script globals shared with the inherited /pdf application.
// Transparent 1×1 PNG: no signature until the member's own one is loaded and ticked.
const TP_NO_SIGN='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==';
// Each exported file aims at 600 KB (the /pdf quality ladder keeps stepping down).
const TP_PDF_BUDGET=600000;
// PDF.js without eval: TP's CSP has no 'unsafe-eval', so fonts use the eval-free path.
function tpSafePdfjs(lib){
 if(!lib||lib.__tpSafe)return lib;
 return Object.freeze({...lib,__tpSafe:true,getDocument(src){
  const options=src instanceof Uint8Array||src instanceof ArrayBuffer?{data:src}:typeof src==='string'||src instanceof URL?{url:String(src)}:{...src};
  return lib.getDocument({...options,isEvalSupported:false});
 }});
}
