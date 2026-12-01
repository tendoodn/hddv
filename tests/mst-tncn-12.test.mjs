// /mst: TNCN 12-digit (CCCD) lookup must not crash and must reach the
// official-portal CAPTCHA flow. Uses a tiny fake DOM; synthetic data only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html=readFileSync(new URL('../docs/mst.html',import.meta.url),'utf8');
const lookupSrc=readFileSync(new URL('../docs/web/mst-lookup.js',import.meta.url),'utf8');
const officialSrc=readFileSync(new URL('../docs/web/mst-official.js',import.meta.url),'utf8');

// 1) Every id the script reads with $('…') must exist in the page.
const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
const used=new Set([...lookupSrc.matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g)].map(m=>m[1]));
const missing=[...used].filter(id=>!ids.has(id));
assert.deepEqual(missing,[],'mst.html thiếu phần tử: '+missing.join(', '));
assert.match(html,/id="startPersonalMst"/);

// 2) Fake DOM run: click "Tra TNCN 12 số" with a 12-digit code.
class El{
 constructor(tag='div',id=''){this.tagName=tag;this.id=id;this.children=[];this.listeners={};
  this.style={};this.attributes={};this.value='';this.textContent='';this.disabled=false;
  this.hidden=false;this.checked=false;this.open=false;this.className=''}
 addEventListener(t,f){(this.listeners[t]||=[]).push(f)}
 async fire(t,e={}){for(const f of this.listeners[t]||[])await f({preventDefault(){},...e})}
 append(...c){this.children.push(...c)}replaceChildren(){this.children=[]}
 setAttribute(k,v){this.attributes[k]=v}removeAttribute(k){delete this.attributes[k];if(k==='src')this._src=''}
 set src(v){this._src=v;queueMicrotask(()=>this.onload?.())}get src(){return this._src}
 showModal(){this.open=true}close(){this.open=false;this.fire('close')}click(){}remove(){}
 get text(){return this.textContent+this.children.map(c=>c.text||'').join(' ')}
}
const els=new Map([...ids].map(id=>[id,new El('div',id)]));
els.get('mstFilter').value='all';
const document={getElementById:id=>els.get(id)||null,createElement:t=>new El(t),body:new El('body')};
const calls=[];let exportedBook=null,approved=false,nttAvailable=true,mismatch=false,officialMismatch=false;
const fetch=async(_url,init)=>{
 const body=JSON.parse(init.body);calls.push(body.op||'codes');
 const reply=o=>({ok:true,status:200,json:async()=>o});
 if(body.op==='capabilities')return reply({success:true,xinvoiceConfigured:true,personalApiConfigured:approved});
 if(Array.isArray(body.codes))return reply({data:body.codes.map(mst=>({mst,name:nttAvailable?'HKD XInvoice giả lập':'',address:'Địa chỉ API',office:'CQT API',status:'Tham khảo',source:'XInvoice',verified:nttAvailable}))});
 if(body.op==='personal_lookup')return reply({success:true,found:true,record:{mst:mismatch?'001099000002':body.identifier,personalOnly:true,name:'TNCN Pay2S giả lập',source:'Pay2S'}});
 if(body.op==='official_captcha'){
  assert.ok(['personal','business'].includes(body.kind));
  return reply({success:true,image:'data:image/png;base64,AAAA',session:'test-'+body.kind,page:body.kind==='personal'?'mstcn.jsp':'mstdn.jsp'});
 }
 if(body.op==='official_lookup'){
  assert.ok(['personal','business'].includes(body.kind));assert.equal(body.identifier,'001099000001');
  assert.equal(body.captcha,body.kind==='personal'?'ab12c':'cd34e');assert.equal(body.session,'test-'+body.kind);
  return reply({success:true,ok:true,found:true,record:{mst:officialMismatch?'001099000002':'001099000001',name:body.kind==='personal'?'Nguyễn Văn Thử':'Hộ kinh doanh Thử',
   office:body.kind==='personal'?'Thuế cơ sở 1':'Thuế cơ sở 2',status:'NNT đang hoạt động',address:body.kind==='personal'?'':'Địa chỉ HKD giả lập'}});
 }
 throw Error('unexpected op '+body.op);
};
const ctx=vm.createContext({document,fetch,window:{},navigator:{},URL,Blob:class{},setTimeout,clearTimeout,AbortController,queueMicrotask,console});
ctx.window=ctx;
ctx.Xlsx={buildXlsx:book=>{exportedBook=book;return new Uint8Array()}};
vm.runInContext(officialSrc,ctx);
vm.runInContext(lookupSrc,ctx); // must not throw at load
const tick=()=>new Promise(r=>setTimeout(r,0));

