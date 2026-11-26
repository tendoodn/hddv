import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const uuid = n => '12345678-1234-4234-8234-' + String(n).padStart(12, '0');
const userId = uuid(1), storeId = uuid(2), businessId = uuid(3);
const poId = uuid(4), supplierId = uuid(5), cashId = uuid(6), transactionId = uuid(7);
const mst = '0123456789', sellerMst = '1234567890', ticketId = '21', poCode = 'NH012';
const jobStore = 'autotax_ai_ticket_jobs_v1', receiptStore = 'autotax_demo_tendoo_draft_state_v10';
const key = JSON.stringify([userId, mst, 'invoice', sellerMst, 'TEST', '1']);
const sidePanel = { url: 'chrome-extension://autotax-test/index.html' };

const scripts = [
  'tendoo-ai-journal.js', 'tendoo-ai-order-state.js', 'tendoo-ai-money-r8.js',
  'tendoo-ai-api-native-build.js', 'tendoo-ai-upload-contract.js', 'tendoo-direct-api.js'
].map(file => [file, readFileSync(new URL('../extension/' + file, import.meta.url), 'utf8')]);

function setup({ amount = 500, state = 'TICKET_READY', linked = 2, losePut = false,
  loseCreate = false, loseExtraction = false, omitOrderReference = false } = {}) {
  let linkedCount = linked, remoteOrder = null, remoteTicket = 'ACTIVE', lock = Promise.resolve();
  const events = [];
  const supplier = { id: supplierId, business_id: businessId, contact_name: 'Nhà cung cấp thử',
    billing_info: { tax_code: sellerMst } };
  const baseOrder = { id: poId, purchase_order_code: poCode, business_id: businessId,
    purchase_order_status: 'processing', payment_status: 'un_paid', total_amount: amount };
  const line = { product_id: uuid(8), sku_id: uuid(9) + '_0', uom_id: uuid(10), quantity: 1, new_price: 500 };
  const pricingInput = { id: poId, created_po_at: '2026-11-26T02:00:00.000Z', po_details: [line] };
  const payment = { amount, transaction_id: transactionId, payment_method_id: cashId, payment_source_id: cashId };
  const local = {
    autotax_license_session_v1: { user: { id: userId } },
    [jobStore]: { [key]: { key, userId, mst, storeId, businessId, invoiceKey: 'invoice',
      sellerName: supplier.contact_name, sellerMst, fileName: 'test.png', invoiceTotal: 500,
      state, ...(state==='UPLOADING'?{}:{ticketId}) } }
  };
  const session = { autotax_tendoo_auth_session_v12417: {
    bearer: 'Bearer fixture-only-not-a-real-token', observedAt: Date.now(), businessId
  } };
  const response = payload => new Response(JSON.stringify(payload));
  const draft = () => ({ ...baseOrder, supplier_id: supplierId, supplier_info: supplier });
  const paid = () => ({ ...draft(), purchase_order_status: 'completed', payment_status: 'paid',
    transaction_id: transactionId, payments: [payment] });
  const fetch = async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    const method = options.method;
    const body = typeof options.body === 'string' ? JSON.parse(options.body) : null;
    events.push({ method, pathname, body, searchParams });
    if (pathname === '/user/v2/auth/info') return response({ data: {} });
    if (pathname === '/business/v3/stores/' + storeId)
      return response({ data: { id: storeId, store_phone: '0900000000' } });
    if (pathname.endsWith('/ai-extractions/upload')) return response({ data: { totalUploaded: 1,
      totalFailed: 0, uploadedImages: [{ s3Url: 'https://upload.example.test/test.png' }] } });
    if (pathname.endsWith('/ai-vouchers') && method === 'POST') return response({ voucherId: ticketId });
    if (pathname.endsWith('/ai-vouchers/' + ticketId)) {
      if (loseExtraction) throw Error('Đã ngắt kết nối khi đọc ticket');
      return response({ voucherId: ticketId, extractStatus: 'SUCCESS',
        totalProducts: 2, linkedProducts: linkedCount, status: remoteTicket,
        ...(remoteOrder && !omitOrderReference ? { appVoucherCode: remoteOrder.purchase_order_code, purchaseOrderId: remoteOrder.id } : {}) });
    }
    if (pathname.endsWith('/ai-vouchers/canceled')) {
      remoteTicket = 'CANCELED'; return response({ voucherId: ticketId, status: remoteTicket });
    }
    if (pathname.endsWith('/ai-vouchers/deleted')) {
      remoteTicket = 'DELETED'; return response({ voucherId: ticketId, status: remoteTicket });
    }
    if (pathname.endsWith('/ai-mappings/create-stock-in')) {
      remoteOrder = loseCreate ? draft() : { ...baseOrder };
      if (loseCreate) throw Error('Mất phản hồi POST tạo phiếu');
      return response({ data: remoteOrder });
    }
    if (pathname === '/warehouse/v2/purchase-orders/detail' ||
        pathname === '/warehouse/v2/purchase-orders/import-detail') return response({ data: remoteOrder });
    if (pathname.endsWith('/cancel-payment-preview')) {
      const settled = remoteOrder?.payment_status === 'paid';
      return response({ data: { show_payment_handling: settled, payments: settled ?
        [{ ...payment, payment_source_name: 'Tiền mặt' }] : [] } });
    }
    if (pathname.endsWith('/cancel') && method === 'PATCH') {
      remoteOrder = { ...remoteOrder, purchase_order_status: 'cancelled',
        ...(body.payment_handling==='cancel_original_payment'?
          { payment_status: 'payment_cancelled', refund_state: 'non_refund', refund_amount: 0, refund_payments: [] } : {}) };
      return response({ success: true });
    }
    if (pathname === '/business/v2/contacts') return response({ data: [supplier] });
    if (pathname === '/pricing/api/v2/calculate-purchase-order') return response({ data: {
      price_info: { total_amount_final: amount, total_amount: amount, tax_breakdowns: [] },
      po_details: [{ ...line, price_info: { total_amount_after_tax: amount, total_amount_before_tax: amount,
        pricing_calculated: amount, tax_amount_total: 0 }, tax_info: { rate: 0 } }]
    } });
    if (pathname === '/transaction/v2/fund-sources') return response({ data: [
      { id: cashId, business_id: businessId, is_active: true, fund_category: 'cash', is_default: true }
    ] });
    if (pathname.endsWith('/inbound/precheck')) return response({ data: { has_negative_quantity_stock: false } });
    if (pathname.endsWith('/inbound/' + poId) && method === 'PUT') {
      remoteOrder = body.order_status === 'completed' ? paid() : draft();
      if (losePut) throw Error('Mất phản hồi PUT lưu phiếu');
      return response({ success: true, data: { id: poId } });
    }
    throw Error('Unexpected ' + method + ' ' + pathname);
  };
  const storage = data => ({
    get: async name => ({ [name]: structuredClone(data[name]) }),
    set: async value => Object.assign(data, structuredClone(value)),
    remove: async name => { delete data[name]; }
  });
  const context = {
    URL, URLSearchParams, AbortSignal, FormData, Blob, atob, fetch, setTimeout,
    navigator: { locks: { request(_name, task) {
      const next = lock.then(task); lock = next.catch(() => {}); return next;
    } } },
    chrome: {
      storage: { local: storage(local), session: storage(session) },
      runtime: { getURL: path => new URL(path, sidePanel.url).href, sendMessage: async () => {} },
      tabs: {},
      webRequest: { onBeforeSendHeaders: { addListener() {} } }
    },
    AutoTaxTendooProducts: { create: () => ({}) },
    AutoTaxTendooFeatureGate: { requirePermission: async () => true },
    AutoTaxTendooIdentity: { scope() {}, phone: raw => raw,
      extract: () => ({ accountId: userId, storeId, businessId, storePhone: '0900000000' }),
      verify: async () => ({ ok: true }) },
    AutoTaxPdfNames: { parsePng: () => true },
    AutoTaxTendooHeadlessPricing: { fromCreatedOrder: () => pricingInput }
  };
  for (const [file, source] of scripts) runInNewContext(source, context, { filename: file });
  const invoke = (type, extra = {}) => context.AutoTaxTendooDirect.onAction(
    { type, userId, mst, jobKey: key, ...extra }, sidePanel);
  return { events, local, invoke, job: () => local[jobStore][key],
    setLinked: value => { linkedCount = value; }, setRemoteOrder: value => { remoteOrder = value; },
    draft, paid };
}

