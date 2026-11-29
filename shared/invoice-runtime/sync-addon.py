#!/usr/bin/env python3
"""Local-only staging of invoice runtime files from the hddv source of truth.
Does not modify either checkout, build packages, call networks, or deploy.
Exact git blob locks are intentional: a source change must be reviewed, not
silently propagated to an installed Add-on.
"""
import argparse, hashlib, json
from pathlib import Path

HERE = Path(__file__).resolve().parent

def blob(data):
    return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()

def checked(root, path, expected):
    data=(root/path).read_bytes()
    if blob(data)!=expected:
        raise ValueError(f'Unreviewed source {path}: {blob(data)} != {expected}')
    return data

def once(text, old, new):
    if text.count(old)!=1:
        raise ValueError('Adapter anchor missing or ambiguous: '+old[:100])
    return text.replace(old,new,1)

def parser_parts(text, start, end):
    if text.count(start)!=1 or text.count(end)!=1:
        raise ValueError('XML parser boundary changed')
    a=text.index(start); b=text.index(end,a)
    return text[:a],text[a:b],text[b:]

def generate(web, addon, output):
    lock=json.loads((HERE/'manifest.json').read_text(encoding='utf-8'))
    src={p:checked(web,p,h) for p,h in lock['web'].items()}
    base={p:checked(addon,p,h) for p,h in lock['addon'].items()}
    files={dst:src[path] for dst,path in lock['copies'].items()}
    # PDF rendering source stays in hddv. Retain the known Add-on-specific
    # font loader, opt-in default and legacy layout behavior until explicitly
    # approved for a layout migration. No issuer/PDF selection code here.
    pdf=src['docs/web/pdf.js'].decode('utf-8')
    for change in reversed(lock['pdf_adapter']):
        a,b=change['start'],change['end']
        if not (0<=a<=b<=len(pdf)) or hashlib.sha256(pdf[a:b].encode()).hexdigest()!=change['old_sha256']:
            raise ValueError('PDF compatibility range differs; review the overlay')
        pdf=pdf[:a]+change['addon']+pdf[b:]
    files['official/web/pdf.js']=pdf.encode('utf-8')
    # Use newest Web report and retain Add-on's explicit GTGT option so its
    # existing checkbox remains functional. No Tendoo VAT rule is touched.
    report=src['docs/web/report.js'].decode('utf-8')
    report=once(report, '...opts.sheets, gtgt: false };', '...opts.sheets };')
    report=once(report, '    // User-facing 01/GTGT reference sheet is deliberately omitted.',
        '    // Add-on compatibility: honor the existing explicit optional report.\n    if (want.gtgt) { const s = gtgtSheet(rows, details, opts); if (s.skip) sheets.notes.push(s.skip); else sheets.push(s); }')
    files['official/web/report.js']=report.encode('utf-8')
    # Share only XML/JSON decoding and normalization. Retain the Add-on's
    # authorization, request, retry, gateway, cache and archive logic.
    w=src['docs/web/hddt-api.js'].decode('utf-8'); a=base['official/web/hddt-api.js'].decode('utf-8')
    start,end=lock['xml_boundaries']
    pre,_,post=parser_parts(a,start,end)
    _,core,_=parser_parts(w,start,end)
    files['official/web/hddt-api.js']=(pre+core+post).encode('utf-8')
    if output.exists():
        raise ValueError('Output must be a new directory; never overwrite a checkout')
    for path,data in files.items():
        if blob(data)!=lock['generated'][path]:
            raise ValueError('Generated hash differs: '+path)
    output.mkdir(parents=True)
    for path,data in files.items():
        dest=output/path; dest.parent.mkdir(parents=True,exist_ok=True); dest.write_bytes(data)
    print(json.dumps({p:blob(b) for p,b in files.items()},indent=2))

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--web-root',type=Path,required=True)
    p.add_argument('--addon-root',type=Path,required=True)
    p.add_argument('--output',type=Path,required=True)
    args=p.parse_args()
    generate(args.web_root.resolve(),args.addon_root.resolve(),args.output.resolve())
