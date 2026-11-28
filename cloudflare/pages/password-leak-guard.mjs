// AutoTax account passwords only. Data source: Have I Been Pwned (https://haveibeenpwned.com/Passwords).
// SHA-1 is used only for the range lookup, never for password storage.
export class PasswordGuardError extends Error {
  constructor(code) { super(code); this.name = 'PasswordGuardError'; this.code = code; }
}
export async function assertUnleakedPassword(password, {fetcher = fetch, timeoutMs = 5000} = {}) {
  if (typeof password !== 'string' || !password.length || password.length > 1024) {
    throw new PasswordGuardError('invalid_password');
  }
  const bytes = new TextEncoder().encode(password);
  let hash;
  try {
    hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', bytes)), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  } finally { bytes.fill(0); }
  const prefix = hash.slice(0, 5), suffix = hash.slice(5);
  let text;
  try {
    const signal = AbortSignal.timeout(timeoutMs);
    const response = await fetcher('https://api.pwnedpasswords.com/range/' + prefix, {
      method: 'GET', headers: {'Add-Padding': 'true', 'Accept': 'text/plain'}, redirect: 'error', signal,
    });
    if (!response.ok || !response.body) throw Error('upstream');
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', {fatal: true});
    let total = 0;
    text = '';
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 131072) throw Error('oversize');
        text += decoder.decode(value, {stream: true});
      }
      text += decoder.decode();
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally { reader.releaseLock(); }
  } catch { throw new PasswordGuardError('password_check_unavailable'); }
  const lines = text.trimEnd().split(/\r?\n/);
  if (!lines.length || lines.length < 1) throw new PasswordGuardError('password_check_unavailable');
  let leaked = false;
  const seen = new Set();
  for (const line of lines) {
    const match = /^([0-9A-F]{35}):([0-9]{1,16})$/i.exec(line);
    if (!match) throw new PasswordGuardError('password_check_unavailable');
    const key = match[1].toUpperCase();
    if (seen.has(key)) throw new PasswordGuardError('password_check_unavailable');
    seen.add(key);
    if (key === suffix && /[1-9]/.test(match[2])) leaked = true;
  }
  if (leaked) throw new PasswordGuardError('password_leaked');
}
