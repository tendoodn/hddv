const operations = new Set(['upload_ticket', 'create_order', 'save_order', 'cancel_order', 'cancel_paid_order', 'cancel_ticket', 'delete_ticket']);
const states = new Set(['TICKET_CREATED', 'LINKING_REQUIRED', 'TICKET_ALL_LINKED', 'ORDER_READY', 'DRAFT_SAVED', 'IMPORTED', 'TICKET_CANCELLED', 'CANCELLED']);
const settled = {
  upload_ticket: ['TICKET_CREATED', 'LINKING_REQUIRED', 'TICKET_ALL_LINKED', 'ORDER_READY', 'DRAFT_SAVED', 'IMPORTED'],
  create_order: ['ORDER_READY', 'DRAFT_SAVED', 'IMPORTED'],
  save_order: ['DRAFT_SAVED', 'IMPORTED'],
  cancel_order: ['CANCELLED'],
  cancel_paid_order: ['CANCELLED'],
  cancel_ticket: ['TICKET_CANCELLED', 'CANCELLED'],
  delete_ticket: ['CANCELLED'],
};
const actionable = {
  upload_ticket: [undefined, 'CANCELLED'],
  create_order: ['TICKET_ALL_LINKED'],
  save_order: ['ORDER_READY'],
  cancel_order: ['DRAFT_SAVED', 'ORDER_READY'],
  cancel_paid_order: ['IMPORTED'],
  cancel_ticket: ['TICKET_CREATED', 'LINKING_REQUIRED', 'TICKET_ALL_LINKED'],
  delete_ticket: ['TICKET_CANCELLED'],
};
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const mst = /^(?:\d{10}|\d{12}|\d{13})$/;
const ticket = /^\d{1,14}$/;
const code = /^[A-Za-z0-9_-]{1,64}$/;
const invoiceText = /^[^\x00-\x1f\x7f]{1,256}$/u;
const LEASE_MS = 60_000;

const conflict = () => Object.assign(new Error('journal_conflict'), {status: 409});

async function hash(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
}

export async function journalCoordinates(scope, identity) {
  const {subject, taxId, tendooAccountId, storeId, businessId} = scope;
  if (!mst.test(taxId) || ![subject, tendooAccountId, storeId, businessId].every(x => uuid.test(x))) {
    throw Object.assign(new Error('invalid_scope'), {status: 400});
  }
  let parts;
  try { parts = JSON.parse(identity); } catch { /* Invalid below. */ }
  if (!Array.isArray(parts) || parts.length !== 6 || parts[0] !== subject || parts[1] !== taxId ||
      !parts.slice(2).every(x => typeof x === 'string' && invoiceText.test(x))) {
    throw Object.assign(new Error('invalid_invoice'), {status: 400});
  }
  return Promise.all([hash([subject, taxId, tendooAccountId, storeId, businessId]), hash(parts)]);
}

function evidenceRecord(evidence) {
  const {state, ticketId, poId, poCode, originalPaymentId, manualLinkRequired} = evidence;
  const isOrder = ['ORDER_READY', 'DRAFT_SAVED', 'IMPORTED'].includes(state);
  if (!states.has(state) || !ticket.test(ticketId || '') ||
      (isOrder && (!uuid.test(poId) || !code.test(poCode))) ||
      (Boolean(poId) !== Boolean(poCode)) ||
      (poId && (!uuid.test(poId) || !code.test(poCode))) ||
      (originalPaymentId && !uuid.test(originalPaymentId))) {
    throw Object.assign(new Error('invalid_evidence'), {status: 400});
  }
  return {state, ticketId, ...(poId && {poId, poCode}), ...(originalPaymentId && {originalPaymentId}),
    manualLinkRequired: state === 'LINKING_REQUIRED' || manualLinkRequired === true};
}

