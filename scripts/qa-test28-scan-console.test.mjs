import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const web=readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');
const lite=readFileSync(new URL('../docs/lite/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../docs/web/web.css',import.meta.url),'utf8');
const code=readFileSync(new URL('../docs/web/web.js',import.meta.url),'utf8');
test('web scan console shows numbered 20-step terminal',()=>{
 assert.match(web,/autotax:\/\/scan\/live/);
 assert.match(web,/id="progressConsoleCount"/);
 assert.match(code,/while\(log\.children\.length>20\)/);
 assert.match(code,/String\(\+\+progressIndex\)\.padStart\(2,'0'\)/);
 assert.match(code,/progressIndex=0/);
 assert.match(css,/#progress \.autotax-terminal-log\{height:225px/);
 assert.match(css,/overflow-y:auto!important/);
});
test('shared CSS and JS references bust cached Web and Lite versions',()=>{
 for(const page of [web,lite]){
  assert.ok(page.includes('web.css?v=20261120-test28-console'));
  assert.ok(page.includes('web.js?v=20261120-test28-console'));
 }
});
