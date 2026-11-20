import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const results=readFileSync(new URL('../docs/web/web-results.js',import.meta.url),'utf8');
const web=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');
const lite=readFileSync(new URL('../docs/lite/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../docs/web/web.css',import.meta.url),'utf8');
const dateCode=results.slice(results.indexOf('const invoiceDay=r=>'),results.indexOf('\nlet dataset=',results.indexOf('const invoiceDay=r=>')));
const filterCode=results.slice(results.indexOf('function filterRows(){'),results.indexOf('\nfunction pickedRows(){'));

function filteredRows(kind,from,to){
 const rows=[
  {kind:'purchase',tdlap:'2026-11-01T23:30:00+07:00',id:1},
  {kind:'sold',tdlap:'20/11/2026',id:2},
  {kind:'purchase',tdlap:'21/11/2026',id:3},
  {kind:'sold',nlap:'01/10/2026',id:4},
  {kind:'purchase',tdlap:'',id:5}
 ];
 const fields={visibleKind:{value:kind},visibleFromDate:{value:from},visibleToDate:{value:to}};
 const fn=new Function('dataset','$','sortInvoiceRows',dateCode+'\n'+filterCode+'\nreturn filterRows().map(row=>row.id);');
 return fn(rows,id=>fields[id],rows=>rows);
}
test('date filter is inclusive for ISO and VN invoice dates',()=>{
 assert.deepEqual(filteredRows('all','2026-11-01','2026-11-20'),[1,2]);
 assert.deepEqual(filteredRows('all','2026-11-20','2026-11-20'),[2]);
 assert.deepEqual(filteredRows('purchase','2026-11-01','2026-11-20'),[1]);
});
test('open-sided and empty bounds preserve expected records',()=>{
 assert.deepEqual(filteredRows('all','2026-11-21',''),[3]);
 assert.deepEqual(filteredRows('all','','2026-10-31'),[4]);
 assert.deepEqual(filteredRows('all','',''),[1,2,3,4,5]);
 assert.deepEqual(filteredRows('all','2026-11-22','2026-11-20'),[]);
});
test('Web/Lite show two day inputs and no Mọi tháng button',()=>{
 for(const page of [web,lite]){
  for(const id of ['visibleFromDate','visibleToDate'])assert.ok(page.includes('id="'+id+'"'));
  assert.ok(page.includes('Thời gian hiển thị'));
  assert.ok(!page.includes('id="clearVisibleMonth"'));
 }
 assert.ok(!results.includes('visibleMonth'));
 assert.ok(!css.includes('#clearVisibleMonth'));
 assert.ok(css.includes('.display-period-fields'));
});