export function createJournal(index, bucket, clock = Date.now, prefix = 'tendoo-journal/v1') {
  const sql = (query, ...params) => index.prepare(query).bind(...params);
  const readRow = key => sql('SELECT * FROM tendoo_journal WHERE scope_hash=? AND invoice_hash=?', ...key).first();
  const object = async row => {
    if (!row?.object_key) return null;
    const stored = await bucket.get(row.object_key);
    if (!stored) throw Object.assign(new Error('journal_unavailable'), {status: 503});
    return stored.json();
  };

  async function read(key) {
    const row = await readRow(key);
    return {version: row?.version ?? 0, pending: row?.phase === 'sent' ? row.operation : null, record: await object(row)};
  }

  async function proofContext(key) {
    const row = await readRow(key);
    if (!row || row.phase === 'claimed') throw conflict();
    return {version:row.version,pending:row.phase==='sent'?row.operation:null,
      sourceHash:row.source_hash,record:await object(row)};
  }

  async function bindUpload(key, version, attempt, sourceHash) {
    if (typeof sourceHash!=='string' || !/^[a-f0-9]{64}$/.test(sourceHash)) throw conflict();
    // An acknowledgment authorizes exactly one create-voucher request. A
    // lost acknowledgment leaves the operation pending rather than reissuing.
    const result = await sql(`UPDATE tendoo_journal SET version=version+1,source_hash=?
      WHERE scope_hash=? AND invoice_hash=? AND version=? AND attempt_id=?
      AND phase='sent' AND operation='upload_ticket' AND source_hash IS NULL
      RETURNING version`, sourceHash, ...key, version, attempt).first();
    if (!result) throw conflict();
    return result;
  }

  async function claim(key, version, operation, explicitIntent = false) {
    if (!operations.has(operation) || !Number.isSafeInteger(version) || version < 0) throw conflict();
    if (operation === 'create_order' && explicitIntent !== true) throw conflict();
    const now = clock(), attempt = crypto.randomUUID();
    const row = await readRow(key);
    if ((row?.version ?? 0) !== version || row?.phase === 'sent') throw conflict();
    const last = await object(row);
    if (!actionable[operation].includes(last?.state) || (operation === 'cancel_paid_order' && !last.originalPaymentId)) throw conflict();
    const result = await sql(`INSERT INTO tendoo_journal
      (scope_hash,invoice_hash,version,phase,operation,attempt_id,lease_until)
      SELECT ?,?,1,'claimed',?,?,? WHERE ?=0 OR EXISTS(
        SELECT 1 FROM tendoo_journal WHERE scope_hash=? AND invoice_hash=? AND version=?)
      ON CONFLICT (scope_hash,invoice_hash) DO UPDATE SET
        version=version+1,phase='claimed',operation=excluded.operation,
        attempt_id=excluded.attempt_id,lease_until=excluded.lease_until
      WHERE version=? AND (phase='idle' OR (phase='claimed' AND lease_until<=?))
      RETURNING version,lease_until`, ...key, operation, attempt, now + LEASE_MS, version, ...key, version, version, now).first();
    if (!result) throw conflict();
    return {version: result.version, leaseUntil: result.lease_until, attempt};
  }

  async function changeClaim(key, version, attempt, send) {
    const result = await sql(`UPDATE tendoo_journal SET version=version+1,phase=?,lease_until=0,
      operation=CASE WHEN ?=1 THEN operation END,
      attempt_id=CASE WHEN ?=1 THEN attempt_id END
      WHERE scope_hash=? AND invoice_hash=? AND version=? AND attempt_id=? AND phase='claimed'
      AND (?=0 OR lease_until>?) RETURNING version`, send ? 'sent' : 'idle', +send, +send,
      ...key, version, attempt, +send, clock()).first();
    if (!result) throw conflict();
    return result;
  }

  // Only trusted Tendoo readback may call publish. The caller must verify
  // that these identifiers belong to the same ticket/order and invoice.
  async function publish(key, version, evidence) {
    const row = await readRow(key);
    if (!row || row.version !== version || row.phase === 'claimed') throw conflict();
    const before = await object(row);
    const next = evidenceRecord(evidence);
    if (before?.state === 'CANCELLED' && before.ticketId === next.ticketId && next.state !== 'CANCELLED') throw conflict();
    if (before && before.ticketId !== next.ticketId &&
        (before.state !== 'CANCELLED' || row.operation !== 'upload_ticket' || row.phase !== 'sent')) throw conflict();
    if (before?.ticketId === next.ticketId && before.poId && next.poId !== before.poId) throw conflict();
    if (before?.state === 'IMPORTED' && !['IMPORTED','CANCELLED'].includes(next.state)) throw conflict();
    if (before?.state === 'DRAFT_SAVED' && !['DRAFT_SAVED','IMPORTED','CANCELLED'].includes(next.state)) throw conflict();
    if (before?.ticketId === next.ticketId && before.originalPaymentId &&
        next.originalPaymentId !== before.originalPaymentId) throw conflict();
    if (row.phase === 'sent' && !settled[row.operation]?.includes(next.state)) throw conflict();
    if (next.state === 'CANCELLED' && before?.state === 'IMPORTED' &&
        (!before.originalPaymentId || next.originalPaymentId !== before.originalPaymentId || evidence.originalPaymentCancelled !== true)) throw conflict();
    next.manualLinkRequired ||= before?.ticketId === next.ticketId && before.manualLinkRequired === true;
    if (before && row.phase==='idle' && ['state','ticketId','poId','poCode','originalPaymentId','manualLinkRequired']
        .every(field=>before[field]===next[field])) return {version:row.version,pending:null,record:before};
    const record = {...next, ...(row.operation && {operation:row.operation}), verifiedAt:clock()};
    const objectKey = prefix + '/' + key.join('/') + '/' + crypto.randomUUID() + '.json';
    const stored = await bucket.put(objectKey, JSON.stringify(record), {
      onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{contentType:'application/json'},
    });
    if (!stored) throw Object.assign(new Error('journal_unavailable'), {status: 503});
    const result = await sql(`UPDATE tendoo_journal SET version=version+1,phase='idle',operation=NULL,
      attempt_id=NULL,lease_until=0,source_hash=NULL,object_key=? WHERE scope_hash=? AND invoice_hash=? AND version=?
      RETURNING version`, objectKey, ...key, version).first();
    if (!result) throw conflict();
    return {version:result.version, pending:null, record};
  }

  return {read, proofContext, claim, markSent:(key,version,attempt)=>changeClaim(key,version,attempt,true),
    release:(key,version,attempt)=>changeClaim(key,version,attempt,false), bindUpload, publish};
}
