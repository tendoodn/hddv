import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const web=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');
const lite=readFileSync(new URL('../docs/lite/index.html',import.meta.url),'utf8');
const code=readFileSync(new URL('../docs/web/web.js',import.meta.url),'utf8');
const report=readFileSync(new URL('../docs/web/report.js',import.meta.url),'utf8');
const keys=['reduction','hdkd','risk','seller','adjust','gtgt'];

test('Web and Lite expose six optional Excel sheets without Add-on',()=>{
 for(const html of [web,lite]){
  assert.match(html,/<details id="webExcelSheetOptions"/);
  for(const key of keys)assert.ok(html.includes('name="webExcelSheet" value="'+key+'"'),key);
  assert.ok(html.includes('Sheet thêm trong Excel'));
  assert.ok(!html.includes('PDF nguồn Cổng Thuế → PDF dựng AutoTax'));
 }
 assert.ok(report.includes('...opts.sheets'));
});

test('check boxes control sheet selection rather than fixed all-on values',()=>{
 const start=code.indexOf('sheets:Object.fromEntries(');
 const end=code.indexOf('\n    )',start);
 assert.ok(start>=0&&end>start);
 const expression=code.slice(start+'sheets:'.length,end+'\n    )'.length);
 const calculate=new Function('document','return '+expression);
 const mock=active=>({querySelector(selector){
  const key=selector.match(/\[value="([^"]+)"\]/)?.[1];
  return key&&active.has(key)?{checked:true}:null;
 }});
 const requested=calculate(mock(new Set(['risk','gtgt'])));
 assert.equal(requested.risk,true);
 assert.equal(requested.gtgt,true);
 for(const key of keys.filter(x=>!['risk','gtgt'].includes(x)))assert.equal(requested[key],false);
 const none=calculate(mock(new Set()));
 assert.ok(keys.every(k=>none[k]===false));
});
