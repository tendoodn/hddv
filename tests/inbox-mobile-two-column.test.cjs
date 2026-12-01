const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('inbox mobile has one final two-column rule, not a later stacked override',()=>{
 const css=read('docs/web/account-theme-v11.css');
 const grids=[...css.matchAll(/html\[data-at-ui-theme\] #customerInbox\s*\{([^}]+)\}/g)].filter(m=>m[1].includes('grid-template-columns'));
 assert.equal(grids.length,2);
 assert.match(grids[0][1],/minmax\(210px,27%\) minmax\(0,1fr\)/);
 assert.match(grids[1][1],/grid-template-columns:minmax\(0,34%\) minmax\(0,1fr\)/);
 assert.match(grids[1][1],/grid-template-rows:minmax\(0,1fr\)/);
 const mobile=css.slice(css.indexOf('@media(max-width:650px),(pointer:coarse) and (max-width:900px)'));
 assert.match(mobile, /\.at-chat-list\{grid-column:1;grid-row:1/);
 assert.match(mobile, /\.at-chat-main\{grid-column:2;grid-row:1/);
 assert.match(mobile, /\.at-chat-friends\{grid-template-columns:minmax\(0,1fr\)\}/);
 assert.doesNotMatch(mobile,/max-height:min\(30dvh/);
 assert.match(read('docs/web/account-embedded.html'),/account-theme-v11\.css\?v=20261201-inbox-mobile2/);
});
test('both inbox panes are tested horizontally in the browser fixture',()=>{
 const fixture=read('cloudflare/pages/inbox-browser.fixture.mjs');
 assert.match(fixture,/l\.listRight<=l\.paneLeft\+1/);
 assert.match(fixture,/Math\.abs\(l\.listTop-l\.paneTop\)<=1/);
 assert.match(fixture,/\[1280,768,390,320\]/);
});
