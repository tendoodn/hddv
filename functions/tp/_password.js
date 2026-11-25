// TP Office only. This key lives in Cloudflare Pages server secrets for HSTP.
const HSTP = 'https://qzqpsnbdyyginlplhacd.supabase.co';
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const output = (status, code) => Response.json({code}, {
  status, headers: {'Cache-Control': 'private, no-store'}
});

function validPassword(password) {
  return typeof password === 'string' && password.length >= 8 &&
    new TextEncoder().encode(password).length <= 72;
}

export async function onRequest({request, env}) {
  const key = env.TP_SUPABASE_PUBLISHABLE_KEY;
  const secret = env.TP_SUPABASE_AUTH_ADMIN_KEY;
  if (!key || !secret) return output(503, 'unavailable');
  if (!['GET', 'POST'].includes(request.method)) return output(405, 'method');
  if (request.method === 'POST' &&
      request.headers.get('Origin') !== new URL(request.url).origin) return output(403, 'origin');
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return output(401, 'session');
  const actorHeaders = {apikey: key, Authorization: auth, 'Content-Type': 'application/json'};
  try {
    const session = await fetch(HSTP + '/auth/v1/user', {headers: actorHeaders});
    if (!session.ok) return output(session.status >= 500 ? 502 : 401, 'session');
    const actor = await session.json();
    if (!UUID.test(actor.id)) return output(401, 'session');
    const gate = await fetch(HSTP + '/rest/v1/rpc/tp_password_gate_installed', {
      method: 'POST', headers: actorHeaders, body: '{}'
    });
    if (!gate.ok || await gate.json() !== true) return output(503, 'unavailable');
    if (request.method === 'GET') return output(200, 'ready');

    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return output(415, 'format');
    if (Number(request.headers.get('Content-Length')) > 2048) return output(413, 'size');
    const reader = request.body?.getReader();
    if (!reader) return output(400, 'format');
    const chunks = [];
    let size = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 2048) {
        await reader.cancel();
        return output(413, 'size');
      }
      chunks.push(value);
    }
    let body;
    try{body = JSON.parse(await new Blob(chunks).text());}catch{return output(400, 'format');}
    if (!body || !validPassword(body.password)) return output(400, 'password');

    let target;
    let metadata;
    if (body.action === 'issue') {
      if (!UUID.test(body.memberId) || body.memberId === actor.id) return output(400, 'member');
      const group = await fetch(HSTP + '/rest/v1/tp_members?select=group_id&role=eq.leader&user_id=eq.' +
        actor.id, {headers: actorHeaders});
      if (!group.ok) return output(502, 'upstream');
      const [membership] = await group.json();
      if (!membership) return output(403, 'role');
      const member = await fetch(HSTP + '/rest/v1/tp_members?select=user_id&role=eq.collaborator&group_id=eq.' +
        membership.group_id + '&user_id=eq.' + body.memberId, {headers: actorHeaders});
      if (!member.ok) return output(502, 'upstream');
      if (!(await member.json()).length) return output(404, 'member');
      target = body.memberId;
      metadata = {tp_password_reset_required: true};
    } else if (body.action === 'rotate') {
      if (actor.app_metadata?.tp_password_reset_required !== true) return output(403, 'not_required');
      if (!validPassword(body.temporary) || body.password === body.temporary) return output(400, 'new_password');
      const reauth = await fetch(HSTP + '/auth/v1/token?grant_type=password', {
        method: 'POST', headers: {apikey: key, 'Content-Type': 'application/json'},
        body: JSON.stringify({email: actor.email, password: body.temporary})
      });
      if (!reauth.ok) return output(reauth.status >= 500 ? 502 : reauth.status === 429 ? 429 : 401, 'temporary');
      const verified = await reauth.json();
      if (verified.user?.id !== actor.id || verified.user?.app_metadata?.tp_password_reset_required !== true)
        return output(403, 'not_required');
      target = actor.id;
      metadata = {tp_password_reset_required: null, tp_password_changed_after: new Date().toISOString()};
    } else return output(400, 'action');

    const adminHeaders = {apikey: secret, 'Content-Type': 'application/json'};
    // Legacy service-role JWTs need a Bearer header; new server secret keys use apikey.
    if (!secret.startsWith('sb_secret_')) adminHeaders.Authorization = 'Bearer ' + secret;
    const updated = await fetch(HSTP + '/auth/v1/admin/users/' + target, {
      method: 'PUT', headers: adminHeaders,
      body: JSON.stringify({password: body.password, app_metadata: metadata})
    });
    if (!updated.ok) {
      if (updated.status === 400 || updated.status === 422) return output(422, 'password_rejected');
      return output(updated.status === 429 ? 429 : 502, 'upstream');
    }
    return output(200, 'saved');
  } catch {
    return output(502, 'upstream');
  }
}
