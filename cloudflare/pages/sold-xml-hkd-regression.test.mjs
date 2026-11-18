// Regression: complete sold XML line accounting, without live GDT or Supabase.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../docs/web/report.js',import.meta.url),'utf8');
const HDDT={KINDS:{purchase:{label:'Mua vào'},sold:{label:'Bán ra'}},
 FORMS:{hddt:{label:'Hóa đơn'},mtt:{label:'Máy tính tiền'}},TTHAI:{1:'Hợp lệ'},TTXLY:{},
 originalLookup:()=>({name:'',link:'',code:''})};
const window={HDDT};
new Function('window','HDDT',source)(window,HDDT);
const template={form:'hddt',khmshdon:'1',khhdon:'C26XYZ',
 tdlap:'2026-11-15T03:00:00Z',tthai:1,ttxly:8,
 tgtcthue:100,tgtthue:10,tgtttbso:110,
 nbmst:'0101111111',nmmst:'0202222222',nbten:'Seller',nmten:'Buyer',dvtte:'VND',rates:[]};
const purchase={...template,key:'purchase:1',kind:'purchase',shdon:'1'};
const sale={...template,key:'sold:2',kind:'sold',shdon:'2'};
const detail=(name)=>({source:'xml',head:{},fees:[],
 lines:[{ten:name,sl:2,dvt:'cái',thtien:100,tthue:10,tsuat:'10%',tchat:'Hàng hóa, dịch vụ'}]});
const opts={withLines:true,withPdf:false,sheets:{risk:false,adjust:false,
 reduction:false,hdkd:true,seller:false,gtgt:false}};
const workbook=(items, map)=>window.Report.buildSheets(items,map,opts);
test('XML product lines appear in Chi tiết bán ra and BK-HDKD sales appendix',()=>{
 const sheets=workbook([purchase,sale],new Map([
  [purchase.key,detail('Hàng mua')],[sale.key,detail('Hàng bán')]]));
 const sold=sheets.find(s=>s.name==='Chi tiết bán ra');
 assert.ok(sold.rows.some(r=>r.includes('Hàng bán')));
 const hkd=sheets.find(s=>s.name==='Bảng kê HĐKD (01-2)');
 assert.ok(hkd.rows.some(r=>r.includes('Hàng bán')));
 assert.ok(hkd.rows.some(r=>JSON.stringify(r).includes('PHỤ LỤC BÁN RA')));
 assert.ok(!sheets.find(s=>s.name==='Chi tiết chưa đầy đủ'));
});
test('sold-only search still generates BK-HDKD appendix',()=>{
 const sheets=workbook([sale],new Map([[sale.key,detail('Chỉ bán')]]));
 assert.ok(sheets.find(s=>s.name==='Bảng kê HĐKD (01-2)').rows.some(r=>r.includes('Chỉ bán')));
});
test('missing sold XML remains visible on invoice list and audit sheet',()=>{
 const sheets=workbook([purchase,sale],new Map([[purchase.key,detail('Hàng mua')]]));
 assert.ok(sheets.find(s=>s.name==='Bán ra'));
 const pending=sheets.find(s=>s.name==='Chi tiết chưa đầy đủ');
 assert.ok(pending.rows.some(r=>r[0]==='Bán ra'&&r[1]==='Hóa đơn điện tử'&&r[3]==='2'));
});
test('zero-value sale with no item lines is not falsely counted as a failed XML',()=>{
 const zero={...sale,key:'sold:zero',shdon:'3',tgtcthue:0,tgtthue:0,tgtttbso:0};
 const sheets=workbook([zero],new Map([[zero.key,{source:'xml',head:{},lines:[],fees:[]}]]));
 assert.ok(!sheets.some(s=>s.name==='Chi tiết chưa đầy đủ'));
});
async function invoiceFixture(entries,payload) {
 const api=readFileSync(new URL('../../docs/web/hddt-api.js',import.meta.url),'utf8');
 const row={...sale,shdon:'000123'};
 const encode=(value)=>new TextEncoder().encode(JSON.stringify(value));
 const files=Object.fromEntries(Object.entries(entries).map(([name,value])=>[name,encode(value)]));
 let detailCalls=0,clock=1000000;
 class MockDate extends Date{static now(){return clock+=500}}
 const window={WebTaxState:{token:'synthetic-token'},WebTaxTransport:async url=>{
  if(url.includes('export-xml'))
   return new Response(new Uint8Array([80,75]),{headers:{'content-type':'application/zip'}});
  detailCalls++;
  return new Response(JSON.stringify(payload),{headers:{'content-type':'application/json'}});
 }};
 const env={window,Zip:{readZip:async()=>files},Date:MockDate,
  invoiceFromXml:raw=>JSON.parse(raw),
  crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000000'},
  setTimeout:callback=>{callback();return 1},setInterval:()=>1,clearInterval:()=>{}};
 // Supply parsed XML fixtures to exercise the production selection and fetch logic.
 const script=api.replace('function invoiceFromXml(xml)', 'function parseXmlDocument(xml)');
 const hddt=Function(...Object.keys(env),script+';return window.HDDT;')(...Object.values(env));
 const invoice=await hddt.fetchInvoice(row);
 return {invoice,files,detailCalls};
}
const expectedXml={shdon:'123',khhdon:'c26xyz',khmshdon:'01',nbmst:'0101111111'};

