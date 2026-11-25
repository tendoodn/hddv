import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const helper=readFileSync(new URL('../docs/web/pdf-name-v121.js',import.meta.url),'utf8');
const viewer=readFileSync(new URL('../docs/web/pdf-preview-v120a.js',import.meta.url),'utf8');
const sandbox={};vm.runInNewContext(helper,{globalThis:sandbox});
test('screenshot PNG retains symbol, leading zeroes and full seller MST',()=>{
 const row={khhdon:'C26TTG',shdon:'1428',nbmst:'0314722983'};
 assert.equal(sandbox.AutoTaxPdfNames.pngName(row),
  'C26TTG_00001428_0314722983_KhongRoNgayKy.png');
 assert.equal(sandbox.AutoTaxPdfNames.pngName({...row,shdon:'00001428'}),
  'C26TTG_00001428_0314722983_KhongRoNgayKy.png');
 assert.ok(sandbox.AutoTaxPdfNames.parsePng('C26TTG_00001428_0314722983_KhongRoNgayKy.png'));
});
test('Web Chụp Nhanh uses invoice filename, no _CHUP_NHANH suffix',()=>{
 assert.ok(viewer.includes('captureFilename=window.AutoTaxPdfNames.pngName'));
 assert.ok(viewer.includes('const pictureName=captureFilename;'));
 assert.ok(!viewer.includes("+'_CHUP_NHANH.png'"));
});
