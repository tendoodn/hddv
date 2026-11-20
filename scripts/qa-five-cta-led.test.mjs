// TEST20 guard for the five homepage CTA LED borders.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

const page=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');
const block=page.match(/<style id="autotax-test17-cta-border">([\\s\\S]*?)<\\/style>/)?.[1];
test('LED colors follow each of the five button themes, no rainbow',()=>{
  assert.ok(block,'LED style block exists');
  for(const id of ['webLiteHeader','extensionHeaderDownloadBtn','appsHeaderDownloadBtn','webMstGrantNow','webRenewNow']){
    assert.match(block,new RegExp('#'+id+'\\s*\\{\\s*--autotax-led-rgb:'));
  }
  assert.doesNotMatch(block,/hue-rotate|#56a7fb|#f95a8a/);
});
test('clockwise light-to-dark animated conic border',()=>{
  assert.match(block,/@property --autotax-led-angle/);
  assert.match(block,/from\\s*\\{\\s*--autotax-led-angle:\\s*0deg/);
  assert.match(block,/to\\s*\\{\\s*--autotax-led-angle:\\s*360deg/);
  assert.match(block,/background:\\s*conic-gradient\\(/);
  assert.match(block,/rgba\\(var\\(--autotax-led-rgb\\),\\.16\\)/);
  assert.match(block,/rgba\\(var\\(--autotax-led-rgb\\),1\\)/);
  assert.match(block,/prefers-reduced-motion:reduce/);
});