test('linked and exact total completes one paid order, confirmed by GET', async () => {
  const app = setup();
  const result = await app.invoke('autotax-ai-create-nh');
  assert.equal(result.finalState, 'IMPORTED');
  assert.equal(app.job().state, 'IMPORTED');
  const puts = app.events.filter(event => event.method === 'PUT');
  assert.equal(puts.length, 1);
  assert.equal(puts[0].body.order_status, 'completed');
  assert.equal(puts[0].body.payment_status, 'paid');
});

for (const losePut of [false, true]) {
  test(losePut ? 'lost PUT response is reconciled to the exact saved draft without repeat writes' :
    'one dong difference saves a draft and sends no payment', async () => {
    const app = setup({ amount: 501, losePut });
    const result = await app.invoke('autotax-ai-create-nh');
    assert.equal(result.finalState, 'DRAFT_SAVED');
    assert.equal(app.job().state, 'DRAFT_SAVED');
    assert.equal(app.job().amountDifference, 1);
    const puts = app.events.filter(event => event.method === 'PUT');
    assert.equal(puts.length, 1);
    assert.equal(puts[0].body.order_status, 'processing');
    assert.equal(puts[0].body.payment_status, 'un_paid');
    assert.equal(puts[0].body.payment_method_id, undefined);
  });
}

