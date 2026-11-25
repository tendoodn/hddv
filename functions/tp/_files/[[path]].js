const HSTP = 'https://qzqpsnbdyyginlplhacd.supabase.co';
const SLOTS = ['cccd_front', 'cccd_back', 'gpkd'];
const MAX_BYTES = 10 * 1024 * 1024;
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

async function access(request, key, id, write) {
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return reply(401);
  const options = {headers: {apikey: key, Authorization: auth}};
  const user = await fetch(HSTP + '/auth/v1/user', options);
  if (user.status === 401 || user.status === 403) return reply(401);
  if (!user.ok) return reply(502);
  const {id: userId} = await user.json();
  if (!UUID.test(userId)) return reply(401);

  // Forward the user's token so the existing HSTP row policies apply.
  const recordResponse = await fetch(HSTP + '/rest/v1/tp_records?id=eq.' + id +
    '&select=group_id,status,created_by', options);
  if (!recordResponse.ok) return reply(502);
  const [record] = await recordResponse.json();
  if (!record) return reply(404);
  const membership = await fetch(HSTP + '/rest/v1/tp_members?user_id=eq.' + userId +
    '&group_id=eq.' + record.group_id + '&select=role', options);
  if (!membership.ok) return reply(502);
  const [member] = await membership.json();
  if (!member || (member.role !== 'leader' &&
    (record.created_by !== userId || (write && record.status !== 'pending')))) return reply(403);
  return record.group_id + '/' + id + '/';
}

export async function onRequest({request, env, params}) {
  const [id, slot, extra] = params.path ?? [];
  if (!UUID.test(id) || extra !== undefined || (slot && !SLOTS.includes(slot))) return reply(404);
  const {method} = request;
  if (!['GET', 'PUT', 'DELETE'].includes(method) || (method === 'PUT' && !slot)) return reply(405);
  const bucket = env.TP_DOCUMENTS;
  const key = env.TP_SUPABASE_PUBLISHABLE_KEY;
  if (!bucket || !key) return reply(503);

  try {
    const prefix = await access(request, key, id, method !== 'GET');
    if (prefix instanceof Response) return prefix;
    if (method === 'GET' && !slot) {
      const entries = await Promise.all(SLOTS.map(kind => bucket.head(prefix + kind)));
      return reply(200, SLOTS.filter((_, i) => entries[i]));
    }
    if (method === 'GET') {
      const object = await bucket.get(prefix + slot);
      if (!object) return reply(404);
      return new Response(object.body, {headers: {...headers, 'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream'}});
    }
    if (method === 'DELETE') {
      if (slot) {
        await bucket.delete(prefix + slot);
        return reply(204);
      }

      const paths = SLOTS.map(kind => prefix + kind);
      const auth = {apikey: key, Authorization: request.headers.get('Authorization')};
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
      // Catch a put that finished between the first R2 delete and the row deletion.
      await bucket.delete(paths);
      return reply(204);
    }

    const bytes = await boundedBody(request);
    if (!bytes) return reply(413);
    const type = bytes.length >= 8 ? fileType(bytes) : undefined;
    if (!type || (type === 'application/pdf' && slot !== 'gpkd')) return reply(415);
    const beforeWrite = await access(request, key, id, true);
    if (beforeWrite instanceof Response) return beforeWrite;
    await bucket.put(prefix + slot, bytes, {httpMetadata: {contentType: type}});
    return reply(204);
  } catch {
    return reply(502);
  }
}
