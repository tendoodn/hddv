import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const pages=['../docs/index.html','../docs/lite/index.html'].map(path=>readFileSync(new URL(path,import.meta.url),'utf8'));
const web=readFileSync(new URL('../docs/web/web.js',import.meta.url),'utf8');
const report=readFileSync(new URL('../docs/web/report.js',import.meta.url),'utf8');
test('fixed five extra Excel sheets (no user sheet selection)',()=>{
 for(const html of pages){
  assert.doesNotMatch(html,/webExcelSheetOptions|name="webExcelSheet"|Sheet thêm trong Excel/);
  assert.match(html,/lazy-modules-v130.js\\?v=20261123-excel-r63/);
  assert.match(html,/web.js\\?v=20261123-excel-r63/);
 }
 assert.match(web,/sheets:\\{reduction:true,hdkd:true,risk:true,seller:true,adjust:true,gtgt:false\\}/);
 assert.match(report,/hdkd: true, gtgt: false/);
 assert.doesNotMatch(report,/if \\(want.gtgt\\)/);
});