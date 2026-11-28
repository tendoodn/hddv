const HSTP = 'https://qzqpsnbdyyginlplhacd.supabase.co';
const SLOTS = {
  record: ['cccd_front', 'cccd_back', 'gpkd'],
  school: ['phu_luc', 'phieu_yeu_cau', 'qd_ht'],
  teacher: ['cccd_front', 'cccd_back'],
  // Each TP member's own comparison signature ("Cài đặt hồ sơ").
  profile: ['signature']
};
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;
const MAX_BUCKET_BYTES = 9_500_000_000;
const WRITE_LOCK = '_tp/quota-write-lock';
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff'
};

function reply(status, data) {
  return data === undefined
    ? new Response(null, {status, headers})
    : Response.json(data, {status, headers});
}

function fileType(bytes) {
  const starts = (...values) => values.every((value, i) => bytes[i] === value);
  const text = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
  if (starts(255, 216, 255)) return 'image/jpeg';
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (text(0, 5) === '%PDF-') return 'application/pdf';
}

async function boundedBody(request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > MAX_BYTES) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

async function access(request, key, entity, id, write) {
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return reply(401);
  const options = {headers: {apikey: key, Authorization: auth}};
  const user = await fetch(HSTP + '/auth/v1/user', options);
  if (user.status === 401 || user.status === 403) return reply(401);
  if (!user.ok) return reply(502);
  const {id: userId} = await user.json();
  if (!UUID.test(userId)) return reply(401);

  if (entity === 'profile') {
    // A signature belongs to its owner only; leaders cannot read or replace it.
    if (id !== userId) return reply(403);
    const membership = await fetch(HSTP + '/rest/v1/tp_members?user_id=eq.' + userId + '&select=role', options);
    if (!membership.ok) return reply(502);
    if (!(await membership.json()).length) return reply(403);
    return 'profile/' + userId + '/';
  }

  // The user's token applies HSTP policies to the requested record and school.
  const source = {
    record: 'tp_records?select=group_id,status,created_by',
    school: 'tp_mysign_schools?select=group_id,created_by',
    teacher: 'tp_mysign_teachers?select=school:tp_mysign_schools!inner(group_id,created_by)'
  };
  const recordResponse = await fetch(HSTP + '/rest/v1/' + source[entity] + '&id=eq.' + id, options);
  if (!recordResponse.ok) return reply(502);
  const [row] = await recordResponse.json();
  const record = entity === 'teacher' ? row?.school : row;
  if (!record) return reply(404);
  const membership = await fetch(HSTP + '/rest/v1/tp_members?user_id=eq.' + userId +
    '&group_id=eq.' + record.group_id + '&select=role', options);
  if (!membership.ok) return reply(502);
  const [member] = await membership.json();
  if (!member || (member.role !== 'leader' &&
    (record.created_by !== userId || (write && entity === 'record' && record.status !== 'pending')))) return reply(403);
  const prefix = record.group_id + '/';
  return prefix + (entity === 'record' ? '' : 'mysign/' + entity + '/') + id + '/';
}

async function withinQuota(bucket, replacementKey, incomingBytes) {
  let projectedBytes = incomingBytes;
  let cursor;
  do {
    const page = await bucket.list({cursor, limit: 1000});
    for (const object of page.objects) {
      if (object.key !== replacementKey) projectedBytes += object.size;
    }
    if (projectedBytes > MAX_BUCKET_BYTES) return false;
    cursor = page.truncated ? page.cursor : undefined;
    if (page.truncated && !cursor) throw new Error('Missing R2 listing cursor');
  } while (cursor);
  return true;
}

async function withWriteLock(bucket, operation) {
  // A conditional create coordinates uploads and deletions across Pages instances.
  const lock = await bucket.put(WRITE_LOCK, '', {
    onlyIf: new Headers({'If-None-Match': '*'})
  });
  if (!lock) return reply(409, {code: 'storage_busy'});
  // If an operation throws, its write may still commit. Preserve the lock
  // in that case so another request cannot admit bytes against an uncertain state.
  const result = await operation();
  await bucket.delete(WRITE_LOCK);
  return result;
}

