import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const store = 'autotax_ai_ticket_jobs_v1';

test('concurrent writers preserve both receipts and respect a failed state check', async () => {
  let pending = Promise.resolve(), saved = {};
  const context = {
    navigator: { locks: { request(name, callback) {
      assert.equal(name, 'autotax-tendoo-ai-journal');
      const task = pending.then(callback);
      pending = task.catch(() => {});
      return task;
    } } },
    chrome: { storage: { local: {
      get: async () => ({ [store]: structuredClone(saved) }),
      set: async update => { saved = structuredClone(update[store]); }
    } } }
  };
  runInNewContext(readFileSync(new URL('../extension/tendoo-ai-journal.js', import.meta.url), 'utf8'), context);
  const { update, read } = context.AutoTaxAiJournal;
  await Promise.all([
    update('a', () => ({ state: 'UPLOADING' })),
    update('b', () => ({ state: 'IMPORTED' })),
    update('a', previous => ({ ...previous, state: 'CREATING_ORDER', createNhAttempt: true }))
  ]);
  const conflict = await update('a', previous => previous.createNhAttempt ? null : { state: 'UPLOADING' });
  assert.equal(conflict.applied, false);
  assert.deepEqual(await read(), {
    a: { state: 'CREATING_ORDER', createNhAttempt: true },
    b: { state: 'IMPORTED' }
  });
});
