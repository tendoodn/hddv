#!/usr/bin/env python3
"""Local synthetic regression for shared-runtime staging; no external requests."""
import argparse, base64, importlib.util, json, re, shutil, tempfile
from pathlib import Path
import fitz
from playwright.sync_api import sync_playwright
from openpyxl import load_workbook
from io import BytesIO

P=argparse.ArgumentParser(description=__doc__)
P.add_argument('--web-root',type=Path,required=True)
P.add_argument('--addon-root',type=Path,required=True)
args=P.parse_args()
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('sync_addon',HERE/'sync-addon.py');sync=importlib.util.module_from_spec(spec);spec.loader.exec_module(sync)
W=args.web_root.resolve(); A=args.addon_root.resolve()
lock=json.loads((HERE/'manifest.json').read_text())

# Use only invented test invoices. Include explicit XML tax value (not inferred),
# seller SignedInfo, leading zeros, fees, a second product, and a receipt.
def invoice(form='1',series='C26TAA',kind='purchase'):
    seller='0000000001' if kind=='purchase' else '0000000002'
    buyer='0000000002' if kind=='purchase' else '0000000001'
    goods=''.join(f'<HHDVu><STT>{i}</STT><TChat>1</TChat><MHHDVu>00SKU{i}</MHHDVu><THHDVu>Hàng mẫu {i}</THHDVu><DVTinh>Cái</DVTinh><SLuong>1</SLuong><DGia>1000</DGia><ThTien>1000</ThTien><TSuat>8%</TSuat><TThue>{80+i}</TThue></HHDVu>' for i in [1,2])
    return f'<HDon><DLHDon><TTChung><KHMSHDon>{form}</KHMSHDon><KHHDon>{series}</KHHDon><SHDon>00000007</SHDon><NLap>2026-11-29</NLap><DVTTe>VND</DVTTe><TGia>1</TGia><HTTToan>TM</HTTToan></TTChung><NDHDon><NBan><Ten>ĐƠN VỊ THỬ NGHIỆM</Ten><MST>{seller}</MST><DChi>Địa chỉ mẫu</DChi></NBan><NMua><Ten>KHÁCH THỬ NGHIỆM</Ten><MST>{buyer}</MST></NMua><DSHHDVu>{goods}</DSHHDVu><TToan><TgTCThue>2000</TgTCThue><TTCKTMai>0</TTCKTMai><TgTThue>163</TgTThue><TgTTTBSo>2163</TgTTTBSo><TgTTTBChu>Hai nghìn một trăm sáu mươi ba đồng</TgTTTBChu></TToan></NDHDon></DLHDon><DSCKS><NBan><Signature><SignedInfo><Reference URI="#fixture"><DigestValue>TEST</DigestValue></Reference></SignedInfo><X509SubjectName>CN=ĐƠN VỊ THỬ NGHIỆM</X509SubjectName><SigningTime>2026-11-29T10:15:00</SigningTime></Signature></NBan></DSCKS></HDon>'
def namespaced(xml):
    return re.sub(r'<(/?)([A-Za-z][A-Za-z0-9]*)(?=[\s>/])',r'<\1inv:\2',xml).replace('<inv:HDon>','<inv:HDon xmlns:inv="urn:autotax:synthetic">',1)
RECEIPT='<BLai><DLBLai><TTChung><KHSCTu>EBL01</KHSCTu><KHCTu>26T</KHCTu><SCTu>00000001</SCTu><NLap>2026-11-29</NLap><TLCTu>Biên lai thu phí, lệ phí không có mệnh giá</TLCTu><DVTTe>VND</DVTTe><HTTToan>Chuyển khoản</HTTToan></TTChung><NDBLai><TCTPhi><TTCThu>ĐƠN VỊ THỬ NGHIỆM</TTCThu><MST>0000000001</MST><DChi>Địa chỉ mẫu</DChi></TCTPhi><TCNBLai><TNNop>Người nộp thử nghiệm</TNNop></TCNBLai><DSTPhi><TPhi><TLPhi>Lệ phí mẫu</TLPhi><TPhi>16000</TPhi></TPhi></DSTPhi><TToan><STien>16000</STien><STBChu>Mười sáu nghìn đồng</STBChu></TToan></NDBLai></DLBLai><DSCKS><TCTPhi><Signature><X509SubjectName>CN=ĐƠN VỊ THU MẪU</X509SubjectName><SigningTime>2026-11-29T10:15:00</SigningTime></Signature></TCTPhi></DSCKS></BLai>'

