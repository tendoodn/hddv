// AutoTax TNCN Bridge: parser + service worker + page wiring. Synthetic data only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const P=require('../addon-tncn/gdt-parse.js');
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');

// --- 1) Parser on the three real portal layouts (names/IDs are fake) ---
const tncnTable=(rows)=>`<form><img height="35" src="https://tracuunnt.gdt.gov.vn/tcnnt/captcha.png?uid="></form>
<table class="ta_border"><tbody><tr><th>STT</th><th>MST</th><th>Tên người nộp thuế</th><th>Cơ quan thuế quản lý</th><th>Trạng thái MST</th></tr>${rows}</tbody></table>`;
const found=tncnTable(`<tr><td>2</td><td>001099000001</td><td><div id="nntName1"><b>Nguyễn Văn Thử</b></div></td><td>Thuế cơ sở 1 TP Hà Nội</td><td>NNT đang hoạt động</td></tr>`);
let r=P.parseLookup(found,'personal','001099000001');
assert.deepEqual(r,{ok:true,found:true,record:{mst:'001099000001',name:'Nguyễn Văn Thử',
 office:'Thuế cơ sở 1 TP Hà Nội',address:'',status:'NNT đang hoạt động',previousTaxCode:''}});
r=P.parseLookup(tncnTable('<tr><td colspan="7">Không tìm thấy người nộp thuế nào phù hợp.</td></tr>'),'personal','001099000001');
assert.deepEqual(r,{ok:true,found:false});
r=P.parseLookup('<p style="color:red">Vui lòng nhập đúng mã xác nhận!</p>','personal','001099000001');
assert.deepEqual(r,{ok:false,error:'captcha_invalid'});
const hkd=`<table class="ta_border"><tr><th>STT</th><th>MST</th><th>Tên</th><th>Địa chỉ</th><th>CQT</th><th>Trạng thái</th></tr>
<tr><td>1</td><td>001099000001</td><td><b>HỘ KINH DOANH THỬ</b></td><td> Khu phố 1, Phường A</td><td>Thuế cơ sở 1</td><td>NNT đang hoạt động</td></tr></table>`;
r=P.parseLookup(hkd,'business','001099000001');
assert.equal(r.record.name,'HỘ KINH DOANH THỬ');assert.equal(r.record.address,'Khu phố 1, Phường A');
assert.throws(()=>P.parseLookup('<html>trang lạ</html>','personal','001099000001'),/unrecognized/);
assert.equal(P.captchaSrc(found),'https://tracuunnt.gdt.gov.vn/tcnnt/captcha.png?uid=');

// --- 2) Service worker with a fake portal ---
let listener;const posts=[];
const png=new Uint8Array(200).fill(7);
const fakeFetch=async(url,init={})=>{
 const u=String(url);
 if(init.method==='POST'){posts.push(String(init.body));
  return {ok:true,status:200,url:u,headers:new Headers({'content-type':'text/html'}),text:async()=>found}}
 if(u.includes('captcha.png'))return {ok:true,status:200,url:u,headers:new Headers({'content-type':'image/png'}),arrayBuffer:async()=>png.buffer};
 return {ok:true,status:200,url:u,headers:new Headers({'content-type':'text/html'}),text:async()=>found};
};
const sw={fetch:fakeFetch,URL,URLSearchParams,Headers,AbortSignal,btoa,Uint8Array,String,Date,Promise,
 importScripts:()=>vm.runInContext(read('../addon-tncn/gdt-parse.js'),swCtx),
 chrome:{runtime:{id:'EXT',getManifest:()=>({version:'1.0.0'}),onMessage:{addListener:f=>listener=f}}}};
sw.self=sw;const swCtx=vm.createContext(sw);
vm.runInContext(read('../addon-tncn/background.js'),swCtx);
const ask=(msg,url='https://tracuuhoadon.top/mst')=>new Promise(res=>{
 const handled=listener(msg,{id:'EXT',url},res);if(!handled)res('ignored')});
