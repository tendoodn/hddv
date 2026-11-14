import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../../docs/tendoo/index.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../../docs/tendoo/tendoo.js',import.meta.url),'utf8');
test('candidate route is noindex and has no browser network access',()=>{
 assert.match(html,/noindex,nofollow/);assert.match(html,/connect-src 'none'/);
 assert.match(html,/KHÔNG GỬI DỮ LIỆU/);
 assert.doesNotMatch(js,/fetch\s*\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|sendBeacon/);
});
test('Tendoo write action is disabled until authorized backend exists',()=>{
 assert.match(html,/<button id="directImport" disabled/);
 assert.doesNotMatch(js,/mass-upload\/import|import_po_vat|service_role|Authorization:/i);
});
test('reuses existing shared Excel and stock converters',()=>{
 assert.match(html,/\/web\/tendoo-import\.js/);
 assert.match(js,/TendooImport\.makePackage/);
 assert.match(js,/TendooImport\.makeProductCreationFile/);
 new Function(js);
});