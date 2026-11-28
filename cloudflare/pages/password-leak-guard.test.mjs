import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {assertUnleakedPassword} from './password-leak-guard.mjs';
const password = 'password'; // Synthetic public fixture only.
const hash = createHash('sha1').update(password).digest('hex').toUpperCase();
const suffix = hash.slice(5), other = 'A'.repeat(35);
const ok = body => async () => new Response(body);
test('reject leaked, send only prefix and request padding', async () => {
  await assert.rejects(assertUnleakedPassword(password, {fetcher: async (url, options) => {
    assert.equal(url, 'https://api.pwnedpasswords.com/range/' + hash.slice(0,5));
    assert.equal(options.headers['Add-Padding'], 'true');
    assert.equal(options.redirect, 'error');
    assert.equal(options.body, undefined);
    return new Response(suffix + ':12\r\n' + other + ':0');
  }}), {code:'password_leaked'});
});
test('zero-count padding does not reject', () => assertUnleakedPassword(password,{fetcher:ok(suffix + ':0\n' + other + ':3')}));
test('no match allows mutation', () => assertUnleakedPassword(password,{fetcher:ok(other + ':42')}));
test('unicode is hashed as UTF-8 without trimming', async () => {
  const sample = ' Mật khẩu thử nghiệm! ';
  const h = createHash('sha1').update(sample).digest('hex').toUpperCase();
  await assert.rejects(assertUnleakedPassword(sample,{fetcher:async url => {
    assert.equal(url.endsWith(h.slice(0,5)), true); return new Response(h.slice(5)+':1');
  }}), {code:'password_leaked'});
});
test('upstream HTTP, invalid response, duplicate, empty, oversize, network failures fail closed', async () => {
  for (const fetcher of [async()=>new Response('',{status:503}),ok('<html>'),ok(''),ok(other+':1\n'+other+':0'),ok('X'.repeat(131073)),async()=>{throw Error('network')}]) {
    await assert.rejects(assertUnleakedPassword(password,{fetcher}),{code:'password_check_unavailable'});
  }
});
test('invalid input never reaches upstream', async () => {
  for (const input of [null,'','a'.repeat(1025)]) await assert.rejects(assertUnleakedPassword(input,{fetcher:()=>assert.fail('unexpected request')}),{code:'invalid_password'});
});
