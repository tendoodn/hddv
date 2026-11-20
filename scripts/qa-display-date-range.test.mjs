import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const results=readFileSync(new URL('../docs/web/web-results.js',import.meta.url),'utf8');
const web=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');
const lite=readFileSync(new URL('../docs/lite/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../docs/web/web.css',import.meta.url),'utf8');
test('no duplicated Thời gian hiển thị controls in Web/Lite result lists',()=>{
 for(const page of [web,lite]){
  assert.ok(!page.includes('id="displayPeriodTitle"'));
  assert.ok(!page.includes('id="visibleFromDate"'));
  assert.ok(!page.includes('id="visibleToDate"'));
  assert.ok(!page.includes('id="clearVisibleMonth"'));
  assert.ok(page.includes('id="visibleKind"'));
 }
 assert.ok(!css.includes('.display-period-fields'));
});
test('filter results by incoming/outgoing type, while preserving selected export',()=>{
 const block=results.slice(results.indexOf('function filterRows(){'),results.indexOf('function updateScope(){'));
 const rows=[{kind:'purchase',id:1},{kind:'sold',id:2}];
 const byKind=(kind)=>new Function('dataset','$','sortInvoiceRows','checked','keyOf',block+'\nreturn filterRows().map(x=>x.id)')(rows,id=>({value:kind}),x=>x,new Set(),x=>String(x.id));
 assert.deepEqual(byKind('all'),[1,2]);
 assert.deepEqual(byKind('purchase'),[1]);
 assert.deepEqual(byKind('sold'),[2]);
 assert.ok(!results.includes('visibleFromDate')&&!results.includes('visibleToDate'));
});
