/* Web Cloud XML staging client. The Pages binding verifies rights on each request. */
(() => {
  'use strict';
  const maxBytes = 5 * 1024 * 1024;
  const endpoint = '/api/cloud-xml';
  const mstPattern = /^(?:\d{10}|\d{12}|\d{13})$/;
  const shaPattern = /^[a-f0-9]{64}$/;
  const manifestSize = 8;
  const catalogSize = 32;
  const identityFields = ['kind', 'form', 'khmshdon', 'khhdon', 'shdon', 'nbmst', 'nmmst'];
  const text = value => String(value ?? '').trim();
  const normalizedMst = value => text(value).replace(/^(\d{10})-(\d{3})$/, '$1$2');
  const number = value => text(value).replace(/^0+(?=\d)/, '');
  const error = (message, xmlState, status) => Object.assign(Error(message), {xmlState, status});
  const connectionError = () => Object.assign(
    error('Chưa kiểm tra được trạng thái XML Cloud.', 'cloud_unavailable'), {retryOnReconnect: true});
  function invoiceKey(row, mst) {
    const kind = text(row.kind), form = text(row.form), series = text(row.khhdon).toUpperCase();
    const seller = normalizedMst(row.nbmst), buyer = normalizedMst(row.nmmst);
    const type = number(row.khmshdon), serial = number(row.shdon);
    if (!['sold', 'purchase'].includes(kind) || !['hddt', 'mtt'].includes(form) ||
        !/^[1-9]$/.test(type) || !/^[CK]\d{2}[TDLMNBGHX][A-Z]{2}$/.test(series) ||
        (series[3] === 'M') !== (form === 'mtt') || !/^\d{1,8}$/.test(text(row.shdon)) ||
        !mstPattern.test(seller) || (buyer && !mstPattern.test(buyer)) ||
        (kind === 'sold' ? seller : buyer) !== mst) {
      throw error('Chưa đủ định danh để kiểm tra XML Cloud.', 'cloud_identity_unavailable');
    }
    return [kind, form, type, series, serial, seller, buyer];
  }
  function checkScope(current) {
    if (!current()) throw error('Phiên đọc XML đã thay đổi.', 'cloud_cancelled');
  }
  async function readBytes(response) {
    if (!response.body) throw error('Cloud trả XML rỗng.', 'cloud_integrity');
    const reader = response.body.getReader(), chunks = [];
    let length = 0;
    try {
      for (;;) {
        const {done, value} = await reader.read().catch(() => { throw connectionError(); });
        if (done) break;
        length += value.byteLength;
        if (length > maxBytes) {
          await reader.cancel();
          throw error('XML Cloud vượt giới hạn 5 MB.', 'cloud_integrity');
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  }
  async function request(scope, current, getSession, params, options) {
    checkScope(current);
    const session = await getSession();
    checkScope(current);
    if (session?.user?.id !== scope.userId || !session.access_token) {
      throw error('Phiên AutoTax Cloud không còn hợp lệ.', 'cloud_denied', 401);
    }
    try {
      const response = await fetch(endpoint + '?' + params, {
        ...options, headers: {...options.headers, Authorization: 'Bearer ' + session.access_token},
        cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      checkScope(current);
      return response;
    } catch (cause) {
      checkScope(current);
      if (cause.xmlState) throw cause;
      throw connectionError();
    }
  }
  async function restore(scope, row, current, getSession, parse, {sha256: expectedSha, source: expectedSource} = {}) {
    const key = invoiceKey(row, scope.mst);
    const params = new URLSearchParams(expectedSha ?
      {mst: scope.mst, sha256: expectedSha, source: expectedSource} : {mst: scope.mst, identity: JSON.stringify(key)});
    const response = await request(scope, current, getSession, params, {method: 'GET'});
    if (!expectedSha && response.status === 403 && (await response.json().catch(() => null))?.error === 'cloud_never_enrolled') {
      checkScope(current);
      throw error('MST chưa từng có quyền XML Cloud.', 'cloud_never_enrolled', 403);
    }
    if (response.status === 404 && (await response.json().catch(() => null))?.error === 'not_found') {
      checkScope(current);
      return null;
    }
    if (response.status !== 200) {
      if (expectedSha && response.status === 409 && (await response.json().catch(() => null))?.error === 'cloud_source_changed') {
        checkScope(current);
        throw error('Kho XML Cloud đã thay đổi. Vui lòng thử lại.', 'cloud_source_changed', 409);
      }
      const denied = [401, 403].includes(response.status);
      throw error(denied ? 'Tài khoản chưa có quyền đọc XML Cloud cho MST này.' :
        'Chưa xác minh được XML trên Cloud.', denied ? 'cloud_denied' : 'cloud_unavailable', response.status);
    }
    const sha = response.headers.get('X-XML-SHA256') || '';
    const sequence = response.headers.get('X-XML-Sequence'), source = response.headers.get('X-XML-Source');
    const versioned = !expectedSha && (sequence !== null || source !== null);
    if (expectedSha && shaPattern.test(source || '') && source !== expectedSource)
      throw error('Kho XML Cloud đã thay đổi. Vui lòng thử lại.', 'cloud_source_changed');
    if (!shaPattern.test(sha) || (expectedSha && sha !== expectedSha) ||
        (expectedSha && (!shaPattern.test(source || '') || sequence !== null)) ||
        (versioned && (!/^[1-9]\d{0,15}$/.test(sequence || '') || !Number.isSafeInteger(Number(sequence)) ||
          !shaPattern.test(source || ''))) ||
        !/^application\/xml(?:;|$)/i.test(response.headers.get('Content-Type') || '')) {
      throw error('Cloud trả thông tin kiểm tra XML không hợp lệ.', 'cloud_integrity');
    }
    try {
      const bytes = await readBytes(response);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const calculated = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (!bytes.length || calculated !== sha) throw Error('digest');
      const xml = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
      if (/<!\s*(?:DOCTYPE|ENTITY)/i.test(xml)) throw Error('declaration');
      const invoice = parse(xml);
      const actual = invoiceKey({...invoice.head, kind: row.kind, form: row.form}, scope.mst);
      if ((expectedSha && text(invoice.head.shdon) !== text(row.shdon)) ||
          actual.some((value, index) => value !== key[index] &&
          !(!expectedSha && index === 6 && key[0] === 'sold' && !key[6]))) {
        throw Error('identity');
      }
      checkScope(current);
      return {...invoice, source: 'xml', xml: bytes, files: {'invoice.xml': bytes},
        diagnostics: {xml: 'cloud_restored', cloudSha256: sha,
          ...(versioned ? {cloudSeq:Number(sequence), cloudSource:source} : {})}};
    } catch (cause) {
      checkScope(current);
      if (cause.xmlState) throw cause;
      throw error('XML Cloud không vượt qua kiểm tra dữ liệu hóa đơn.', 'cloud_integrity');
    }
  }
  function rowFromStoredIdentity(identity, mst) {
    const invalid = () => error('Định danh XML Cloud không hợp lệ.', 'cloud_integrity');
    if (typeof identity !== 'string' || identity.length > 2048) throw invalid();
    let key;
    try { key = JSON.parse(identity); } catch { throw invalid(); }
    if (!Array.isArray(key) || key.length !== identityFields.length || key.some(part => typeof part !== 'string'))
      throw invalid();
    const row = Object.fromEntries(identityFields.map((field, index) => [field, key[index]]));
    invoiceKey(row, mst);
    return row;
  }
  // Tax status / signed day kept by Cloud for each invoice (not inside the XML).
  function cloudMeta(item) {
    const meta = {};
    if (Number.isInteger(item?.taxStatus) && item.taxStatus >= 0 && item.taxStatus <= 99) meta.taxStatus = item.taxStatus;
    if (catalogDay(item?.signedDay)) meta.signedDay = item.signedDay;
    return meta;
  }
  async function manifest(scope, after, current, getSession) {
    const params = new URLSearchParams({mst: scope.mst, view: 'manifest', after: String(after)});
    const response = await request(scope, current, getSession, params, {method: 'GET'});
    if ([401, 403].includes(response.status)) throw error('MST chưa có quyền Cloud.', 'cloud_denied', response.status);
    if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') || ''))
      throw error('Chưa đọc được danh sách XML Cloud.', 'cloud_unavailable', response.status);
    const body = await response.text().catch(() => { throw connectionError(); });
    checkScope(current);
    let page;
    try { page = JSON.parse(body); } catch { page = null; }
    let cursor = after;
    if (!page || !shaPattern.test(page.source || '') || typeof page.more !== 'boolean' ||
        !Array.isArray(page.items) || page.items.length > manifestSize ||
        (page.more && page.items.length !== manifestSize))
      throw error('Danh sách XML Cloud không hợp lệ.', 'cloud_integrity');
    const entries = page.items.map(item => {
      if (!Number.isSafeInteger(item?.seq) || item.seq <= cursor || !shaPattern.test(item?.sha256 || ''))
        throw error('Danh sách XML Cloud không hợp lệ.', 'cloud_integrity');
      cursor = item.seq;
      const row = rowFromStoredIdentity(item.identity, scope.mst);
      return {row, sha256: item.sha256, seq: item.seq, meta: cloudMeta(item)};
    });
    if (page.next !== cursor) throw error('Vị trí tải tiếp XML Cloud không hợp lệ.', 'cloud_integrity');
    return {entries, next: cursor, more: page.more, source: page.source};
  }
  function catalogCursor(value) {
    const match = typeof value === 'string' && /^(\d{4}-\d{2}-\d{2})\.([1-9]\d{0,15})\.([a-f0-9]{64})$/.exec(value);
    if (!match || !Number.isSafeInteger(Number(match[2]))) return null;
    return {day: match[1], seq: Number(match[2]), scope: match[3]};
  }
  const catalogDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  const compareCatalogPosition = (left, right) =>
    left.day === right.day ? left.seq - right.seq : left.day < right.day ? -1 : 1;
  async function catalog(scope, {from, to, after = null}, current, getSession) {
    const invalid = () => error('Danh sách XML Cloud theo kỳ không hợp lệ.', 'cloud_integrity');
    const start = after === null ? {day: from, seq: 0} : catalogCursor(after);
    if (!catalogDay(from) || !catalogDay(to) || from > to || !start || !catalogDay(start.day) ||
        start.day < from || start.day > to)
      throw invalid();
    const params = new URLSearchParams({mst: scope.mst, view: 'catalog', from, to});
    if (after !== null) params.set('after', after);
    const response = await request(scope, current, getSession, params, {method: 'GET'});
    if ([401, 403].includes(response.status)) throw error('MST chưa có quyền Cloud.', 'cloud_denied', response.status);
    if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') || ''))
      throw error('Chưa đọc được danh sách XML Cloud theo kỳ.', 'cloud_unavailable', response.status);
    const page = await response.json().catch(() => null);
    checkScope(current);
    if (!page || page.coverage !== 'unknown' || typeof page.more !== 'boolean' ||
        (!page.more && page.next !== null) || !Array.isArray(page.items) || page.items.length > catalogSize)
      throw invalid();
    let position = start;
    const entries = page.items.map(item => {
      if (!catalogDay(item?.issueDay) || item.issueDay < from || item.issueDay > to ||
          !Number.isSafeInteger(item.seq) || item.seq < 1 ||
          !Number.isSafeInteger(item.revision) || item.revision < 1 || !shaPattern.test(item.sha256 || ''))
        throw invalid();
      const next = {day: item.issueDay, seq: item.seq};
      if (compareCatalogPosition(next, position) <= 0) throw invalid();
      position = next;
      const {identity, sha256, seq, revision, issueDay} = item;
      return {identity, sha256, seq, revision, meta: cloudMeta(item),
        row: {...rowFromStoredIdentity(identity, scope.mst), issueDay, ...cloudMeta(item)}};
    });
    if (page.more) {
      const next = catalogCursor(page.next);
      if (!next || !catalogDay(next.day) || next.day < from || next.day > to ||
          compareCatalogPosition(next, start) <= 0 || compareCatalogPosition(next, position) < 0 ||
          (start.scope && next.scope !== start.scope)) throw invalid();
    }
    return {entries, next: page.next, more: page.more, coverage: page.coverage};
  }
  async function recover(scope, current, getSession, cache, parse) {
    const checkpoint = await cache.getCloudCursor(scope);
    const after = Number.isSafeInteger(checkpoint?.after) && checkpoint.after >= 0 ? checkpoint.after : 0;
    let page = await manifest(scope, after, current, getSession);
    if (after && page.source !== checkpoint.source) page = await manifest(scope, 0, current, getSession);
    let restored = 0;
    for (const {row, sha256, seq, meta} of page.entries) {
      const cached = await cache.getXml(scope, row, {matchLegacyIdentity: true});
      checkScope(current);
      const version=cached?.diagnostics;
      if (version?.cloudSource===page.source && version.cloudSeq===seq && version.cloudSha256===sha256) continue;
      const detail = await restore(scope, row, current, getSession, parse, {sha256, source: page.source});
      checkScope(current);
      if (detail) Object.assign(detail.diagnostics, {cloudSeq: seq, cloudSource: page.source});
      if (detail && Object.keys(meta).length) detail.cloudMeta = meta;
      if (!detail || !await cache.put(scope, row, detail, checkpoint))
        throw error('Chưa lưu được XML Cloud trên thiết bị.', 'cloud_unavailable');
      restored++;
    }
    checkScope(current);
    if ((page.entries.length || page.source !== checkpoint?.source) &&
        !await cache.putCloudCursor(scope, {after: page.next, source: page.source}, checkpoint))
      throw error('Chưa lưu được vị trí tải tiếp XML Cloud.', 'cloud_unavailable');
    return {restored, more: page.more};
  }
  async function neverEnrolled(scope, current, getSession) {
    const params = new URLSearchParams({mst: scope.mst, view: 'eligibility'});
    const response = await request(scope, current, getSession, params, {method:'GET'});
    const result = response.status === 403 && (await response.json().catch(() => null))?.error === 'cloud_never_enrolled';
    checkScope(current);
    return result;
  }
  async function upload(scope, bytes, current, getSession) {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maxBytes) return false;
    const params = new URLSearchParams({mst: scope.mst});
    const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
    checkScope(current);
    const response = await request(scope, current, getSession, params, {
      method: 'PUT', headers: {'Content-Type': 'application/xml'}, body: bytes,
    });
    if (![200, 201].includes(response.status) || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') || '')) return false;
    const receipt = await response.json().catch(() => null);
    checkScope(current);
    return !!receipt && receipt.sha256 === sha && Number.isSafeInteger(receipt.revision) && receipt.revision > 0 &&
      ((response.status === 201 && receipt.state === 'ready') || (response.status === 200 && receipt.state === 'unchanged'));
  }
  // Replace the stored original for the same invoice (used by "Đồng bộ").
  // Tries the current revision without reading the whole manifest; bounded.
  async function replace(scope, bytes, current, getSession, maxRevision = 6) {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maxBytes) return false;
    const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
    for (let revision = 0; revision <= maxRevision; revision++) {
      checkScope(current);
      const params = new URLSearchParams(revision ? {mst: scope.mst, replace: '1'} : {mst: scope.mst});
      const response = await request(scope, current, getSession, params, {
        method: 'PUT', headers: {'Content-Type': 'application/xml', 'X-Expected-Revision': String(revision)}, body: bytes,
      });
      if (response.status === 409) {
        const body = await response.json().catch(() => null);
        if (body?.error === 'revision_conflict') continue;
        return false;
      }
      if (![200, 201].includes(response.status)) return false;
      const receipt = await response.json().catch(() => null);
      checkScope(current);
      return !!receipt && receipt.sha256 === sha && Number.isSafeInteger(receipt.revision) && receipt.revision > 0;
    }
    return false;
  }
  // Send Tax status + signed day for invoices already stored on Cloud (best effort,
  // batches of 40: D1 free plan allows 50 queries per invocation). The Worker ignores identities it does not hold.
  async function putMeta(scope, items, current, getSession) {
    const clean = [];
    for (const item of Array.isArray(items) ? items : []) {
      let identity;
      try { identity = JSON.stringify(invoiceKey(item.row, scope.mst)); } catch { continue; }
      const meta = cloudMeta(item);
      if (Object.keys(meta).length) clean.push({identity, ...meta});
    }
    let stored = 0;
    for (let index = 0; index < clean.length; index += 40) {
      const params = new URLSearchParams({mst: scope.mst, view: 'meta'});
      const response = await request(scope, current, getSession, params, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({items: clean.slice(index, index + 40)}),
      });
      if (response.status !== 200) return stored;
      stored += Number((await response.json().catch(() => null))?.stored) || 0;
      checkScope(current);
    }
    return stored;
  }
  async function usage(scope, current, getSession) {
    if (!mstPattern.test(scope.mst)) throw error('Chọn mã số thuế để xem dung lượng.', 'cloud_identity_unavailable');
    const params = new URLSearchParams({mst: scope.mst, view: 'usage'});
    const response = await request(scope, current, getSession, params, {method: 'GET'});
    if ([401, 403].includes(response.status))
      throw error('Tài khoản chưa có quyền Cloud cho mã số thuế này.', 'cloud_denied', response.status);
    if (response.status !== 200 || !/^application\/json(?:;|$)/i.test(response.headers.get('Content-Type') || ''))
      throw error('Chưa đọc được dung lượng Cloud. Vui lòng thử lại.', 'cloud_unavailable', response.status);
    const data = await response.json().catch(() => null);
    checkScope(current);
    if (!data || !Number.isSafeInteger(data.allocatedBytes) || !Number.isSafeInteger(data.limitBytes) ||
        data.allocatedBytes < 0 || data.limitBytes < data.allocatedBytes || typeof data.warning !== 'boolean')
      throw error('Cloud trả thông tin dung lượng không hợp lệ.', 'cloud_integrity');
    return data;
  }
  const amount = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 2});
  const formatBytes = bytes => bytes >= 1e9 ? amount.format(bytes / 1e9) + ' GB' :
    bytes >= 1e6 ? amount.format(bytes / 1e6) + ' MB' :
    bytes >= 1e3 ? amount.format(bytes / 1e3) + ' KB' : amount.format(bytes) + ' B';
  // Per-account usage cache (5 min) shared by the MST list label and the usage popup.
  const usageCache = new Map(), USAGE_TTL = 5 * 60000;
  const usageKey = (userId, mst) => userId + '|' + mst;
  const appScope = () => window.WebInvoiceApp?.getCloudScope?.() || null;
  const appSession = async () => (await window.WebInvoiceApp.getClient().auth.getSession()).data?.session;
  function peekUsage(mst) {
    const userId = appScope()?.userId;
    const hit = userId && usageCache.get(usageKey(userId, mst));
    return hit && Date.now() - hit.at < USAGE_TTL ? hit.data : null;
  }
  let usageQueue = Promise.resolve();
  function requestUsage(msts) {
    const userId = appScope()?.userId;
    if (!userId || !window.WebInvoiceApp?.getClient) return usageQueue;
    const wanted = [...new Set(msts)].filter(mst => mstPattern.test(mst) && !peekUsage(mst));
    if (!wanted.length) return usageQueue;
    usageQueue = usageQueue.then(async () => {
      let changed = false;
      for (const mst of wanted) {
        if (appScope()?.userId !== userId || peekUsage(mst)) continue;
        try {
          const data = await usage({userId, mst}, () => appScope()?.userId === userId, appSession);
          usageCache.set(usageKey(userId, mst), {at: Date.now(), data});
          changed = true;
        } catch { /* label keeps the entitlement text */ }
      }
      if (changed) document.dispatchEvent(new CustomEvent('autotax-cloud-status'));
    });
    return usageQueue;
  }
  let usageRequest = 0;
  // Cloud is billed per account. Only the account summary belongs in this dialog.
  function cloudExpiryLabel(statuses) {
    const dates = [...new Set(statuses.filter(s => s?.state === 'active' && Number.isSafeInteger(s.expiresAt) && s.expiresAt > 0).map(s => s.expiresAt))];
    if (dates.length !== 1) return 'Thời hạn gói Cloud: Chưa xác minh';
    return 'Thời hạn gói Cloud: đến ' + new Intl.DateTimeFormat('vi-VN', {
      day:'2-digit', month:'2-digit', year:'numeric', timeZone:'Asia/Ho_Chi_Minh'
    }).format(dates[0]);
  }
  function openUsage(msts) {
    const app = window.WebInvoiceApp;
    const dialog = document.getElementById('autotaxCloudUsageDialog');
    if (!app?.getCloudScope || !dialog?.showModal || !Array.isArray(msts)) return false;
    const scope = app.getCloudScope();
    if (!scope) return false;
    const list = [...new Set(msts)].filter(mst => mstPattern.test(mst));
    const accountLabel = document.getElementById('autotaxCloudUsageAccount');
    const expiry = document.getElementById('autotaxCloudUsageExpiry');
    const meter = document.getElementById('autotaxCloudUsageMeter');
    const status = document.getElementById('autotaxCloudUsageStatus');
    const requestId = ++usageRequest;
    meter.hidden = true;
    accountLabel.textContent = 'Tài khoản';
    expiry.textContent = 'Thời hạn gói Cloud: Chưa xác minh';
    status.textContent = !scope.userId ? 'Đăng nhập để xem dung lượng Cloud.' : 'Đang kiểm tra dung lượng…';
    if (!dialog.open) dialog.showModal();
    if (!scope.userId) return true;
    const current = () => dialog.open && requestId === usageRequest && app.getCloudScope()?.userId === scope.userId;
    void (async () => {
      // Resolve all personal MSTs in bounded chunks; no shared MST storage is counted.
      const resolver = window.AutoTaxCloudStatus;
      for (let i=0;i<list.length;i+=10) {
        if (!current()) return;
        const chunk=list.slice(i,i+10);
        await resolver?.request?.(chunk);
        if (!current()) return;
        // Another request may have been in flight when this popup was opened.
        if (chunk.some(mst => !resolver?.peek?.(mst))) await resolver?.request?.(chunk);
      }
      if (!current()) return;
      const statuses=list.map(mst => ({mst, value:resolver?.peek?.(mst)}));
      const active=statuses.filter(x=>x.value?.state==='active');
      expiry.textContent=cloudExpiryLabel(active.map(x=>x.value));
      accountLabel.textContent='Tài khoản · '+active.length+' MST có Cloud';
      const unresolved=statuses.some(x=>!x.value || x.value.state==='unknown');
      if (!active.length) {
        status.textContent=unresolved?'Chưa xác minh được quyền Cloud. Vui lòng thử lại.':'Chưa có MST nào đang dùng Cloud.';
        return;
      }
      let used=0,limit=0,failed=0;
      for (const {mst} of active) {
        if (!current()) return;
        try {
          const data=peekUsage(mst)||await usage({userId:scope.userId,mst},current,appSession);
          if (!current()) return;
          usageCache.set(usageKey(scope.userId,mst),{at:Date.now(),data});
          used+=data.allocatedBytes;
          limit=Math.max(limit,data.limitBytes);
        } catch {failed++;}
      }
      if (!current()) return;
      if (failed || unresolved) {
        status.textContent=failed===active.length?'Chưa đọc được dung lượng Cloud. Vui lòng thử lại.':'Chưa đủ dữ liệu để xác định tổng dung lượng. Vui lòng thử lại.';
      } else {
        if (limit>0) {meter.max=limit;meter.value=Math.min(used,limit);meter.hidden=false;}
        status.textContent='Tổng đã dùng '+formatBytes(used)+' / '+formatBytes(limit)+' (gói Cloud)'+
          (limit>0&&used>=limit*.9?' · Dung lượng gần đầy.':'');
      }
      document.dispatchEvent(new CustomEvent('autotax-cloud-status'));
    })().catch(()=>{if(current())status.textContent='Chưa đọc được dung lượng Cloud. Vui lòng thử lại.';});
    return true;
  }
  const identity = (scope, row) => JSON.stringify(invoiceKey(row, scope.mst));
  window.AutoTaxCloudXml = Object.freeze({identity, restore, upload, replace, recover, catalog, putMeta, usage, openUsage, peekUsage, requestUsage, formatBytes, neverEnrolled});
})();
