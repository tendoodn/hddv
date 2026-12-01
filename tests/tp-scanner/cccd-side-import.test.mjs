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
test('per-slot upload and PDF visitor',()=>{
 const html=readFileSync(new URL('../../docs/pdf/index.html',import.meta.url),'utf8');
 const addon=readFileSync(new URL('../../docs/pdf/opencv-addon.js',import.meta.url),'utf8');
 assert.ok(html.includes("mode==='cccd'?'image/*,application/pdf,.pdf':'image/*'"));
 assert.ok(html.includes('if(visitPage)await visitPage(entry);else images.push(entry)'));
 assert.ok(addon.includes('r.images[i]=obj;attempted.add(obj)'));
 assert.ok(addon.includes('r.images[i]===job.previous'));
 assert.ok(addon.includes('selectCccdCandidate(candidates,i)'));
 assert.ok(addon.includes('sc.detectCards'));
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
