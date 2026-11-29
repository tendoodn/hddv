#!/usr/bin/env python3
"""XML-only regression on actual pinned Web and generated Add-on parsers.
Uses synthetic fixtures, no network, no PDF renderer, no application writes.
Optional private XML input is read locally; content never printed or committed.
"""
import argparse, hashlib, re, shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--web-root',type=Path,required=True)
p.add_argument('--addon-root',type=Path,required=True)
p.add_argument('--private-xml',type=Path,action='append',default=[])
a=p.parse_args()
ITEM='<HHDVu><STT>{i}</STT><TChat>1</TChat><MHHDVu>00SKU{i}</MHHDVu><THHDVu>Café {i}</THHDVu><SLuong>1</SLuong><DGia>1000</DGia><ThTien>1000</ThTien><TSuat>8%</TSuat><TThue>{tax}</TThue></HHDVu>'
xml='<HDon><DLHDon Id="synthetic-id"><TTChung><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon><SHDon>00000007</SHDon><NLap>2026-11-29</NLap><DVTTe>VND</DVTTe></TTChung><NDHDon><NBan><MST>0000000001</MST><Ten>Café</Ten></NBan><NMua><MST>0000000002</MST></NMua><DSHHDVu>'+ITEM.format(i=1,tax=0)+ITEM.format(i=2,tax=82)+'</DSHHDVu><TToan><TgTCThue>2000</TgTCThue><TgTThue>99</TgTThue><TgTTTBSo>2099</TgTTTBSo></TToan></NDHDon></DLHDon></HDon>'
# Different prefixes for the same namespace/local element name must not
# restart item numbering. Keep the qualified names in the flattened paths.
mixed=xml.replace('<HDon>','<HDon xmlns:a="urn:fixture" xmlns:b="urn:fixture">',1).replace(ITEM.format(i=1,tax=0),ITEM.format(i=1,tax=0).replace('<HHDVu>','<a:HHDVu>').replace('</HHDVu>','</a:HHDVu>')).replace(ITEM.format(i=2,tax=82),ITEM.format(i=2,tax=82).replace('<HHDVu>','<b:HHDVu>').replace('</HHDVu>','</b:HHDVu>'))
long=xml.replace('</TTChung>','<TTKhac><TTin><TTruong>Test</TTruong><DLieu>'+('A'*32760)+'B</DLieu></TTin><TTin><TTruong>Empty</TTruong><DLieu/></TTin></TTKhac></TTChung>')
fixtures=[]
for label,enc,bom in [('utf8','utf-8',b''),('utf8-bom','utf-8',b'\xef\xbb\xbf'),('utf16le-bom','utf-16le',b'\xff\xfe'),('utf16be-bom','utf-16be',b'\xfe\xff'),('utf16le-no-bom','utf-16le',b''),('utf16be-no-bom','utf-16be',b''),('latin1','iso-8859-1',b'')]:
    fixtures.append((label,bom+('<?xml version="1.0" encoding="'+enc+'"?>'+xml).encode(enc)))
fixtures += [('utf16le-no-decl',xml.encode('utf-16le')),('utf16be-no-decl',xml.encode('utf-16be')),('utf16le-leading-space',(' \n'+xml).encode('utf-16le')),('utf16be-leading-space',(' \n'+xml).encode('utf-16be'))]
fail=[]; checks=0

