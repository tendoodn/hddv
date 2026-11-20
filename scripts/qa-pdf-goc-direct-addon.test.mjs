import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const issuer=readFileSync(new URL('../docs/web/issuer-pdf.js',import.meta.url),'utf8');
const results=readFileSync(new URL('../docs/web/web-results.js',import.meta.url),'utf8');
test('PDF Gốc per-row action opens Add-on first without invoice viewer',()=>{
 const start=issuer.indexOf('async function open(row)');
 const end=issuer.indexOf('function pdfFilename',start);
 assert.ok(start>=0&&end>start);
 const selected=issuer.slice(start,end);
 assert.ok(selected.includes('bridge.openPanel(enriched,application,lookup)'));
 assert.ok(selected.includes('return openWebSource(enriched,lookup,detail'));
 assert.ok(!selected.includes('WebPdfPreview')&&!selected.includes('invoicePdfPreviewDialog'));
 assert.ok(results.includes("issuer.dataset.issuerPopup=keyOf(r)"));
 assert.ok(results.includes("event.stopPropagation(); // PDF Gốc"));
});
