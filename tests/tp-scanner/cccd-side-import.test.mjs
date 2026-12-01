import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const text=readFileSync(new URL('../../docs/tp/cccd-name-ocr.js',import.meta.url),'utf8');
const {cccdSideFromText,selectCccdCandidate}=await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'));
for(const [name,s,expected] of [
 ['front legacy','CĂN CƯỚC CÔNG DÂN\nHọ và tên\nNgày sinh','front'],
 ['front current','THẺ CĂN CƯỚC\nHọ, chữ đệm và tên','front'],
 ['front English','IDENTITY CARD\nFULL NAME','front'],
 ['back issue','Ngày, tháng, năm cấp\nĐặc điểm nhận dạng','back'],
 ['back MRZ','IDVNM12345678901234567890123','back'],
 ['back English','Date of issue','back'],
 ['both sides','THẺ CĂN CƯỚC\nNgày cấp','unknown'],
 ['QR alone','123456789012|NGUYEN VAN A','unknown'],
 ['blank','','unknown']
])test(name,()=>assert.equal(cccdSideFromText(s),expected));
test('per-slot adapter retains the old OpenCV path in public PDF and TP',()=>{
 const html=readFileSync(new URL('../../docs/pdf/index.html',import.meta.url),'utf8');
 const addon=readFileSync(new URL('../../docs/pdf/opencv-addon.js',import.meta.url),'utf8');
 const comparison=readFileSync(new URL('../../docs/tp/comparison.js',import.meta.url),'utf8');
 const docs=readFileSync(new URL('../../docs/tp/documents.js',import.meta.url),'utf8');
 const mysign=readFileSync(new URL('../../docs/tp/mysign.js',import.meta.url),'utf8');
 assert.ok(html.includes("mode==='cccd'?'image/*,application/pdf,.pdf':'image/*'"));
 assert.ok(addon.includes('await baseChange(r,i,selected);autoProcess(r.images[i])'));
 assert.ok(addon.includes('r.images[i]===previous'));
 assert.ok(comparison.includes('if(!multiple&&!pdf)return file'));
 assert.ok(comparison.includes('scanner.detectCards'));
 assert.ok(comparison.includes('originalQr?.decoded&&(!result.qr?.decoded||result.qr.hash!==originalQr.hash)'));
 assert.ok(docs.includes('selectCccdInput(source,kind'));
 assert.ok(mysign.includes('selectCccdInput(uploaded,doc.kind'));
});
test('select by side regardless of order, reject ambiguity or QR loss',()=>{
 const front={side:'front',page:2},back={side:'back',page:1},unknown={side:'unknown'};
 assert.equal(selectCccdCandidate([back,front],0),front);
 assert.equal(selectCccdCandidate([front,back],1),back);
 assert.equal(selectCccdCandidate([front,unknown],1),null);
 assert.equal(selectCccdCandidate([front,{side:'front'}],0),null);
 assert.equal(selectCccdCandidate([{side:'back',qrUnsafe:true}],1),null);
 assert.equal(selectCccdCandidate([{side:'back',manual:true}],1),null);
 assert.equal(selectCccdCandidate([front],2),null);
});

 // Execute the actual adapter source with deterministic browser and scanner doubles.
 // This tests dispatch and side isolation, not real OpenCV/OCR recognition accuracy.