test('lost create response uses voucher and exact order readback, without a second POST or a PUT', async () => {
  const app = setup({ amount: 501, loseCreate: true });
  const result = await app.invoke('autotax-ai-create-nh');
  assert.equal(result.finalState, 'DRAFT_SAVED');
  assert.equal(app.job().poId, poId);
  assert.equal(app.events.filter(event => event.pathname.endsWith('/create-stock-in')).length, 1);
  assert.equal(app.events.some(event => event.method === 'PUT'), false);
});

test('an unobservable order stays locked and cannot trigger a replay', async () => {
  const app = setup({ amount: 501, loseCreate: true, omitOrderReference: true });
  await assert.rejects(app.invoke('autotax-ai-create-nh'), /Mất phản hồi POST/);
  assert.equal(app.job().state, 'CREATING_ORDER');
  assert.equal(app.job().createNhAttempt.status, 'UNCONFIRMED');
  await app.invoke('autotax-ai-reconcile-jobs', { jobKeys: [key] });
  assert.equal(app.job().poId, undefined);
  await assert.rejects(app.invoke('autotax-ai-create-nh', { manualTicketClick: true }), /không|Không/);
  assert.equal(app.events.filter(event => event.pathname.endsWith('/create-stock-in')).length, 1);
  assert.equal(app.events.some(event => event.method === 'PUT'), false);
});

test('missing SKU requires the explicit create action once all links are confirmed', async () => {
  const app = setup({ linked: 1 });
  assert.equal((await app.invoke('autotax-ai-create-nh')).incomplete, true);
  assert.equal(app.job().manualLinkRequired, true);
  assert.equal((await app.invoke('autotax-ai-create-nh', { manualTicketClick: true })).incomplete, true);
  app.setLinked(2);
  const checked = await app.invoke('autotax-ai-ticket-check');
  assert.equal(checked.allLinked, true);
  assert.equal(checked.autoEligible, false);
  assert.equal((await app.invoke('autotax-ai-create-nh')).ok, false);
  assert.equal((await app.invoke('autotax-ai-create-nh', { manualTicketClick: true })).finalState, 'IMPORTED');
  assert.equal(app.events.filter(event => event.pathname.endsWith('/create-stock-in')).length, 1);
});