export async function onRequest({request, env, params}) {
  const path = params.path ?? [];
  const entity = ['school', 'teacher', 'profile'].includes(path[0]) ? path[0] : 'record';
  const [id, slot, extra] = entity === 'record' ? path : path.slice(1);
  const slots = SLOTS[entity];
  if (!UUID.test(id) || extra !== undefined || (slot && !slots.includes(slot))) return reply(404);
  const {method} = request;
  if (!['GET', 'PUT', 'DELETE'].includes(method) || (method === 'PUT' && !slot) ||
      (method === 'DELETE' && !slot && !['record','school'].includes(entity))) return reply(405);
  if (env.TP_R2_READ_ONLY === 'true' && method !== 'GET') {
    return reply(503, {code: 'storage_migration'});
  }
  const bucket = env.TP_DOCUMENTS;
  const key = env.TP_SUPABASE_PUBLISHABLE_KEY;
  if (!bucket || !key) return reply(503);

  try {
    const prefix = await access(request, key, entity, id, method !== 'GET');
    if (prefix instanceof Response) return prefix;
    if (method === 'GET' && !slot) {
      const entries = await Promise.all(slots.map(kind => bucket.head(prefix + kind)));
      return reply(200, slots.filter((_, i) => entries[i]));
    }
    if (method === 'GET') {
      const object = await bucket.get(prefix + slot);
      if (!object) return reply(404);
      return new Response(object.body, {headers: {...headers, 'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream', ...(object.httpEtag?{'ETag':object.httpEtag}:{}), 'X-TP-Scan-State':object.customMetadata?.scan==='v1'?'v1':'raw'}});
    }
    if (method === 'DELETE') return await withWriteLock(bucket, async () => {
      const current = await access(request, key, entity, id, true);
      if (current instanceof Response) return current;
      if (slot) {
        await bucket.delete(prefix + slot);
        return reply(204);
      }

      if (entity === 'school') {
        const auth = {apikey: key, Authorization: request.headers.get('Authorization')};
        const teachers = await fetch(HSTP + '/rest/v1/tp_mysign_teachers?school_id=eq.' + id + '&select=id&limit=1', {headers:auth});
        if (!teachers.ok) return reply(502);
        if ((await teachers.json()).length) return reply(409,{code:'school_has_teachers'});
        // FK restrict and RLS recheck concurrent inserts/authorization before removing documents.
        const removed = await fetch(HSTP + '/rest/v1/tp_mysign_schools?id=eq.' + id + '&select=id', {
          method:'DELETE',headers:{...auth,Prefer:'return=representation'}
        });
        if (removed.status===409) return reply(409,{code:'school_has_teachers'});
        if (!removed.ok) return reply(502);
        if (!(await removed.json()).length) return reply(409,{code:'school_has_teachers'});
        await bucket.delete(slots.map(kind=>current+kind));
        return reply(204);
      }
      const paths = slots.map(kind => prefix + kind);
      const auth = {apikey: key, Authorization: request.headers.get('Authorization')};
      const financial = await fetch(HSTP + '/rest/v1/tp_records?id=eq.' + id + '&select=paid_amount', {headers:auth});
      if (!financial.ok) return reply(502);
      const [balance] = await financial.json();
      if (!balance || Number(balance.paid_amount)>0) return reply(409,{code:'record_has_payment'});
      const legacy = await fetch(HSTP + '/storage/v1/object/tp-private-files', {
        method: 'DELETE',
        headers: {...auth, 'Content-Type': 'application/json'},
        body: JSON.stringify({prefixes: paths})
      });
      if (!legacy.ok) return reply(502);

      await bucket.delete(paths);
      const removed = await fetch(HSTP + '/rest/v1/tp_records?id=eq.' + id + '&select=id', {
        method: 'DELETE',
        headers: {...auth, Prefer: 'return=representation'}
      });
      if (!removed.ok) return reply(502);
      if (!(await removed.json()).length) return reply(409);
      return reply(204);
    });

    const bytes = await boundedBody(request);
    if (!bytes || (entity === 'profile' && bytes.byteLength > MAX_SIGNATURE_BYTES)) return reply(413);
    const type = bytes.length >= 8 ? fileType(bytes) : undefined;
    if (!type || (entity === 'school' && type !== 'application/pdf') || (type === 'application/pdf' && (slot.startsWith('cccd_') || entity === 'profile'))) return reply(415);
    if (type === 'application/pdf' && bytes.byteLength > (slot === 'gpkd' ? 1000000 : 2000000)) return reply(413);
    return await withWriteLock(bucket, async () => {
      const objectKey = prefix + slot;
      const scanned=request.headers.get('X-TP-Scan-State')==='v1';
      const expected=request.headers.get('If-Match');
      // A crop can replace only the exact image reviewed, never a concurrent replacement.
      if(scanned){
        if(!['record','teacher'].includes(entity)||!['cccd_front','cccd_back','gpkd'].includes(slot)||type!=='image/png'||!expected)return reply(400);
        const previous=await bucket.head(objectKey);
        if(!previous||previous.httpEtag!==expected)return reply(412,{code:'document_changed'});
      }
      if (!await withinQuota(bucket, objectKey, bytes.byteLength))
        return reply(507, {code: 'storage_quota_exceeded'});

      const beforeWrite = await access(request, key, entity, id, true);
      if (beforeWrite instanceof Response) return beforeWrite;
      await bucket.put(objectKey, bytes, {httpMetadata: {contentType: type},customMetadata:scanned?{scan:'v1'}:{}});
      return reply(204);
    });
  } catch {
    return reply(502);
  }
}
