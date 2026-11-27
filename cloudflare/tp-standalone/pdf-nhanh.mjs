// "PDF nhanh" for TP Office: built from docs/pdf/index.html on every build, so the
// TP tab inherits every /pdf feature automatically. The transform only adapts the
// page to TP's CSP (no inline script, no CDN, no eval) and adds the OpenCV add-on.
// Every anchor must match exactly once; a changed /pdf fails the build loudly.
import {createHash} from 'node:crypto';

const BASE = '/tp/pdf-nhanh/';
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

export function transformPdfPage(html, addon) {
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

  // 4. The /pdf application: same code, local libraries, member signature, 600 KB budget.
  let app = files['app.js'];
  app = once(app, "const PDFLIB_URL='https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';",
    "const PDFLIB_URL='/tp/vendor/pdf-lib-1.17.1/pdf-lib.min.js';", 'pdf-lib');
  app = once(app, "const PDFJS_CDN='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.min.mjs';",
    "const PDFJS_CDN='/tp/vendor/pdfjs-4.6.82/pdf.mjs';", 'pdf.js');
  app = once(app, "const PDFJS_WORKER='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.worker.min.mjs';",
    "const PDFJS_WORKER='/tp/vendor/pdfjs-4.6.82/pdf.worker.mjs';", 'pdf.js worker');
  app = once(app, ' const lib=mod?.default||mod;', ' const lib=tpSafePdfjs(mod?.default||mod);', 'pdf.js eval-free');
  app = once(app, /const SIGN='data:image\/png;base64,[A-Za-z0-9+/=]+';/, 'let SIGN=TP_NO_SIGN;', 'signature');
  app = once(app, "  el.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';",
    "  throw Error('PDF nhanh đọc tên từ mã QR bằng OpenCV.');", 'OCR');
  app = once(app, 'if(blob.size<=1000000)break;', 'if(blob.size<=TP_PDF_BUDGET)break;', 'size budget');
  app = once(app, '[[1.7,.78],[1.45,.7],[1.2,.6],[1,.52],[.85,.42]]',
    '[[1.7,.78],[1.45,.7],[1.2,.6],[1,.52],[.85,.42],[.72,.38],[.6,.34]]', 'quality ladder');
  // File names may carry a person's name: keep them out of the browser console.
  app = once(app, "console.error('Không tải được tệp:',file.name,error)", "console.error('Không tải được tệp:',error)", 'log 1');
  app = once(app, "console.error('Không đọc được PDF:',file.name,e)", "console.error('Không đọc được PDF:',e)", 'log 2');
  if (/https?:\/\//.test(app)) throw new Error('PDF nhanh: remote URL left in /pdf code');
  files['app.js'] = app;

  // 5. Page shell: title, prelude before /pdf code, add-on after it.
  const v = name => BASE + name + '?v=' + hash(name === 'prelude.js' || name === 'tp-addon.css' || name === 'opencv-addon.js' ? addon[name] : files[name]);
  html = html.replace(/(<script src=")(\/tp\/pdf-nhanh\/[^"]+)("><\/script>)/g, (m, a, src, b) => a + v(src.slice(BASE.length)) + b);
  html = once(html, /<title>[^<]*<\/title>/, '<title>PDF nhanh | TP Office</title>', 'title');
  html = once(html, '<script src="' + v('jszip.js') + '"></script>',
    '<script src="' + v('prelude.js') + '"></script><script src="' + v('jszip.js') + '"></script>', 'prelude');
  html = once(html, '</head>', '<link rel="stylesheet" href="' + v('tp-addon.css') + '"></head>', 'head');
  html = once(html, '</body>', '<script src="' + v('inline-handlers.js') + '"></script>' +
    '<script type="module" src="' + v('opencv-addon.js') + '"></script></body>', 'body');
  if (/(?:src|href)="https?:\/\//.test(html)) throw new Error('PDF nhanh: remote resource left in page');
  files['index.html'] = html;
  return files;
}
