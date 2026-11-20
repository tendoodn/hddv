// Regression guard: TEST16 green tick must remain unconditional.
// Only the X offset may differ: 6 PDF points left of the original TEST16 position.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
const pdf = readFileSync(new URL('../docs/web/pdf.js', import.meta.url), 'utf8');

test('retain original image, size and Y alignment; shift only X by 6pt', () => {
  assert.match(pdf, /function drawSignatureTick\(doc,x,y,w,h\)\{/);
  assert.match(pdf, /const tw=Math\.min\(47,w\*0\.18\),th=tw\*PDF_DECORATION\.tick\.height\/PDF_DECORATION\.tick\.width;/);
  assert.match(pdf, /const left=x\+\(w-tw\)\/2-6,top=y\+h-th-2;/);
  assert.match(pdf, /\/ImTick Do Q/);
});

test('draw the tick for every AutoTax-rendered PDF, regardless of verification flags', () => {
  assert.match(pdf, /doc\.rect\(bx, sy, bw, bh, \{ color: markColor, lw: 1\.1 \}\);\s*drawSignatureTick\(doc,bx,sy,bw,bh\);\s*doc\.text\(bx \+ 7/);
  assert.equal((pdf.match(/drawSignatureTick\(doc,bx,sy,bw,bh\)/g) || []).length, 1);
  assert.doesNotMatch(pdf, /signatureVerified/);
});
