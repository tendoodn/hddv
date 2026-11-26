import assert from 'node:assert/strict';
import test from 'node:test';
import { runTendooImportBatch, TendooImportContextError, withTendooImportLock } from '../extension/tendoo-import-batch.js';

const invoice = key => ({ row: { key, kind: 'purchase' }, lines: [{}] });

function fixture(initial = {}) {
  const states = new Map(Object.entries(initial));
  const started = [];
  const results = [];
  return {
    states, started, results,
    options: {
      checkQueue: async () => {},
      isStopped: () => false,
      readState: async ({ row }) => states.get(row.key) || {},
      start: async ({ row }) => {
        started.push(row.key);
        states.set(row.key, { job: { state: 'IMPORTED' } });
      },
      onStart: () => {},
      onResult: ({ row }, result) => results.push([row.key, result.state])
    }
  };
}

test('processes safe invoices in order and preserves legacy receipts and ambiguous attempts', async () => {
  const cases = {
    completed: { job: { state: 'IMPORTED' } },
    linked: { job: { state: 'TICKET_ALL_LINKED', ticketId: '12' } },
    manual: { job: { state: 'TICKET_READY', ticketId: '13', manualLinkRequired: true } },
    pending: { job: { state: 'CREATING_ORDER', ticketId: '14', createNhAttempt: {} } },
    resume: { job: { state: 'ORDER_READY', poId: 'existing' } },
    attempted: { job: { state: 'ORDER_READY', poId: 'existing', apiAttempt: {} } },
    pendingUpload: { job: { state: 'UPLOAD_UNCERTAIN' } },
    pendingCommit: { job: { state: 'COMPLETE_UNVERIFIED', poId: 'existing' } },
    draft: { job: { state: 'DRAFT_SAVED' } },
    legacyDone: { legacy: { state: 'IMPORT_COMPLETED' } },
    legacyDraft: { legacy: { state: 'DRAFT_SAVED' } },
    legacyPending: { legacy: { state: 'COMMIT_UNCONFIRMED' } },
    legacyCancelled: { legacy: { state: 'IMPORT_CANCELED' } },
    cancelled: { job: { state: 'CANCELLED' } },
    rejected: { job: { state: 'PNG_REJECTED' } }
  };
  const { options, started, results } = fixture(cases);
  const invoices = [...Object.keys(cases).map(invoice), { row: { key: 'missing' }, lines: [] }, invoice('new')];
  assert.equal(await runTendooImportBatch(invoices, options), invoices.length);
  assert.deepEqual(started, ['linked', 'resume', 'legacyCancelled', 'cancelled', 'rejected', 'new']);
  assert.deepEqual(Object.fromEntries(results), {
    completed: 'imported', linked: 'imported', manual: 'link', pending: 'review', resume: 'imported',
    attempted: 'review', pendingUpload: 'review', pendingCommit: 'review', draft: 'draft',
    legacyDone: 'imported', legacyDraft: 'draft', legacyPending: 'review', legacyCancelled: 'imported',
    cancelled: 'imported', rejected: 'imported', missing: 'error', new: 'imported'
  });
});

test('records results from worker state and continues after an invoice error', async () => {
  const { options, started, results, states } = fixture();
  const importInvoice = options.start;
  options.start = async (item, status) => {
    if (item.row.key === 'dropped') {
      states.set('dropped', { job: { state: 'UPLOAD_UNCERTAIN' } });
      throw Error('Mất kết nối');
    }
    if (item.row.key === 'ticket') {
      states.set('ticket', { job: { state: 'TICKET_READY', ticketId: '22', manualLinkRequired: true } });
      return;
    }
    if (item.row.key === 'no-receipt') {
      status('Đã gửi');
      return;
    }
    await importInvoice(item);
  };
  await runTendooImportBatch(['dropped', 'ticket', 'no-receipt', 'ok'].map(invoice), options);
  assert.deepEqual(results, [['dropped', 'review'], ['ticket', 'link'], ['no-receipt', 'error'], ['ok', 'imported']]);
  assert.deepEqual(started, ['ok']);
});

test('stops after the active invoice and records its confirmed outcome', async () => {
  const { options, started, results } = fixture();
  let stop = false;
  const importInvoice = options.start;
  options.start = async item => { stop = true; await importInvoice(item); };
  options.isStopped = () => stop;
  assert.equal(await runTendooImportBatch(['one', 'two'].map(invoice), options), 1);
  assert.deepEqual(started, ['one']);
  assert.deepEqual(results, [['one', 'imported']]);
});

test('halts future work when the queue or verified Tendoo store changes', async () => {
  const { options, started, results } = fixture();
  const importInvoice = options.start;
  options.start = async item => {
    if (item.row.key === 'mismatch') throw new TendooImportContextError('Cửa hàng đã đổi');
    await importInvoice(item);
  };
  await assert.rejects(runTendooImportBatch(['one', 'mismatch', 'three'].map(invoice), options), TendooImportContextError);
  assert.deepEqual(started, ['one']);
  assert.deepEqual(results, [['one', 'imported'], ['mismatch', 'error']]);
  options.checkQueue = async () => { throw new TendooImportContextError('MST đã đổi'); };
  await assert.rejects(runTendooImportBatch([invoice('four')], options), TendooImportContextError);
  assert.deepEqual(started, ['one']);
});

test('a second window cannot start single or batch work while the import lock is held', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let holding = false;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: {
    async request(name, options, work) {
      assert.equal(name, 'autotax-tendoo-batch-v1');
      assert.equal(options.ifAvailable, true);
      if (holding) return work(null);
      holding = true;
      try { return await work({}); } finally { holding = false; }
    }
  } } });
  try {
    await withTendooImportLock(async () => {
      await assert.rejects(withTendooImportLock(() => assert.fail('ran without lock')), /cửa sổ AutoTax khác/);
    });
    assert.equal(await withTendooImportLock(() => 'ok'), 'ok');
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
});