test('GDT parser selects the matched XML with item lines without crawling XML during search',async()=>{
 const {invoice,files,detailCalls}=await invoiceFixture({
  'invoice.xml':{head:{...expectedXml,nbmst:'0202222222'},lines:[{ten:'Sai MST'}]},
  'metadata.xml':{head:expectedXml,lines:[]},
  'items.xml':{head:expectedXml,lines:[{ten:'Đúng hóa đơn'}]},
 });
 assert.equal(invoice.xml,files['items.xml']);
 assert.equal(invoice.lines[0].ten,'Đúng hóa đơn');
 assert.equal(detailCalls,0);
 const web=readFileSync(new URL('../../docs/web/web.js',import.meta.url),'utf8');
 assert.doesNotMatch(web,/void loadDetails\(\[\.\.\.rows\],\{quiet:true\}\)/);
});

test('GDT discards XML with an incorrect invoice number, seller, series, or template',async()=>{
 for(const changes of [{shdon:'124'},{nbmst:'0202222222'},{khhdon:'C26BAD'},{khmshdon:'2'},{shdon:''}]){
  const {invoice,detailCalls}=await invoiceFixture({
   'invoice.xml':{head:{...expectedXml,...changes},lines:[{ten:'Sai hóa đơn'}]},
  },{hdhhdvu:[{ten:'Chi tiết CQT'}]});
  assert.equal(invoice.xml,undefined);
  assert.equal(invoice.lines[0].ten,'Chi tiết CQT');
  assert.equal(detailCalls,1);
 }
});

test('nonempty JSON metadata survives incomplete XML fallback',async()=>{
 const {invoice,detailCalls}=await invoiceFixture({
  'invoice.xml':{head:{...expectedXml,nmten:'',signatureTime:'',
    lookup:{code:'',link:'https://issuer.example/'}},lines:[]},
 },{nmten:'Buyer from JSON',nbmst:'0101111111',maTraCuu:'JSON-CODE',
    linkTraCuu:'https://json.example/',hdhhdvu:[{ten:'Chi tiết CQT'}]});
 assert.equal(invoice.head.nmten,'Buyer from JSON');
 assert.equal(invoice.head.nbmst,'0101111111');
 assert.equal(invoice.head.lookup.code,'JSON-CODE');
 assert.equal(invoice.head.lookup.link,'https://issuer.example/');
 assert.equal(invoice.lines[0].ten,'Chi tiết CQT');
 assert.equal(detailCalls,1);
});

test('MTT invoices missing XML are distinguished from HĐĐT in audit sheet',()=>{
 const mtt={...sale,key:'sold:mtt',form:'mtt',shdon:'99'};
 const sheets=workbook([mtt],new Map());
 const audit=sheets.find(s=>s.name==='Chi tiết chưa đầy đủ');
 assert.equal(audit.columns[1].header,'Hình thức');
 assert.ok(audit.rows.some(r=>r[0]==='Bán ra'&&r[1]==='Máy tính tiền'&&r[3]==='99'));
});