els.get('mstInput').value='001099000001';
await els.get('startMst').fire('click');
for(let i=0;i<5;i++)await tick();
assert.ok(els.get('mstOfficialDialog').open,'Phải mở hộp CAPTCHA cổng TNCN');
assert.equal(els.get('mstOfficialSource').value,'personal');
assert.equal(els.get('mstOfficialCaptchaSubmit').disabled,false,'Ô CAPTCHA phải sẵn sàng');

els.get('mstOfficialCaptchaInput').value='ab12c';
await els.get('mstOfficialCaptchaSubmit').fire('click');
for(let i=0;i<5;i++)await tick();
assert.equal(els.get('mstOfficialName').value,'Nguyễn Văn Thử');
els.get('mstOfficialConfirm').checked=true;
await els.get('mstOfficialConfirm').fire('change');
assert.equal(els.get('mstOfficialSave').disabled,false);
await els.get('mstOfficialSave').fire('click');
assert.match(els.get('mstResults').text,/Nguyễn Văn Thử/);
assert.match(els.get('mstResults').text,/Đã xác minh TNCN tại cổng Thuế/);
assert.equal(els.get('startMst').disabled,false,'Nút Tra Cứu không được kẹt');

// Both independent portal results must remain after the second manual check.
for(let i=0;i<5;i++)await tick();
assert.ok(els.get('mstOfficialDialog').open);
assert.equal(els.get('mstOfficialSource').value,'business');
assert.equal(els.get('mstOfficialCaptchaInput').value,'');
assert.equal(els.get('mstOfficialCaptchaSubmit').disabled,false);
els.get('mstOfficialCaptchaInput').value='cd34e';
await els.get('mstOfficialCaptchaSubmit').fire('click');
for(let i=0;i<5;i++)await tick();
assert.equal(els.get('mstOfficialName').value,'Hộ kinh doanh Thử');
els.get('mstOfficialConfirm').checked=true;
await els.get('mstOfficialConfirm').fire('change');
await els.get('mstOfficialSave').fire('click');
assert.equal(els.get('mstOfficialDialog').open,false);
assert.match(els.get('mstResults').text,/Nguyễn Văn Thử/);
assert.match(els.get('mstResults').text,/Hộ kinh doanh Thử/);
assert.match(els.get('mstResults').text,/Thuế cơ sở 1/);
assert.match(els.get('mstResults').text,/Thuế cơ sở 2/);
assert.match(els.get('mstResults').text,/Địa chỉ HKD giả lập/);
assert.match(els.get('mstResults').text,/HKD XInvoice giả lập/);
assert.deepEqual(calls,['capabilities','codes','official_captcha','official_lookup','official_captcha','official_lookup']);
await els.get('downloadMst').fire('click');
assert.ok(exportedBook);
const sheet=exportedBook[0],headers=sheet.columns.map(c=>c.header),row=sheet.rows[0];
assert.equal(headers.length,row.length);
assert.equal(row[headers.indexOf('Mã số thuế')],'001099000001');
assert.equal(row[headers.indexOf('Thông tin API')],'HKD XInvoice giả lập');
assert.equal(row[headers.indexOf('Cổng DN - Tên')],'Hộ kinh doanh Thử');
assert.equal(row[headers.indexOf('Cổng TNCN - Tên')],'Nguyễn Văn Thử');
// API sources must be independent; wrong identity must not appear in results.
for(const scenario of [{ntt:true,mismatch:false},{ntt:false,mismatch:false},{ntt:true,mismatch:true}]){
 approved=true;nttAvailable=scenario.ntt;mismatch=scenario.mismatch;calls.length=0;
 const fresh=vm.createContext({document,fetch,window:{},navigator:{},URL,Blob:class{},setTimeout,clearTimeout,AbortController,queueMicrotask,console});fresh.window=fresh;
 for(const el of els.values()){el.listeners={};el.open=false;el.disabled=false;el.value='';el.children=[];}
 els.get('mstFilter').value='all';vm.runInContext(officialSrc,fresh);vm.runInContext(lookupSrc,fresh);
 els.get('mstInput').value='001099000001';await els.get('startMst').fire('click');for(let i=0;i<10;i++)await tick();
 const output=els.get('mstResults').text;
 assert.equal(output.includes('HKD XInvoice giả lập'),scenario.ntt);
 assert.equal(output.includes('TNCN Pay2S giả lập'),!scenario.mismatch);
 assert.ok(calls.includes('codes')&&calls.includes('personal_lookup'));
 assert.equal(els.get('startMst').disabled,false);
}
// A response for a different code must never be marked as the requested person.
officialMismatch=true;
els.get('mstOfficialCaptchaInput').value='ab12c';
await els.get('mstOfficialCaptchaSubmit').fire('click');for(let i=0;i<5;i++)await tick();
els.get('mstOfficialConfirm').checked=true;await els.get('mstOfficialConfirm').fire('change');
assert.equal(els.get('mstOfficialSave').disabled,true);
console.log('mst-tncn-12: OK');
