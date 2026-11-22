/* AutoTax Protected Web preview only. Never an authorization boundary. */
import init, {pdf_signature_valid, invoice_crc32, invoice_identity} from './pkg/autotax_protected_core.js';

let ready=false;
const jsPdf=bytes=>bytes?.length>=5&&bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45;
globalThis.AutoTaxProtectedCore=Object.freeze({
 get ready(){return ready},
 pdfSignatureValid(bytes){return ready?pdf_signature_valid(bytes):jsPdf(bytes)},
 checksum(bytes){return ready?invoice_crc32(bytes):null},
 identity(mst,direction,form,series,number){
  return ready?invoice_identity(mst,direction,form,series,number):null;
 }
});
void init(new URL('./pkg/autotax_protected_core_bg.wasm',import.meta.url))
 .then(()=>{ready=true})
 .catch(err=>console.warn('[AutoTax Web Rust Preview] WASM unavailable, original PDF checks retained.',String(err?.message||err)));
