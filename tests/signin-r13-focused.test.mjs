import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext,Script} from 'node:vm';

const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=path=>readFileSync(resolve(root,path),'utf8');
const sign=read('docs/signin/index.html');
const intro=read('docs/gioi-thieu/index.html');
const auth=read('docs/signin/signin-auth-v1.js');
const nav=read('docs/assets/scene-navigation-v10.js');
const styles=read('docs/assets/signin-targeted-r13.css');
const price=read('docs/assets/landing-pricing-dialog-r11.js');
for(const js of [auth,nav,price])new Script(js);
for(const html of [sign,intro]){
 assert(html.includes('/assets/signin-targeted-r13.css?v=20261122-r13'));
 assert(html.includes('038176028758')&&!html.includes('038176028844'));
 assert(!html.includes('Các chức năng nhóm, SKU và nhập kho đã hoàn thiện chưa?'));
 assert(!html.includes('Tính năng vẫn đang kiểm thử thực tế.'));
 for(const family of ['invoice','mst','tendoo'])
  assert.equal(html.split('data-price-family="'+family+'"').length-1,1);
}
assert(sign.includes('href="#dang-nhap" class="btn btn-primary">Mở tra cứu'));
assert(sign.includes('href="#ai-tendoo" class="btn btn-secondary">Khám phá AI Tendoo'));
assert(sign.includes('href="#dang-nhap">Vào AutoTax Web'));
assert(sign.includes('href="#dang-nhap">Trải nghiệm AutoTax'));
assert(sign.includes('https://zalo.me/0393906086'));
assert(!auth.includes('startViewTransition'));
assert(auth.includes('stage.getBoundingClientRect().height'));
assert(auth.includes('outgoing.animate(['));
assert(auth.includes('outgoing.animate('));
assert(styles.includes('at-r13-pdf-float')&&styles.includes('at-r13-team-float')&&styles.includes('at-r13-phone-float'));
assert(styles.includes('grid-template-columns:repeat(2,minmax(0,1fr))'));
assert(styles.includes('overflow:hidden!important'));

function verifyNavigation(){
 const names=['dang-nhap','trang-chu','ai-tendoo','tinh-nang','goi'];
 const positions={'dang-nhap':0,'trang-chu':0,'ai-tendoo':0,'tinh-nang':2500,'goi':5100};
 let y=0,sequence=0,hash='';
 const frames=[],canceled=new Set(),positionsVisited=[];
 const classes=new Set(['at-signin-page','at-cinema-v5']);
 const nodes=Object.fromEntries(names.map(id=>[id,{
  id,matches:s=>s==='main section[id]',
  getBoundingClientRect:()=>({top:positions[id]-y})
 }]));
 const reel={offsetHeight:2360,getBoundingClientRect:()=>({top:-y,bottom:2360-y}),
  querySelector:()=>({offsetHeight:740}),querySelectorAll:()=>names.slice(0,3).map(id=>nodes[id])};
 const header={getBoundingClientRect:()=>({height:66})};
 const events={};
 const document={readyState:'complete',
  documentElement:{classList:{
   add:k=>classes.add(k),remove:k=>classes.delete(k),
   contains:k=>classes.has(k),toggle:(k,v)=>v?classes.add(k):classes.delete(k)
  }},
  getElementById:id=>id==='story-reel'?reel:id==='site-header'?header:nodes[id],
  addEventListener:(name,fn)=>events[name]=fn};
 const window={get scrollY(){return y},
  scrollTo:arg=>{y=arg.top;positionsVisited.push(y)},
  requestAnimationFrame:fn=>{const id=++sequence;frames.push({id,fn});return id},
  cancelAnimationFrame:id=>canceled.add(id),
  addEventListener:()=>{}};
 const location={get hash(){return hash},search:'?motion=on'};
 const history={pushState:(_,__,v)=>hash=v};
 runInNewContext(nav,{document,window,location,history,
  matchMedia:q=>({matches:q.includes('min-width')}),performance:{now:()=>1000},
  requestAnimationFrame:fn=>fn(),decodeURIComponent,setTimeout:()=>1,clearTimeout:()=>{},URLSearchParams});
 const click=id=>{
  const e={button:0,defaultPrevented:false,target:{closest:()=>({getAttribute:()=> '#'+id})},
   preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true}};
  events.click(e);assert(e.prevented&&e.stopped);
 };
 const flush=base=>{for(let i=0;i<115&&frames.length;i++){
  const {id,fn}=frames.shift();if(!canceled.has(id))fn(base+i*16);
 }};
 click('trang-chu');flush(0);
 assert.equal(Math.round(y),744);
 assert(positionsVisited.length>20,'Scene 02 transition must be a real series of frames');
 click('goi');flush(1300);assert.equal(Math.round(y),5032);
 click('dang-nhap');flush(2100);assert.equal(Math.round(y),0);
 click('trang-chu');for(let i=0;i<9&&frames.length;i++){const {id,fn}=frames.shift();if(!canceled.has(id))fn(4000+i*16)}
 click('ai-tendoo');flush(4200);
 assert.equal(Math.round(y),1554,'Rapid taps must end at the newest scene 03');
 assert.equal(hash,'#ai-tendoo');
}
verifyNavigation();
console.log('PASS: R13 requested-only content, 01-03 smooth scroll, rapid taps and static auth frame');