test('Nested MTT JSON detail array survives empty outer arrays and VAT variants',()=>{
 const api=readFileSync(new URL('../../docs/web/hddt-api.js',import.meta.url),'utf8');
 const start=api.indexOf('function linesFromDetail(');
 const end=api.indexOf('function xmlMatchesRow(',start);
 assert.ok(start>=0&&end>start,'Missing detail parser');
 const parse=Function('TCHAT','num','signed',
  'return ('+api.slice(start,end).trim()+')')(
   {1:'Hàng hóa, dịch vụ'},
   value=>value==null?0:Number(value),
   (kind,value)=>value
  );
 const nested={hdhhdvu:[],data:{ndhdon:{dshhdvu:[
  {thhdvu:'Hàng MTT từ JSON',dvt:'Cái',sl:2,
   dongia:100,thanhTien:200,tienThue:16,tsuat:0.08}
 ]}}};
 const got=parse(nested);
 assert.equal(got.length,1);
 assert.equal(got[0].ten,'Hàng MTT từ JSON');
 assert.equal(got[0].sl,2);
 assert.equal(got[0].thtien,200);
 assert.equal(got[0].tsuat,'8%');
 assert.equal(parse({hhdvu:[{ten:'Thuế số 8',tsuat:8}]} )[0].tsuat,'8%');
 assert.equal(parse({hhdvu:[{ten:'Không chịu thuế',tsuat:'KCT'}]})[0].tsuat,'KCT');
 assert.deepEqual(parse({hdhhdvu:[]}),[]);
});

test('Excel audit records HTTP status without exposing raw error messages',()=>{
 const errorMap=new Map([[sale.key,{error:'private server response text',errorStatus:429}]]);
 const sheets=workbook([sale],errorMap);
 const pending=sheets.find(s=>s.name==='Chi tiết chưa đầy đủ');
 assert.ok(pending);
 assert.ok(pending.rows.some(r=>r[8].includes('HTTP 429')));
 assert.ok(!JSON.stringify(pending.rows).includes('private server response text'));
});

test('Mocked GDT 404 XML falls back to nested MTT JSON with safe diagnostic status',async()=>{
 const api=readFileSync(new URL('../../docs/web/hddt-api.js',import.meta.url),'utf8');
 for(const [payload,expected] of [
  [{hdhhdvu:[],data:{ndhdon:{dshhdvu:[{thhdvu:'Mặt hàng thử MTT',sl:2,thanhTien:300000,tsuat:0.08}]}}},1],
  [{hdhhdvu:[],data:{ndhdon:{dshhdvu:[]}}},0]
 ]){
  let clock=1000000,requests=0;
  class MockDate extends Date{static now(){return clock+=500}}
  const window={
   WebTaxState:{token:'synthetic-token'},
   WebTaxTransport:async url=>{
    requests++;
    return url.includes('export-xml')?
     {ok:false,status:404,headers:{get:()=>''},text:async()=>JSON.stringify({message:'No XML'})}:
     {ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>payload};
   }
  };
  const env={window,document:{currentScript:{src:'https://example.invalid/web/hddt-api.js'}},
   location:{href:'https://example.invalid/'},URL,URLSearchParams,AbortController,Date:MockDate,
   crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000000'},
   setTimeout:callback=>{callback();return 1},setInterval:()=>1,clearInterval:()=>{}};
  const HDDT=Function(...Object.keys(env),api+';return window.HDDT;')(...Object.values(env));
  const row={form:'mtt',kind:'sold',khmshdon:'2',khhdon:'C26MTT',
   shdon:'15',nbmst:'0100000000',ttxly:8};
  const result=await HDDT.fetchInvoice(row,()=>false);
  assert.equal(result.lines.length,expected);
  assert.equal(requests,2);
  assert.equal(result.diagnostics.xml,'HTTP_404');
  assert.equal(result.diagnostics.detail,expected?'lines':'empty_lines');
 }
});
