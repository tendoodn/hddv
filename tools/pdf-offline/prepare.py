#!/usr/bin/env python3
from pathlib import Path
import re
import sys
p=Path(sys.argv[1]); html=p.read_text(encoding="utf-8")
def replace(old,new):
 global html
 if old not in html: raise SystemExit("Missing: "+repr(old))
 html=html.replace(old,new)
replace("const PDFJS_CDN='./pdf.min.mjs';const PDFJS_WORKER='./pdf.worker.min.mjs'","const PDFJS_CDN='./pdfjs/pdf.min.js';const PDFJS_WORKER='./pdfjs/pdf.worker.min.js'")
replace("task=pdfjs.getDocument({data:await fileToUint8Array(file)});",
        "task=pdfjs.getDocument({data:await fileToUint8Array(file),cMapUrl:'./pdfjs/cmaps/',cMapPacked:true,standardFontDataUrl:'./pdfjs/standard_fonts/'});")
replace("workerPromise=lib.createWorker('vie+eng');", """workerPromise=lib.createWorker('vie+eng',1,{
 workerPath:new URL('./ocr/worker.min.js',document.baseURI).href,
 corePath:new URL('./ocr/core',document.baseURI).href,
 langPath:new URL('./ocr/lang',document.baseURI).href,
 workerBlobURL:false,gzip:true,cacheMethod:'none'
});""")
# The online shell has global device rules and footer scripts. The offline ZIP
# is self-contained; drop these external script references in packaged HTML.
html=re.sub(r'<script(?:\s+defer)?\s+src=["\x27](?:/mobile-rules-v126\.js|\.\./site-footer(?:-v124)?\.js|/web/mobile-display-r25\.js|/assets/content-protection-v1\.js)(?:\?[^"\x27]*)?["\x27]\s*></script>', '', html, flags=re.I)
html=html.replace("</head>",'<script src="./pdfjs/pdf.min.js"></script>\n<script src="./tesseract.min.js"></script>\n</head>',1)
html=html.replace("Không tải được OCR. Hãy kết nối Internet để đọc tên, hoặc nhập thủ công.","Không tải được thư viện OCR cục bộ. Hãy khởi chạy bằng start-linux.sh hoặc start-windows.bat.")
p.write_text(html,encoding="utf-8")
