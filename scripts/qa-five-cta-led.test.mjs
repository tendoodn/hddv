// TEST20: guard the five monochrome clockwise Web CTA borders.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');
const start=html.indexOf('<style id="autotax-test17-cta-border">');
const end=html.indexOf('</style>',start);
const led=start>=0&&end>start?html.slice(start,end):'';
test('all five buttons have single-hue LED colors',()=>{
 assert.ok(led);
 for(const [id,rgb] of Object.entries({webLiteHeader:'34,197,94',extensionHeaderDownloadBtn:'250,204,21',appsHeaderDownloadBtn:'250,204,21',webMstGrantNow:'239,68,68',webRenewNow:'239,68,68'})){
  assert.ok(led.includes('#'+id+' { --autotax-led-rgb: '+rgb+'; }'),id);
 }
 assert.ok(!led.includes('hue-rotate')&&!led.includes('#56a7fb')&&!led.includes('#f95a8a'));
});
test('monochrome clockwise light to dark chase with reduced motion',()=>{
 for(const part of ['@property --autotax-led-angle','--autotax-led-angle: 0deg','--autotax-led-angle: 360deg','background: conic-gradient','rgba(var(--autotax-led-rgb),.16)','rgba(var(--autotax-led-rgb),1)','prefers-reduced-motion:reduce'])assert.ok(led.includes(part),part);
});