assert.equal(await ask({op:'official_captcha'},'https://evil.example/mst'),'ignored');
let cap=await ask({op:'official_captcha',kind:'personal'});
assert.equal(cap.success,true);assert.match(cap.image,/^data:image\/png;base64,/);
let look=await ask({op:'official_lookup',kind:'personal',identifier:'001099000001',captcha:'ab12c'});
assert.equal(look.success,true);assert.equal(look.record.name,'Nguyễn Văn Thử');
assert.equal(posts[0],'cm=cm&mst=001099000001&fullname=&address=&cmt=&captcha=ab12c');
look=await ask({op:'official_lookup',kind:'personal',identifier:'001099000001',captcha:''});
assert.deepEqual(JSON.parse(JSON.stringify(look)),{success:false,error:'captcha_required'});

// --- 3) /mst page uses the bridge (not Supabase) for the CAPTCHA steps ---
class El{constructor(id=''){this.id=id;this.children=[];this.listeners={};this.style={};this.value='';
 this.textContent='';this.disabled=false;this.hidden=false;this.checked=false;this.open=false;this.dataset={}}
 addEventListener(t,f){(this.listeners[t]||=[]).push(f)}async fire(t){for(const f of this.listeners[t]||[])await f({preventDefault(){}})}
 append(...c){this.children.push(...c)}replaceChildren(){this.children=[]}setAttribute(){}removeAttribute(){}
 set src(v){this._src=v;queueMicrotask(()=>this.onload?.())}get src(){return this._src}
 showModal(){this.open=true}close(){this.open=false;queueMicrotask(()=>this.fire('close'))}click(){}remove(){}
 get text(){return this.textContent+this.children.map(c=>c.text||'').join(' ')}}
const html=read('../docs/mst.html');
const els=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new El(m[1])]));
els.get('mstFilter').value='all';
const root=new El();root.dataset.autotaxTncnBridge='1.0.0';
const winListeners=[];const supabaseOps=[];
const win={location:{origin:'https://tracuuhoadon.top'},
 addEventListener:(t,f)=>winListeners.push(f),removeEventListener:(t,f)=>{const i=winListeners.indexOf(f);if(i>=0)winListeners.splice(i,1)},
 postMessage(m){ if(m.source!=='autotax-mst-page')return;
  // emulate content.js -> service worker -> reply
  ask({op:m.op,kind:m.kind,identifier:m.identifier,captcha:m.captcha}).then(reply=>{
   for(const f of [...winListeners])f({source:vm.runInContext('window',ctx),data:{source:'autotax-tncn-bridge',id:m.id,reply}})})}};
const ctx=vm.createContext({document:{getElementById:id=>els.get(id)||null,createElement:()=>new El(),body:new El(),documentElement:root},
 fetch:async(_u,init)=>{const op=JSON.parse(init.body).op;supabaseOps.push(op);
  return {ok:true,status:200,json:async()=>({success:true,personalApiConfigured:false})}},
 navigator:{},URL,Blob:class{},setTimeout,clearTimeout,AbortController,queueMicrotask,console,location:win.location});
Object.assign(ctx,win);ctx.window=ctx;
vm.runInContext(read('../docs/web/mst-official.js'),ctx);
vm.runInContext(read('../docs/web/mst-lookup.js'),ctx);
const tick=()=>new Promise(r=>setTimeout(r,5));
els.get('mstInput').value='001099000001';
await els.get('startPersonalMst').fire('click');
for(let i=0;i<8;i++)await tick();
assert.equal(els.get('mstOfficialCaptchaSubmit').disabled,false,'CAPTCHA qua tiện ích phải sẵn sàng');
els.get('mstOfficialCaptchaInput').value='ab12c';
await els.get('mstOfficialCaptchaSubmit').fire('click');
for(let i=0;i<8;i++)await tick();
assert.equal(els.get('mstOfficialName').value,'Nguyễn Văn Thử');
assert.ok(!supabaseOps.some(op=>/^official_/.test(op)),'Không được gọi Supabase cho bước CAPTCHA khi có tiện ích');
assert.match(els.get('mstPersonalApiStatus').textContent,/Đã có tiện ích AutoTax TNCN/);
console.log('addon-tncn-bridge: OK');
