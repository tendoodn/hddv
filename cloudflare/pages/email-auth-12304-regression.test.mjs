// AutoTax 1.2.30.4 email-auth contract gate, no requests or user accounts.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=(file)=>readFileSync(new URL('../../docs/'+file,import.meta.url),'utf8');
const confirm=read('auth-email-templates/confirm-signup.html');
const reset=read('auth-email-templates/reset-password.html');
const verify=read('xac-nhan/index.html');
const account=read('web/account-modal.js');
const home=read('index.html');

test('Both auth emails use official origin and contain native Supabase OTP and TokenHash variables',()=>{
 for(const [kind,html] of [['email',confirm],['recovery',reset]]){
  assert(html.includes('https://tracuuhoadon.top/xac-nhan/?type='+kind+'&amp;token_hash={{ .TokenHash }}'));
  assert(html.includes('{{ .Token }}'),'OTP fallback missing for '+kind);
  assert.doesNotMatch(html,/ucqqjdsoyvvaxswzbhaw|tendoodn\.github\.io/);
  assert.doesNotMatch(html,/<script|<form/i);
 }
});

test('Verification page refuses automatic one-time-token consumption and uses 1.2.30.4 contract',()=>{
 assert(verify.includes('/autotax-contract.js?v=1.2.30.4'));
 assert(verify.includes('const type=params.get("type")==="recovery"?"recovery":"email"'));
 assert(verify.includes('auth.verifyOtp({...options,type})'));
 assert(verify.includes('history.replaceState'));
 assert(verify.includes('$(\"verifyLink\").addEventListener("click"'));
 assert(verify.includes('$(\"otpForm\").addEventListener("submit"'));
 assert(verify.includes('location.replace(recovery?"/?type=recovery":"/?email_confirmed=1")'));
});

test('Signup, resend and password recovery are initiated by Supabase Auth, never sent by a custom public endpoint',()=>{
 assert(account.includes('client.auth.signUp('));
 assert(account.includes('client.auth.resend({type:\'signup\''));
 assert(account.includes('client.auth.resetPasswordForEmail('));
 assert(account.includes('redirectTo:\'https://tracuuhoadon.top/\''));
 assert(account.includes('event===\'PASSWORD_RECOVERY\''));
 assert(home.includes('__autotaxRecoveryFromUrl'));
 assert(account.includes('client.auth.updateUser('));
 assert(!account.includes('SUPABASE_SERVICE_ROLE_KEY'));
});