test('a ticket ID survives network loss during extraction', async () => {
  const app = setup({ state: 'UPLOADING', loseExtraction: true });
  const bytes = Buffer.alloc(80);
  Buffer.from([137,80,78,71,13,10,26,10]).copy(bytes);
  bytes.write('IHDR', 12); bytes.writeUInt32BE(1200, 16); bytes.writeUInt32BE(1700, 20);
  const result = await app.invoke('autotax-ai-headless-start', {
    name: 'test.png', pngBase64: bytes.toString('base64')
  });
  assert.equal(result.ticketId, ticketId);
  assert.equal(app.job().state, 'TICKET_CREATED');
  assert.equal(app.job().ticketId, ticketId);
  assert.equal(app.events.some(event => event.pathname.endsWith('/create-stock-in')), false);
});

test('cancellation restores eligibility after proof for ticket, draft and original cash payment', async () => {
  const standalone = setup();
  await assert.rejects(standalone.invoke('autotax-ai-ticket-cancel', { confirmTicketId: ticketId }));
  await standalone.invoke('autotax-ai-ticket-cancel', { confirmTicketId: ticketId, confirmCancel: true });
  assert.equal(standalone.job().state, 'CANCELLED');

  const app = setup({ amount: 501 });
  await app.invoke('autotax-ai-create-nh');
  assert.equal((await app.invoke('autotax-ai-order-cancel', {
    confirmPoCode: poCode, confirmCancel: true, confirmAction: 'cancel-unpaid'
  })).cancelled, true);
  assert.equal(app.job().state, 'CANCELLED');

  const paid = setup();
  await paid.invoke('autotax-ai-create-nh');
  const deleted = await paid.invoke('autotax-ai-order-cancel-paid-original', {
    confirmPoCode: poCode, confirmCancel: true, confirmAction: 'cancel-paid-original'
  });
  assert.equal(deleted.originalPaymentCancelled, true);
  assert.equal(paid.events.find(event => event.method === 'PATCH').body.payment_handling, 'cancel_original_payment');
  assert.equal(paid.job().state, 'CANCELLED');
});

test('readback updates external changes using only GET and keeps canceled paid jobs locked without voucher proof', async () => {
  const app = setup();
  app.local[jobStore][key].state = 'DRAFT_SAVED';
  Object.assign(app.local[jobStore][key], { poId, poCode, intent: 'DRAFT' });
  const legacyKey = [userId, mst, 'old'].join('::');
  app.local[receiptStore] = { [legacyKey]: { poId, poCode, accountId: userId, storeId, businessId, state: 'DRAFT_SAVED' } };
  app.setRemoteOrder(app.paid());
  await app.invoke('autotax-ai-reconcile-jobs', { jobKeys: [key, key], legacyKeys: ['old'] });
  assert.equal(app.job().state, 'IMPORTED');
  assert.equal(app.local[receiptStore][legacyKey].state, 'IMPORT_COMPLETED');

  app.setRemoteOrder({ ...app.paid(), purchase_order_status: 'cancelled', payment_status: 'un_paid' });
  await app.invoke('autotax-ai-reconcile-jobs', { jobKeys: [key] });
  assert.equal(app.job().state, 'CANCEL_UNVERIFIED');
  app.setRemoteOrder({ ...app.paid(), purchase_order_status: 'cancelled', payment_status: 'payment_cancelled',
    refund_state: 'non_refund', refund_amount: 0, refund_payments: [] });
  await app.invoke('autotax-ai-reconcile-jobs', { jobKeys: [key] });
  assert.equal(app.job().state, 'CANCELLED');
  assert.equal(app.events.every(event => event.method === 'GET'), true);
});
