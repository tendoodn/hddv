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
const calls=[];
const fetch=async(_url,init)=>{
 const body=JSON.parse(init.body);calls.push(body.op||'codes');
 const reply=o=>({ok:true,status:200,json:async()=>o});
 if(body.op==='capabilities')return reply({success:true,xinvoiceConfigured:false,personalApiConfigured:false});
 if(body.op==='official_captcha'){
  assert.equal(body.kind,'personal');
  return reply({success:true,image:'data:image/png;base64,AAAA',session:'JSESSIONID=test',page:'mstcn.jsp'});
 }
 if(body.op==='official_lookup'){
  assert.equal(body.kind,'personal');assert.equal(body.identifier,'001099000001');
  assert.equal(body.captcha,'ab12c');assert.equal(body.session,'JSESSIONID=test');
  return reply({success:true,ok:true,found:true,record:{mst:'001099000001',name:'Nguyễn Văn Thử',
   office:'Thuế cơ sở 1',status:'NNT đang hoạt động',address:''}});
 }
 throw Error('unexpected op '+body.op);
};
const ctx=vm.createContext({document,fetch,window:{},navigator:{},URL,Blob:class{},setTimeout,clearTimeout,AbortController,queueMicrotask,console});
ctx.window=ctx;
vm.runInContext(officialSrc,ctx);
vm.runInContext(lookupSrc,ctx); // must not throw at load
const tick=()=>new Promise(r=>setTimeout(r,0));

els.get('mstInput').value='001099000001';
await els.get('startPersonalMst').fire('click');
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

// 3) The normal "Tra Cứu" button must also finish (not stay stuck).
assert.deepEqual(calls,['capabilities','official_captcha','official_lookup']);
console.log('mst-tncn-12: OK');
