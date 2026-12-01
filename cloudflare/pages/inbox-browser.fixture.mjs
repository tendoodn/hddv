import {chromium} from 'playwright';
import chromiumServer from '@sparticuz/chromium';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
// Copy this fixture into an isolated directory with playwright and @sparticuz/chromium installed.
// AUTOTAX_DOCS must point at the pinned checkout's docs directory.
const docs=path.resolve(process.env.AUTOTAX_DOCS||'docs');
const output=path.resolve(process.env.AUTOTAX_QA_OUTPUT||'inbox-qa-output');fs.mkdirSync(output,{recursive:true});
const html=fs.readFileSync(path.join(docs,'web/account-embedded.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
const sources=['customer-feedback.js','web/chat-friends-v1.js'].map(p=>fs.readFileSync(path.join(docs,p),'utf8'));
const mime={'.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const browser=await chromium.launch({executablePath:await chromiumServer.executablePath(),args:chromiumServer.args,headless:true});
let pass=0;
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.hostname!=='inbox.test')return route.abort();
  if(u.pathname==='/web/account-embedded.html')return route.fulfill({contentType:'text/html',body:html});
  const f=path.resolve(docs,'.'+u.pathname);
  if(!f.startsWith(docs+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return route.abort();
  return route.fulfill({contentType:mime[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
 });
 for(const width of [1280,768,390,320])for(const theme of ['light','dark']){
  await page.setViewportSize({width,height:width<=390?844:900});
  await page.goto('http://inbox.test/web/account-embedded.html?embedded=1');
  await page.evaluate(theme=>{
   const root=document.documentElement;root.classList.add('at-user-embed');Object.assign(root.dataset,{atUiTheme:theme,atTheme:theme,atEmbeddedPanel:'inbox',atView:'settings'});document.getElementById('dashboard').hidden=false;
   window.AutoTaxAccountRequirePaid=()=>true;window.__calls=[];window.__auth=[];window.__owner='A';window.__delay=false;window.__history=[];
   const session=()=>({user:{id:window.__owner,user_metadata:{full_name:'Người dùng'}}});
   window.__switch=(id)=>{window.__owner=id;for(const f of window.__auth)f('SIGNED_IN',session());};
   window.client=window.AutoTaxSharedClient={auth:{getSession:async()=>({data:{session:session()}}),onAuthStateChange:f=>window.__auth.push(f)},
    rpc:async(name,args)=>{
     const action=args?.p_action||name;window.__calls.push({action,peer:args?.p_peer,owner:window.__owner});
     if(action==='addon_feedback_my_inbox')return {data:Array.from({length:35},(_,i)=>({id:'f'+i,created_at:'2026-11-30T01:00:00Z',body:'Phản ánh '+i+' — '+window.__owner+' · '+('Nội dung kiểm thử. '.repeat(5)),status:'answered',replies:[{id:'r'+i,created_at:'2026-11-30T01:01:00Z',expires_at:'2026-12-07T01:01:00Z',body:'Phản hồi hỗ trợ thử nghiệm'}]}))};
     if(action==='list')return {data:[{peer:'banan',display_name:'Bạn An',status:'accepted'},{peer:'banbinh',display_name:'Bạn Bình',status:'accepted'}]};
     if(action==='history'){
      const p=args.p_peer,u=window.__owner;const rows=[{id:u+p,body:'Hội thoại '+u+' '+p,mine:false,created_at:'2026-11-30T01:00:00Z'},...window.__history.filter(x=>x.peer===p&&x.owner===u)];
      if(window.__delay){window.__delay=false;return new Promise(resolve=>window.__release=()=>resolve({data:rows}));}
      return {data:rows};
     }
     if(action==='send'){window.__history.push({id:'sent'+Date.now(),owner:window.__owner,peer:args.p_peer,body:args.p_body,mine:true,created_at:'2026-11-30T01:01:00Z'});return {data:true};}
     return {data:true};
    },storage:{from:()=>({list:async(prefix)=>{window.__calls.push({action:'images',prefix});return {data:[]}}})}};
  },theme);
  for(const source of sources)await page.addScriptTag({content:source});
  await page.locator('#atChatFriends button').first().waitFor();
  await page.locator('#feedbackInboxList .feedback-thread').first().waitFor();
  await page.waitForTimeout(200);
  const count=await page.evaluate(()=>window.__calls.filter(x=>x.action==='images').length);
  assert.ok(count>0&&count<35,'lazy images '+count);
  const layout=()=>page.evaluate(()=>{const n=document.getElementById('customerInbox'),r=n.getBoundingClientRect(),pane=document.querySelector('.at-chat-main:not([hidden])'),box=pane.querySelector('.at-chat-history'),br=box.getBoundingClientRect(),composer=pane.querySelector('textarea').getBoundingClientRect();const list=n.querySelector('.at-chat-list').getBoundingClientRect(),pr=pane.getBoundingClientRect();return {right:r.right,doc:document.documentElement.scrollWidth,width:innerWidth,history:br.height,composer:composer.width,composerRight:composer.right,listLeft:list.left,listRight:list.right,listTop:list.top,listWidth:list.width,paneLeft:pr.left,paneTop:pr.top,paneWidth:pr.width};});
  const checkLayout=async()=>{const l=await layout();assert.ok(l.right<=width+1&&l.doc<=width+1&&l.history>30&&l.composer>100&&l.composerRight<=width+1&&l.listWidth>0&&l.paneWidth>0&&l.listRight<=l.paneLeft+1&&Math.abs(l.listTop-l.paneTop)<=1,JSON.stringify(l));};
  await checkLayout();
  if(width===390||width===1280)await page.screenshot({path:output+'/support-'+width+'-'+theme+'.png'});
  await page.evaluate(()=>window.__delay=true);
  await page.locator('#atChatFriends button').first().click();
  await page.waitForFunction(()=>typeof window.__release==='function');
  // Same contact click must not duplicate an in-flight history request.
  await page.locator('#atChatFriends button').first().click();
  assert.equal(await page.evaluate(()=>window.__calls.filter(x=>x.action==='history'&&x.peer==='banan').length),1);
  await page.locator('#atChatFriends button').nth(1).click();
  await page.locator('#atChatPrivateHistory').getByText('Hội thoại A banbinh').waitFor();
  await page.evaluate(()=>{window.__release();delete window.__release;});
  await page.waitForTimeout(50);
  assert.equal(await page.locator('#atChatPrivateHistory').getByText('Hội thoại A banan').count(),0);
  await page.locator('#atChatPrivateBody').fill('Tin gửi kiểm thử');
  await page.locator('#atChatPrivateSend').click();
  await page.locator('#atChatPrivateHistory').getByText('Tin gửi kiểm thử').waitFor();
  await checkLayout();
  if(width===390||width===1280)await page.screenshot({path:output+'/private-'+width+'-'+theme+'.png'});
  const supportCalls=await page.evaluate(()=>window.__calls.filter(x=>x.action==='addon_feedback_my_inbox').length);
  await page.locator('#feedbackInboxRefresh').click();await page.waitForTimeout(80);
  assert.equal(await page.evaluate(()=>window.__calls.filter(x=>x.action==='addon_feedback_my_inbox').length),supportCalls);
  await page.evaluate(()=>window.__switch('B'));
  await page.locator('#atChatSupportPane').waitFor();
  await page.waitForFunction(()=>document.querySelector('#feedbackInboxList').textContent.includes(' — B'));
  assert.equal(await page.locator('#atChatPrivateHistory article').count(),0);
  pass++;console.log('PASS',width,theme,'visible image lookups',count+'/35');
 }
 console.log('BROWSER PASS',pass+'/8');
}finally{await browser.close()}