const comparison=readFileSync(new URL('../../docs/tp/comparison.js',import.meta.url),'utf8');
const helper=comparison.slice(comparison.indexOf('export async function selectCccdInput'),comparison.indexOf('export async function autoCropDocument')).replace('export async function','async function').replace("await import('/tp/cccd-name-ocr.js?v=cccd-side2')",'await loadClassifier()');
const make=new Function('createScanner','isPdf','loadImage','matchMedia','scaled','pixels','forEachPdfPage','losslessBlob','File','canvas','ctx2d','release','loadClassifier','URL',helper+'\nreturn selectCccdInput;');
const quad=(x,y,w,h)=>({corners:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]});
const left=quad(20,20,500,300),right=quad(560,20,500,300),duplicate=quad(25,25,495,295);
class MockFile{
 constructor(parts,name,opts){this.name=name;this.type=opts.type;this.label=parts[0].label}
}
function page(regions=[left],labels=['front','back']){return {width:1100,height:400,regions,labels,label:labels[0]}}
function fixture({pdf=false,regions=[left],labels=['front','back'],pages=null,fail=null,signal=null,forceSides=null}={}){
 let ocrCalls=0,closed=0,opened=0,revoked=0;
 const file={name:pdf?'input.pdf':'original.jpg',type:pdf?'application/pdf':'image/jpeg',pdf};
 const c=page(regions,labels);
 const fn=make(
  ()=>{opened++;return {init:async()=>{if(fail==='init')throw Error('init')},detectCards:async img=>{if(fail==='detect')throw Error('detect');return {candidates:img.regions}},close(){closed++}}},
  async x=>x.pdf===true,async()=>c,()=>({matches:false}),x=>({c:x,s:1}),x=>x,
  async(_f,visit)=>{const ps=pages||[c];for(let i=0;i<ps.length;i++)await visit(ps[i],i+1,ps.length)},
  async x=>({label:x.label}),MockFile,(w,h)=>({width:w,height:h}),
  roi=>({drawImage:(src,x)=>{roi.label=src.labels?.[x>500?1:0]||src.label}}),()=>{},
  async()=>({selectCccdCandidate,classifyCccdImages:async urls=>{ocrCalls++;return urls.map((u,i)=>({side:forceSides?.[i]||u.label}))}}),
  {createObjectURL:x=>x,revokeObjectURL:()=>{revoked++}}
 );
 return {file,run:kind=>fn(file,kind,{signal}),stats:()=>({ocrCalls,closed,opened,revoked})};
}
test('GPKD unchanged; no scanner work',async()=>{const x=fixture();assert.equal(await x.run('gpkd'),x.file);assert.equal(x.stats().opened,0)});
for(const [name,opts,kind] of [
 ['single front',{},'cccd_front'],['single back',{labels:['back']},'cccd_back'],
 ['duplicate nested contours',{regions:[left,duplicate]},'cccd_front'],
 ['no contours',{regions:[]},'cccd_front'],['init failure',{fail:'init'},'cccd_front'],
 ['detect failure',{fail:'detect'},'cccd_back']
])test(name+' preserves exact original File without OCR',async()=>{const x=fixture(opts);assert.equal(await x.run(kind),x.file);assert.equal(x.stats().ocrCalls,0);assert.equal(x.stats().closed,1)});
for(const [kind,wanted] of [['cccd_front','front'],['cccd_back','back']]){
 test('two cards select '+kind,async()=>{const x=fixture({regions:[right,left]});const f=await x.run(kind);assert.equal(f.label,wanted);assert.equal(f.type,'image/png');assert.equal(x.stats().revoked,2)});
 test('reversed two-page PDF selects '+kind,async()=>{const x=fixture({pdf:true,pages:[page([left],['back']),page([left],['front'])]});assert.equal((await x.run(kind)).label,wanted)});
}
test('single-page single-face PDF uses legacy crop without side OCR',async()=>{const x=fixture({pdf:true});assert.equal((await x.run('cccd_front')).type,'image/png');assert.equal(x.stats().ocrCalls,0)});
test('single-page two-face PDF selects only requested side',async()=>{const x=fixture({pdf:true,regions:[left,right]});assert.equal((await x.run('cccd_back')).label,'back')});
for(const sides of [['unknown','unknown'],['front','front']])test('uncertain side does not silently select '+sides.join('/'),async()=>{const x=fixture({regions:[left,right],forceSides:sides});await assert.rejects(x.run('cccd_front'),/Chưa xác định/);assert.equal(x.stats().revoked,2)});
test('aborted upload never creates a worker',async()=>{const c=new AbortController();c.abort();const x=fixture({signal:c.signal});await assert.rejects(x.run('cccd_front'),/Đã hủy/);assert.equal(x.stats().opened,0)});
