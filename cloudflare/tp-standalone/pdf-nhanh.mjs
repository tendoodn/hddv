// "PDF nhanh" for TP Office: built from docs/pdf/index.html on every build, so the
// TP tab inherits every /pdf feature automatically. The transform only adapts the
// page to TP's CSP (no inline script, no CDN, no eval) and adds the OpenCV add-on.
// Every anchor must match exactly once; a changed /pdf fails the build loudly.
import {createHash} from 'node:crypto';

const BASE = '/pdf/';
// AutoTax site chrome (contract, PWA, footer, release notice, content protection,
// mobile font rules) and the Tesseract CDN. None of them produces or edits a PDF.
const DROPPED_SCRIPTS = [
  /^\/autotax-contract\.js/, /^\/mobile-rules-v\d+\.js/, /^https:\/\/cdn\.jsdelivr\.net\/npm\/tesseract\.js@/,
  /^\/pwa-install-v\d+\.js/, /^\/brand-browser-v\d+\.js/, /^\/web\/mobile-display-r\d+\.js/,
  /^\/assets\/content-protection-v\d+\.js/, /^\.\.\/site-footer-v\d+\.js/, /^\/release-notice-v\d+\.js/
];
const DROPPED_LINKS = /rel="(?:manifest|icon|stylesheet)"/;

