import {assertUnleakedPassword, PasswordGuardError} from './password-leak-guard.mjs';
// Staging-only candidate. Do not widen to production before rate limit, captcha,
// Auth SDK/session behavior, and environment isolation have been verified.
const STAGING_AUTH = 'https://vzunqerkttcctnxzmfot.supabase.co';
const MAX_BYTES = 32768;
const ERRORS = {
  password_leaked: 'Mật khẩu này đã xuất hiện trong dữ liệu bị rò rỉ. Vui lòng chọn mật khẩu khác.',
  password_check_unavailable: 'Chưa kiểm tra được độ an toàn của mật khẩu. Vui lòng thử lại.',
  invalid_password: 'Mật khẩu không hợp lệ.',
};
async function readJson(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '') || request.headers.has('content-encoding') || !request.body) throw Error('invalid body');
  if (Number(request.headers.get('content-length') || 0) > MAX_BYTES) throw Error('oversize');
  const reader = request.body.getReader(), decoder = new TextDecoder('utf-8', {fatal:true});
  let size = 0, text = '';
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw Error('oversize');
      text += decoder.decode(value, {stream:true});
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
}
export async function handlePasswordMutation(request, env, {fetcher = fetch} = {}) {
  const url = new URL(request.url), origin = request.headers.get('origin');
  const web = env.AUTOTAX_PASSWORD_WEB_ORIGIN;
  const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
  const allowed = origin === web || (env.AUTOTAX_PASSWORD_ADDON_ORIGIN && origin === env.AUTOTAX_PASSWORD_ADDON_ORIGIN);
  const reply = (code,status) => Response.json({code,msg:ERRORS[code] || code}, {status,headers});
  if (env.AUTOTAX_PASSWORD_GUARD_ENABLED !== 'staging-approved' ||
      url.origin !== web || !url.hostname.endsWith('.pages.dev') ||
      env.AUTOTAX_PASSWORD_SUPABASE_URL !== STAGING_AUTH ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.AUTOTAX_PASSWORD_SUPABASE_KEY || '')) return reply('password_guard_disabled',503);
  if (!allowed) return reply('origin_not_allowed',403);
  headers['Access-Control-Allow-Origin'] = origin;
  if (request.method === 'OPTIONS') return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, PUT, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info'}});
  const op = url.searchParams.get('op');
  const paths = {signup:'/auth/v1/signup',update:'/auth/v1/user',complete:'/functions/v1/autotax-admin-password-reset'};
  if (!Object.hasOwn(paths, op) || request.method !== (op === 'update' ? 'PUT' : 'POST')) return reply('unsupported_operation',405);
  const authorization = request.headers.get('authorization') || '';
  if (request.headers.get('apikey') !== env.AUTOTAX_PASSWORD_SUPABASE_KEY) return reply('auth_environment_mismatch',403);
  if (op !== 'signup' && !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization)) return reply('unauthorized',401);
  let input;
  try { input = await readJson(request); } catch { return reply('invalid_body',400); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return reply('invalid_body',400);
  if (op === 'complete' && (input.action !== 'complete' || Object.keys(input).some(k => !['action','new_password'].includes(k)))) return reply('unsupported_operation',400);
  const password = op === 'complete' ? input.new_password : input.password;
  try { await assertUnleakedPassword(password,{fetcher}); }
  catch (error) {
    const code = error instanceof PasswordGuardError ? error.code : 'password_check_unavailable';
    return reply(code,code === 'password_check_unavailable' ? 503 : 422);
  }
  const upstream = new URL(paths[op], STAGING_AUTH);
  if (op === 'signup') {
    const redirect = url.searchParams.get('redirect_to');
    if (redirect && redirect !== web + '/signin/' && redirect !== web + '/signin') return reply('invalid_redirect',400);
    if (redirect) upstream.searchParams.set('redirect_to',redirect);
  }
  try {
    const h = {'apikey':env.AUTOTAX_PASSWORD_SUPABASE_KEY,'Content-Type':'application/json'};
    if (op !== 'signup') h.authorization = authorization;
    const result = await fetcher(upstream.href,{method:request.method,headers:h,body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(15000)});
    return new Response(result.body,{status:result.status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
  } catch { return reply('auth_unavailable',503); }
}