with tempfile.TemporaryDirectory(prefix='autotax-shared-test-') as temp:
    out=Path(temp)/'out';sync.generate(W,A,out)
    again=Path(temp)/'again';sync.generate(W,A,again)
    for path,h in lock['generated'].items():
        assert (out/path).read_bytes()==(again/path).read_bytes()
        assert sync.blob((out/path).read_bytes())==h
    print('10/10 deterministic generated files and Git blob locks PASS',flush=True)
    try:sync.generate(W,A,out)
    except ValueError as e:assert 'new directory' in str(e)
    else:raise AssertionError('overwrote output')
    bad=Path(temp)/'bad-web';bad.mkdir()
    for path in lock['web']:
        dest=bad/path;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(W/path,dest)
    with (bad/'docs/web/report.js').open('ab') as f:f.write(b'\n// unreviewed')
    try:sync.generate(bad,A,Path(temp)/'badout')
    except ValueError as e:assert 'Unreviewed source' in str(e)
    else:raise AssertionError('accepted tampered source')
    assert not (Path(temp)/'badout').exists()
    print('2/2 reject overwrite and unreviewed source PASS',flush=True)
    assert (out/'official/web/pdf.js').read_bytes()==(A/'official/web/pdf.js').read_bytes()
    for path in lock['copies']:assert (out/path).read_bytes()==(A/path).read_bytes()
    start,end=lock['xml_boundaries']
    a=sync.parser_parts((A/'official/web/hddt-api.js').read_text(),start,end)
    c=sync.parser_parts((out/'official/web/hddt-api.js').read_text(),start,end)
    w=sync.parser_parts((W/'docs/web/hddt-api.js').read_text(),start,end)
    assert c[0]==a[0] and c[2]==a[2] and c[1]==w[1]
    print('PDF and transport unchanged; XML parser equals Web PASS',flush=True)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True,args=['--no-sandbox'])
        page=browser.new_page();page.set_content('<html></html>')
        fonts={f'web/fonts/pdf-{n}.ttf':base64.b64encode((A/f'official/web/fonts/pdf-{n}.ttf').read_bytes()).decode() for n in ['regular','bold','italic']};fonts.update({'/'+k:v for k,v in list(fonts.items())})
        page.evaluate('''fonts=>{window.chrome={runtime:{getURL:p=>p}};window.fetch=async p=>{if(!(p in fonts))throw Error('Unexpected network '+p);return new Response(Uint8Array.from(atob(fonts[p]),c=>c.charCodeAt(0)))}}''',fonts)
        page.add_script_tag(path=str(out/'official/web/zip.js'));page.add_script_tag(path=str(out/'official/web/xlsx.js'))
        for path,name in [(W/'docs/web/hddt-api.js','WebApi'),(A/'official/web/hddt-api.js','OldApi'),(out/'official/web/hddt-api.js','NewApi')]:
            page.add_script_tag(content=path.read_text().replace('window.HDDT = {','window.HDDT = {xmlMatchesRow,',1));page.evaluate(f'window.{name}=HDDT')
        for xml in [invoice(),invoice('2','C26TAA','sold'),RECEIPT]:
            v=page.evaluate('''xml=>{const a=NewApi.invoiceFromXml(xml),b=WebApi.invoiceFromXml(xml),old=OldApi.invoiceFromXml(xml);const clean=x=>{delete x.head.signatureXml;for(const l of x.lines){delete l.tthue;delete l.tthueTinh}return x};return {same:JSON.stringify(a)===JSON.stringify(b),unchanged:JSON.stringify(clean(structuredClone(a)))===JSON.stringify(clean(old)),sig:a.head.signatureXml||'',receipt:a.head.receipt||false}}''',xml)
            assert v['same'] and v['unchanged'],v
            if not v['receipt']:assert 'DigestValue' in v['sig']
        print('3/3 XML normal purchase/sale/receipt parity, other fields unchanged except added SignedInfo and corrected tax metadata PASS',flush=True)
        # Explicit zero is not missing, and mismatched parent totals remain independent.
        mixed=invoice().replace('<TThue>81</TThue>','<TThue>0</TThue>').replace('<TgTThue>163</TgTThue>','<TgTThue>99</TgTThue>')
        missing=mixed.replace('<TThue>0</TThue>','')
        extra_zero=mixed.replace('<TThue>0</TThue>','<TTKhac><TTin><TTruong>VATAmount</TTruong><DLieu>0</DLieu></TTin></TTKhac>')
        for xml,expected,estimated in [(mixed,0,False),(namespaced(mixed),0,False),(missing,80,True),(extra_zero,0,False)]:
            v=page.evaluate('''xml=>{const a=NewApi.invoiceFromXml(xml),b=WebApi.invoiceFromXml(xml);return {same:JSON.stringify(a)===JSON.stringify(b),parent:a.head.tgtthue,child:a.lines[0].tthue,child2:a.lines[1].tthue,estimated:a.lines[0].tthueTinh,estimated2:a.lines[1].tthueTinh}}''',xml)
            assert v==dict(same=True,parent=99,child=expected,child2=82,estimated=estimated,estimated2=False),v
        print('4/4 explicit zero, missing estimate flag, namespace, independent parent/child totals PASS',flush=True)
        # Same current report core, same original data and options; compare exact XLSX bytes.
        for path,name in [(W/'docs/web/report.js','WebReport'),(out/'official/web/report.js','NewReport')]:
            page.add_script_tag(path=str(path));page.evaluate(f'window.{name}=Report')
        result=page.evaluate('''xs=>{window.HDDT=NewApi;const rows=[],details=new Map();for(const [i,kind] of ['purchase','sold'].entries()){const d=NewApi.invoiceFromXml(xs[i]);const r={...d.head,key:'row'+i,kind,form:'hddt',khmshdon:'1',khhdon:'C26TAA',shdon:'00000007',tdlap:'2026-11-29',tthai:2,ttxly:5,tgtphi:0,dvtte:'VND',tgia:1,rates:[],goc:''};rows.push(r);details.set(r.key,{...d,source:'xml'})}const opts={withLines:true,sheets:{list:true,hdkd:false,gtgt:false,risk:false,seller:false,adjust:false,reduction:false},tuNgay:'01/11/2026',denNgay:'30/11/2026',kinds:['purchase','sold']};const run=(api,full)=>{const sheets=api.buildSheets(rows,details,opts);api.projectDetailColumns(sheets,null,{full});return Array.from(Xlsx.buildXlsx(sheets))};return {a:run(NewReport,false),w:run(WebReport,false),af:run(NewReport,true),wf:run(WebReport,true),gtgt:NewReport.buildSheets(rows,details,{...opts,sheets:{...opts.sheets,gtgt:true}}).map(s=>s.name)}}''',[invoice(),namespaced(invoice('1','C26TAA','sold'))])
        for name,a,b,cols in [('default',result['a'],result['w'],46),('full',result['af'],result['wf'],62)]:
            assert a==b,name; wb=load_workbook(BytesIO(bytes(a)));assert wb['Mua vào'].max_column==42 and wb['Bán ra'].max_column==42
            for sheet in ['Chi tiết mua vào','Chi tiết bán ra']:
                ws=wb[sheet];assert ws.max_column==cols and ws.max_row==3,(sheet,ws.max_column,ws.max_row)
                headers=[c.value for c in ws[1]];total=headers.index('Tổng thanh toán')+1;tax=headers.index('Tiền thuế GTGT')+1
                assert ws.cell(2,total).value==2163 and ws.cell(3,total).value in (None,'')
                assert ws.cell(2,tax).value==81 and ws.cell(3,tax).value==82,(sheet,ws.cell(2,tax).value,ws.cell(3,tax).value)
                assert ws.freeze_panes=='A2'
                assert ws.cell(2,headers.index('Mã hàng hóa')+1).value=='00SKU1'
            print(name,f'42/{cols}-column actual XLSX byte parity, raw tax, SKU, first-row totals PASS',flush=True)
        zero_result=page.evaluate('''xml=>{const d=NewApi.invoiceFromXml(xml),r={...d.head,key:'zero',kind:'purchase',form:'hddt',tthai:2,ttxly:5,rates:[]};const details=new Map([[r.key,{...d,source:'xml'}]]);const opts={withLines:true,sheets:{list:true,hdkd:false,gtgt:false,risk:false,seller:false,adjust:false,reduction:false},kinds:['purchase']};return [WebReport,NewReport].map(api=>{const sheets=api.buildSheets([r],details,opts);api.projectDetailColumns(sheets,null,{full:true});return Array.from(Xlsx.buildXlsx(sheets))})}''',mixed)
        assert zero_result[0]==zero_result[1]
        ws=load_workbook(BytesIO(bytes(zero_result[0])))['Chi tiết mua vào'];headers=[c.value for c in ws[1]]
        child=headers.index('Tiền thuế GTGT')+1;parent=headers.index('Tổng tiền thuế')+1
        assert ws.cell(2,child).value==0 and ws.cell(3,child).value==82
        assert ws.cell(2,parent).value==99 and ws.cell(3,parent).value in ('',None)
        print('Excel explicit zero and discrepant parent total preserved independently PASS',flush=True)
        assert any('01GTGT' in s for s in result['gtgt']),result['gtgt']
        print('Add-on explicit GTGT option retained PASS',flush=True)
        for path,name in [(W/'docs/web/pdf.js','WebPdf'),(out/'official/web/pdf.js','NewPdf')]:
            page.add_script_tag(path=str(path));page.evaluate(f'window.{name}=Pdf')
        fixtures=[invoice(m,k) for m,k in [('1','C26TAA'),('2','C26TAA'),('6','C26BAA'),('6','C26NAA'),('5','C26HAA'),('5','C26GAA'),('1','C26MAA'),('2','C26MAA')]]+[RECEIPT]
        for xml in fixtures:
            v=page.evaluate('''async xml=>{const inv={source:'xml',xml:new TextEncoder().encode(xml),head:{},lines:[]};return {a:Array.from(await NewPdf.buildInvoicePdf({},inv,{referenceLayout:true})),b:Array.from(await WebPdf.buildInvoicePdf({},inv,{}))}}''',xml)
            assert v['a']==v['b'];d=fitz.open(stream=bytes(v['a']),filetype='pdf');assert len(d)>0
            spans=[s for pg in d for bl in pg.get_text('dict')['blocks'] for ln in bl.get('lines',[]) for s in ln['spans']];assert any(s['color']==0xff0000 and 'không phải bản PDF gốc' in s['text'] for s in spans)
        print('9/9 approved PDF layouts exact Web/Add-on bytes and red warning PASS',flush=True)
        browser.close()