const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 10);
function once(text, anchor, replacement, label) {
  const count = typeof anchor === 'string' ? text.split(anchor).length - 1 : (text.match(new RegExp(anchor.source, 'g')) || []).length;
  if (count !== 1) throw new Error('PDF nhanh: /pdf anchor "' + label + '" found ' + count + ' times');
  return text.replace(anchor, () => replacement);
}
const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Public Pages and standalone TP Office are separately deployed. Version-sensitive
// scanner modules must stay on the same deployment as their caller.
export function localizePublicPdfRuntime(code){
 return code.replace(/\/tp\/(comparison|opencv-scanner|cccd-name-ocr|scan-worker)\.js/g,'/pdf/runtime/$1.js');
}
export function transformPdfPage(html, addon, {publicRuntime=false}={}) {
  const files = {};
  // 1. External scripts and links.
  html = html.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g, (tag, src) => {
    if (DROPPED_SCRIPTS.some(rule => rule.test(src))) return '';
    throw new Error('PDF nhanh: unknown external script in /pdf: ' + src);
  });
  html = html.replace(/<link\b[^>]*>/g, tag => {
    if (DROPPED_LINKS.test(tag)) return '';
    throw new Error('PDF nhanh: unknown <link> in /pdf: ' + tag.slice(0, 80));
  });

  // 2. Inline scripts become same-origin files, in the same order (CSP: script-src 'self').
  let extra = 0;
  html = html.replace(/<script>([\s\S]*?)<\/script>/g, (tag, code) => {
    const name = code.includes('JSZip v3') ? 'jszip.js' : code.includes('let pdfOrientation=') ? 'app.js' : 'inline-' + (++extra) + '.js';
    if (files[name]) throw new Error('PDF nhanh: duplicate inline script ' + name);
    files[name] = code;
    return '<script src="' + BASE + name + '"></script>';
  });
  if (!files['jszip.js'] || !files['app.js']) throw new Error('PDF nhanh: /pdf scripts not found');

  // 3. Inline event handlers keep their exact code, moved into a same-origin file.
  const handlers = [];
  html = html.replace(/\son(click|change|input|submit)="([^"]*)"/g, (attr, event, code) => {
    handlers.push(event + ':' + handlers.length);
    files['inline-handlers.js'] = (files['inline-handlers.js'] || '') +
      'window.__tpInline.push(function(event){' + decode(code) + '\n});\n';
    return ' data-tp-on="' + event + ':' + (handlers.length - 1) + '"';
  });
  if (/\son[a-z]+="/i.test(html.replace(/<style[\s\S]*?<\/style>/g, ''))) throw new Error('PDF nhanh: unhandled inline handler');
  files['inline-handlers.js'] = 'window.__tpInline=[];\n' + (files['inline-handlers.js'] || '') +
    "document.querySelectorAll('[data-tp-on]').forEach(el=>{const [type,i]=el.dataset.tpOn.split(':');" +
    "el.addEventListener(type,function(ev){if(window.__tpInline[Number(i)].call(el,ev)===false)ev.preventDefault()})});\n";

  // 4. The /pdf application: same code, local libraries, public/private signature split, 1 MB budget.
  let app = files['app.js'];
  app = once(app, "const PDFLIB_URL='https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';",
    "const PDFLIB_URL='/tp/vendor/pdf-lib-1.17.1/pdf-lib.min.js';", 'pdf-lib');
  app = once(app, "const PDFJS_CDN='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.min.mjs';",
    "const PDFJS_CDN='/tp/vendor/pdfjs-4.6.82/pdf.mjs';", 'pdf.js');
  app = once(app, "const PDFJS_WORKER='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.worker.min.mjs';",
    "const PDFJS_WORKER='/tp/vendor/pdfjs-4.6.82/pdf.worker.mjs';", 'pdf.js worker');
  app = once(app, ' const lib=mod?.default||mod;', ' const lib=tpSafePdfjs(mod?.default||mod);', 'pdf.js eval-free');
  const signature=app.match(/const SIGN='(data:image\/png;base64,(?:[A-Za-z0-9+/=]|\\\n)+)';/)?.[1];
  if(!signature)throw Error('PDF nhanh: public signature missing');
  app=once(app,/const SIGN='data:image\/png;base64,(?:[A-Za-z0-9+/=]|\\\n)+';/,"const PUBLIC_PDF_SIGN='"+signature+"';let SIGN=PUBLIC_PDF_SIGN;",'public default signature');
  app = once(app, "  el.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';",
    "  throw Error('PDF nhanh đọc tên từ mã QR bằng OpenCV.');", 'OCR');
  app = once(app, 'const owner=records.find(r=>r.images[0]===obj);','const owner=records.find(r=>r.images.includes(obj));','QR both faces rotation');
  app = once(app, 'if(owner.images[0]?.data)scanName(owner);','if(owner.images.some(o=>o?.data))scanName(owner);','QR both faces reorder');
  app = once(app, 'if(blob.size<=1000000)break;', 'if(blob.size<=TP_PDF_BUDGET)break;', 'size budget');
  app=once(app,"if(native)return native","if(native)return boundMergedPdf(native)",'merged native size');
  app=once(app,"return encodePdf(await makePages(r,1,1));","return boundMergedPdf(encodePdf(await makePages(r,1,1)));",'merged fallback size');
  app=once(app,"async function buildPdf(r){","async function boundMergedPdf(blob){if(blob.size<=2000000)return blob;const {compressUploadedPdf}=await import('/tp/comparison.js?v=mysign34');return compressUploadedPdf(blob) }\nasync function buildPdf(r){",'merged PDF compression');
  app=once(app,/\n return blob;\n\}\nasync function exportSingle/,"\n if(blob.size>TP_PDF_BUDGET)throw Error('PDF đối chiếu vượt 1 MB. Vui lòng tách tài liệu hoặc dùng ảnh rõ hơn.');\n return blob;\n}\nasync function exportSingle",'strict comparison size');
  app=once(app,"function numberedPdfName(r,i){return displayRecordName(r,i)+'.pdf'}", "function numberedPdfName(r,i){const n=(r.name||'hoso').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toLowerCase().replace(/[^a-z0-9]/g,'')||'hoso';return mode==='cccd'?n+'.pdf':mode==='docs'?'gpkd '+n+'.pdf':displayRecordName(r,i)+'.pdf'}",'comparison names');
  app = once(app, '[[1.7,.78],[1.45,.7],[1.2,.6],[1,.52],[.85,.42]]',
    '[[1.7,.78],[1.45,.7],[1.2,.6],[1,.52],[.85,.42],[.72,.38],[.6,.34]]', 'quality ladder');
  // File names may carry a person's name: keep them out of the browser console.
  app = once(app, "console.error('Không tải được tệp:',file.name,error)", "console.error('Không tải được tệp:',error)", 'log 1');
  app = once(app, "console.error('Không đọc được PDF:',file.name,e)", "console.error('Không đọc được PDF:',e)", 'log 2');
  if (/https?:\/\//.test(app)) throw new Error('PDF nhanh: remote URL left in /pdf code');
  files['app.js'] = app;

  // 5. Page shell: title, prelude before /pdf code, add-on after it.
  const v = name => BASE + name + '?v=' + hash(name === 'prelude.js' || name === 'tp-addon.css' || name === 'opencv-addon.js' ? addon[name] : files[name]);
  html = html.replace(/(<script src=")(\/pdf\/[^"]+)("><\/script>)/g, (m, a, src, b) => a + v(src.slice(BASE.length)) + b);
  html = once(html, /<title>[^<]*<\/title>/, '<title>PDF nhanh | TP Office</title>', 'title');
  html = once(html, '<script src="' + v('jszip.js') + '"></script>',
    '<script src="' + v('prelude.js') + '"></script><script src="' + v('jszip.js') + '"></script>', 'prelude');
  html = once(html, '</head>', '<link rel="stylesheet" href="' + v('tp-addon.css') + '"></head>', 'head');
  html = once(html, '</body>', '<script src="' + v('inline-handlers.js') + '"></script>' +
    '<script type="module" src="' + v('opencv-addon.js') + '"></script></body>', 'body');
  if (/(?:src|href)="https?:\/\//.test(html)) throw new Error('PDF nhanh: remote resource left in page');
  files['index.html'] = html;
  Object.assign(files, embeddedPdfFiles(html, files, addon));
  if(publicRuntime){
   const publicApp=localizePublicPdfRuntime(files['app.js']);
   const publicAddon=localizePublicPdfRuntime(addon['opencv-addon.js']);
   files['index.html']=files['index.html']
     .replace(v('app.js'),BASE+'app.js?v='+hash(publicApp))
     .replace(v('opencv-addon.js'),BASE+'opencv-addon.js?v='+hash(publicAddon));
   files['app.js']=publicApp;
   files['opencv-addon.js']=publicAddon;
  }
  return files;
}

 // Build a real in-page component from the same transformed /pdf source.
 // The shadow root isolates DOM IDs/styles; the factory isolates all editing state.
 function embeddedPdfFiles(html,files,addon){
  const body=html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1];
  if(!body)throw Error('PDF nhanh: missing body');
  const markup=body.replace(/<script\b[\s\S]*?<\/script>/gi,'').trim();
  if(!markup.includes('id="profiles"')||!markup.includes('id="makePdfMode"')||/<iframe\b/i.test(markup))throw Error('PDF nhanh: unexpected embedded markup');
  const styles=[...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m=>m[1]).join('\n');
  const css=styles.replace(/\bbody(?=\s*\{)/g,':host')+'\n'+addon['tp-addon.css']+'\n:host{display:block;min-width:0}.wrap{max-width:none;margin:0;padding:0}.wrap>.panel:first-child{margin-top:0}.modes{grid-template-columns:repeat(3,minmax(0,1fr))}@media(max-width:600px){.modes{grid-template-columns:1fr}}';
  let app=once(files['app.js'],/const PUBLIC_PDF_SIGN='data:image\/png;base64,(?:[A-Za-z0-9+/=]|\\\n)+';let SIGN=PUBLIC_PDF_SIGN;/,'let SIGN=TP_NO_SIGN;','isolate member signature');
  app=once(app,"window.addEventListener('resize',scalePreview);","globalThis.addEventListener('resize',scalePreview,{signal:lifetime.signal});",'embedded resize');
  app=app.replaceAll('window.__dragImage','dragImage');
  app=once(app,'function downloadBlob(blob,name){','function downloadBlob(blob,name){if(disposed)return;','embedded download');
  let cv=addon['opencv-addon.js'];
  const imports=cv.match(/^import .+;$/gm)||[];
  if(imports.length!==3)throw Error('PDF nhanh: OpenCV imports changed');
  cv=cv.replace(/^import .+;\s*$/gm,'');
  cv=once(cv,'const $=id=>document.getElementById(id);','','embedded selector');
  cv=once(cv,'window.scanName=async function(r){','scanName=async function(r){','embedded scan hook');
  cv=cv.replaceAll('window.scanName(r)','scanName(r)');
  cv=once(cv,'const baseChange=window.changeImage,baseAdd=window.addRecord,baseRender=window.render;','const baseChange=changeImage,baseAdd=addRecord,baseRender=render;','embedded base hooks');
  for(const name of ['changeImage','addRecord','render'])cv=once(cv,'window.'+name+'=',''+name+'=','embedded hook '+name);
  cv=once(cv,/async function ownSignature\(\)\{[\s\S]*?\n\}\nasync function loadSignature\(\)\{/,'async function ownSignature(){return getSignature()}\nasync function loadSignature(){const revision=++signatureRevision;','embedded signature');
  cv=once(cv,'const blob=await ownSignature();','const blob=await ownSignature();if(disposed||revision!==signatureRevision)return;','embedded signature lifetime');
  cv=once(cv,"}catch(e){state.signText=(e?.message||'Không tải được chữ ký.')","}catch(e){if(disposed||revision!==signatureRevision)return;state.signText=(e?.message||'Không tải được chữ ký.')",'embedded signature errors');
  cv=once(cv,'window.tpReloadSignature=()=>loadSignature();','', 'embedded signature hook');
  cv=once(cv,/function banner\(\)\{[\s\S]*?\n\}/,"function banner(){const b=document.createElement('button');b.type='button';b.className='btn';b.textContent='Thêm chữ ký';b.addEventListener('click',openSignature);document.querySelector('main.wrap')?.prepend(b);}",'embedded signature shortcut');
  cv=once(cv,"const valid=()=>mode==='cccd'", "const valid=()=>!disposed&&mode==='cccd'",'embedded QR lifetime');
  cv=once(cv,'function use(){clearTimeout(idleTimer);','function use(){if(disposed)throw Error("PDF nhanh đã đóng.");clearTimeout(idleTimer);','embedded scanner lifetime');
  cv=once(cv,"if(e?.message!=='Đã hủy xuất PDF.')alert", "if(!disposed&&e?.message!=='Đã hủy xuất PDF.')alert",'embedded scanner alert');
  cv=once(cv,'async function apply(obj,img,prev,label){','async function apply(obj,img,prev,label){if(disposed)return;','embedded scan lifetime');
  cv=once(cv,'kind:kindNow(),scanner:sc});','kind:kindNow(),scanner:sc,signal:lifetime.signal});','embedded dialog lifetime');
  cv=once(cv,'function autoProcess(obj){','function autoProcess(obj){if(disposed)return null;','embedded auto lifetime');
  cv=once(cv,'render=function(){const out=baseRender.apply(this,arguments);','render=function(){if(disposed)return;const out=baseRender.apply(this,arguments);','embedded render lifetime');
  const inline=files['inline-handlers.js'].replaceAll('window.__tpInline','inlineHandlers').replace('inlineHandlers=[];','const inlineHandlers=[];');
  const module=imports.join('\n')+'\nimport "./tp-embedded-zip.js";\nexport function mountPdfNhanh(host,{getSignature,openSignature=()=>{}}){\n'+
   'const root=host.attachShadow({mode:"open"}),lifetime=new AbortController(),urls=new Set();let disposed=false,active=true,signatureRevision=0,dragImage=null;\n'+
   'const realDocument=globalThis.document,NativeURL=globalThis.URL;\n'+
   'const URL=class extends NativeURL{static createObjectURL(blob){const u=NativeURL.createObjectURL(blob);if(disposed)NativeURL.revokeObjectURL(u);else urls.add(u);return u}static revokeObjectURL(u){urls.delete(u);NativeURL.revokeObjectURL(u)}};\n'+
   'const document={getElementById:id=>root.getElementById(id),querySelectorAll:s=>root.querySelectorAll(s),querySelector:s=>root.querySelector(s),createElement:(...args)=>realDocument.createElement(...args),body:root,head:realDocument.head,addEventListener:(type,fn)=>realDocument.addEventListener(type,e=>{if(active&&!disposed)fn(e)},{signal:lifetime.signal})};\n'+
   'root.innerHTML='+JSON.stringify(markup)+';\nconst style=realDocument.createElement("link");style.rel="stylesheet";style.href="/tp/tp-embedded.css?v='+hash(css)+'";root.prepend(style);\n'+
   'const JSZip=globalThis.JSZip;\n'+addon['prelude.js']+'\n'+app+'\n'+inline+'\n'+cv+'\n'+
   'root.addEventListener("dragover",e=>{if(e.dataTransfer?.types?.includes("Files"))e.preventDefault()},{signal:lifetime.signal});\n'+
   'root.addEventListener("drop",e=>{if(e.dataTransfer?.files?.length)e.preventDefault()},{signal:lifetime.signal});\n'+
   'return {setActive(on){active=Boolean(on);if(active&&!disposed){scalePreview();void loadSignature()}else activePasteSlot=null},refreshSignature(){if(!disposed)return loadSignature()},dispose(){disposed=true;active=false;signatureRevision++;lifetime.abort();nameOcrLifetime.abort();clearTimeout(idleTimer);scanner?.close();scanner=null;previewFitObserver?.disconnect();records=[];for(const u of urls)NativeURL.revokeObjectURL(u);urls.clear();root.replaceChildren()}};\n}\n';
  return {'tp-embedded.mjs':module,'tp-embedded.css':css,'tp-embedded-zip.js':files['jszip.js']};
 }