def check(label,ok):
    global checks
    checks+=1
    if not ok:fail.append(label)
    print(('PASS ' if ok else 'FAIL ')+label,flush=True)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
    page=browser.new_page();page.set_content('<html></html>')
    page.evaluate('''()=>{window.fetch=()=>{throw Error('Network prohibited in XML test')}}''')
    for name,path in [('web',a.web_root/'docs/web/hddt-api.js'),('addon',a.addon_root/'official/web/hddt-api.js')]:
        # Expose internal routines for testing without changing actual source.
        source=path.read_text();assert source.count('window.HDDT = {')==1
        page.add_script_tag(content=source.replace('window.HDDT = {','window.HDDT = {decodeXmlBytes,xmlMatchesRow,',1))
        page.evaluate(f'window.{name}Api=HDDT')
    for label,data in fixtures:
        result=page.evaluate('''bytes=>{const out={};for(const n of ['web','addon']){const api=window[n+'Api'];const input=Uint8Array.from(bytes),before=Array.from(input);try{const parsed=api.invoiceFromXml(api.decodeXmlBytes(input));out[n]={parsed,unchanged:before.every((b,i)=>b===input[i])}}catch(e){out[n]={error:true}}}return out}''',list(data))
        w=result['web'];d=result['addon'];check(label,'parsed' in w and w==d and w['unchanged'] and w['parsed']['head']['nbten']=='Café' and w['parsed']['head']['tgtthue']==99 and [x['tthue'] for x in w['parsed']['lines']]==[0,82])
    for label,x in [('normal',xml),('mixed namespace',mixed)]:
        result=page.evaluate('''xml=>{const a=webApi.invoiceFromXml(xml),b=addonApi.invoiceFromXml(xml);return {same:JSON.stringify(a)===JSON.stringify(b),lines:a.lines,head:a.head,paths:Object.entries(a.xmlFields).filter(([p])=>/HHDVu\\[\\d+\\].*TThue\\[1\\]$/.test(p)).map(([p,v])=>[p.match(/(?:^|\\/)\\s*(?:[\\w.-]+:)?HHDVu\\[(\\d+)\\]/)[1],v])}}''',x)
        check(label+' child index and exact parent',result['same'] and result['paths']==[['1','0'],['2','82']] and result['head']['tgtthue']==99 and [l['tthue'] for l in result['lines']]==[0,82])
    result=page.evaluate('''xml=>{const a=webApi.invoiceFromXml(xml),b=addonApi.invoiceFromXml(xml);const f=a.xmlFields;const k=Object.keys(f).find(p=>p.endsWith('TTin[1] / DLieu[1]'));return {same:JSON.stringify(a)===JSON.stringify(b),long:f[k]?.length,tail:f[k+' / Phần 2'],empty:Object.entries(f).some(([p,v])=>p.endsWith('TTin[2] / DLieu[1]')&&v===''),id:Object.entries(f).some(([p,v])=>p.endsWith('@Id')&&v==='synthetic-id')}}''',long)
    check('full paths, long leaf, empty leaf and attribute',result==dict(same=True,long=32760,tail='B',empty=True,id=True))
    result=page.evaluate('''xml=>{const a=webApi.invoiceFromXml(xml).head,row={khmshdon:'1',khhdon:'C26TAA',shdon:'7',nbmst:'0000000001',nmmst:'0000000002'};return ['web','addon'].map(n=>{const api=window[n+'Api'];return [api.xmlMatchesRow(a,row),...['khmshdon','khhdon','shdon','nbmst'].map(k=>!api.xmlMatchesRow(a,{...row,[k]:'9999999999'}))]})}''',xml)
    check('existing four-field invoice identity and leading zeros',all(all(v) for v in result))
    result=page.evaluate('''()=>['web','addon'].map(n=>{try{window[n+'Api'].invoiceFromXml('<HDon><broken></HDon>');return false}catch{return true}})''')
    check('malformed XML rejected',all(result))
    for i,path in enumerate(a.private_xml,1):
        raw=path.read_bytes();digest=hashlib.sha256(raw).hexdigest()
        result=page.evaluate('''bytes=>{const w=webApi.invoiceFromXml(webApi.decodeXmlBytes(Uint8Array.from(bytes))),a=addonApi.invoiceFromXml(addonApi.decodeXmlBytes(Uint8Array.from(bytes)));return {same:JSON.stringify(w)===JSON.stringify(a),identified:Boolean(w.head.shdon&&w.head.nbmst),lines:w.lines.length}}''',list(raw))
        check('private input '+str(i)+' parity, identity, nonempty lines, unchanged disk bytes',result['same'] and result['identified'] and result['lines']>0 and hashlib.sha256(path.read_bytes()).hexdigest()==digest)
    browser.close()
print(f'{checks-len(fail)}/{checks} PASS, {len(fail)} FAIL')
if fail:raise SystemExit(1)
