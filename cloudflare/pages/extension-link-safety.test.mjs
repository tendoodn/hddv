import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../docs/'+p,import.meta.url),'utf8');
test('No deleted or orphaned Drive download anchors in Web/Lite/User',()=>{
 for(const html of ['index.html','lite/index.html','user/index.html']){
  const src=read(html);
  assert.doesNotMatch(src,/1EOZ5GSepiUH77ieJlHmXt-hY7_PUrntG/);
  assert.match(src,/aria-disabled="true" title="Extension Chrome đang được ký/);
 }
});
test('Both download-link readers fail closed until verified new Drive URL exists',()=>{
 for(const script of ['extension-link-v118.js','extension-link-v120.js']){
  const src=read(script);
  assert.match(src,/removeAttribute\\('href'\\)/);
  assert.match(src,/aria-disabled/);
  assert.match(src,/hostname/);
  assert.match(src,/drive\\.google\\.com/);
  assert.match(src,/Tải Extension Chrome/);
  assert.doesNotMatch(src,/Giữ liên kết Extension dự phòng/);
 }
});
