import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
const root=resolve(fileURLToPath(new URL('../',import.meta.url)));
const read=p=>readFileSync(resolve(root,p),'utf8');
const html=read('docs/signin/index.html');
const nav=read('docs/assets/scene-navigation-v10.js');
const css=read('docs/assets/signin-swipe-nav-r17.css');
for(const key of ['Mở tra cứu','Khám phá AI Tendoo','Vào AutoTax Web','Trải nghiệm AutoTax'])
 assert(html.includes(key));
assert(html.includes('Xem luồng AI đồng bộ'));
assert(nav.includes('guidedGo(')&&nav.includes('at-r17-link-scrolling'));
assert(css.includes('scroll-snap-type:none!important'));
assert(css.includes('animation:none!important'));

function run(desktop=true){
 const ids=['dang-nhap','trang-chu','ai-tendoo','tinh-nang','pdf-source',
  'he-sinh-thai','quy-trinh','giai-phap','goi','lien-he'];
 const base=desktop
  ?[0,0,0,2600,3300,4100,4800,5500,6100,6800]
  :[0,750,1550,2500,3300,4100,4800,5500,6100,6800];
 let y=0,sequence=0,hash='';
 const pending=[],canceled=new Set(),observed=[];
 const handlers={};
 const classes=new Set(['at-signin-page','at-cinema-v5']);
 const node=(id,top)=>({id,matches:q=>q==='main section[id]',
  getBoundingClientRect:()=>({top:top-y})});
 const nodes=Object.fromEntries(ids.map((id,i)=>[id,node(id,base[i])]));
 const reel={offsetHeight:2360,
  getBoundingClientRect:()=>({top:-y,bottom:2360-y,height:2360}),
  querySelector:()=>({offsetHeight:740,getBoundingClientRect:()=>({height:740})}),
  querySelectorAll:()=>ids.slice(0,3).map(id=>nodes[id])};
 const header={getBoundingClientRect:()=>({height:66})};
 const curtain={classList:{remove(){}}};
 const aiCTA={addEventListener:(name,cb)=>handlers.aiFlow=cb};
 const aiSteps={getBoundingClientRect:()=>({top:2150-y})};
 const topButton={addEventListener:(name,cb)=>handlers.top=cb};
 const doc={
  readyState:'complete',
  querySelector:q=>q==='#ai-tendoo .story-actions [data-ai-step]'?aiCTA:
    q==='#ai-tendoo .ai-flow-steps'?aiSteps:null,
  documentElement:{classList:{
   add:k=>classes.add(k),remove:k=>classes.delete(k),
   contains:k=>classes.has(k),toggle:(k,v)=>v?classes.add(k):classes.delete(k)}},
  getElementById:id=>id==='story-reel'?reel:id==='site-header'?header:
    id==='scene-curtain'?curtain:id==='back-to-top'?topButton:nodes[id],
  addEventListener:(name,cb)=>handlers['doc:'+name]=cb
 };
 const win={
  get scrollY(){return y},
  scrollTo:arg=>{y=arg.top;observed.push(y)},
  requestAnimationFrame:cb=>{const id=++sequence;pending.push({id,cb});return id},
  cancelAnimationFrame:id=>canceled.add(id),
  addEventListener:(name,cb)=>handlers['win:'+name]=cb
 };
 const history={pushState:(_,__,v)=>hash=v};
 const location={get hash(){return hash},search:'?motion=on'};
 runInNewContext(nav,{document:doc,window:win,history,location,
  matchMedia:query=>({matches:query.includes('min-width')?desktop:false}),
  URLSearchParams,requestAnimationFrame:cb=>cb(),decodeURIComponent,
  performance:{now:()=>5000},setTimeout:()=>1,clearTimeout:()=>{}});
 const click=id=>{
  const ev={button:0,defaultPrevented:false,target:{closest:()=>({getAttribute:()=> '#'+id})},
   preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true}};
  handlers['doc:click'](ev);assert(ev.prevented&&ev.stopped);
 };
 const advance=(time,count=100)=>{
  for(let i=0;i<count&&pending.length;i++){
   const {id,cb}=pending.shift();if(!canceled.has(id))cb(time+i*16);
  }
 };
 return {click,advance,observed,handlers,classes,get y(){return y},get hash(){return hash},
  get pending(){return pending.length}};
}
const site=run(true);
site.click('trang-chu');site.advance(0);
assert.equal(Math.round(site.y),744);
site.click('ai-tendoo');site.advance(1500);
assert.equal(Math.round(site.y),1554);
site.click('tinh-nang');site.advance(3100);
assert.equal(Math.round(site.y),2532);
site.click('goi');site.advance(4700);
assert.equal(Math.round(site.y),6032);
const initial=site.observed.length;
site.click('dang-nhap');site.advance(6200);
assert.equal(Math.round(site.y),0);
assert(site.observed.length-initial>=30,'Back-to-top must visibly pass through intermediate locations');
assert(site.observed.slice(initial).some(y=>y>3000&&y<5300));
assert(!site.classes.has('at-r17-link-scrolling'));
site.click('goi');site.advance(8000,12);
const interrupted=site.y;
site.click('trang-chu');site.advance(8400);
assert.equal(Math.round(site.y),744,'Latest tap must win');
assert(interrupted>=0);
site.click('lien-he');site.advance(10000,10);
site.handlers['win:wheel']();
const stopped=site.y;site.advance(11000);
assert.equal(site.y,stopped,'Manual wheel must cancel scripted glide');
const mobile=run(false);
mobile.click('trang-chu');mobile.advance(0);
assert.equal(Math.round(mobile.y),682);
mobile.click('lien-he');mobile.advance(1800);
assert.equal(Math.round(mobile.y),6732);
mobile.handlers.aiFlow();mobile.advance(3400);
assert.equal(Math.round(mobile.y),2072,'AI flow CTA glides to its on-page demo on mobile');
console.log('PASS: 01–10 anchors visibly traverse intermediate scenes on desktop/mobile; rapid clicks and manual interruption');
