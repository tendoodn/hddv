import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const staging = 'https://vzunqerkttcctnxzmfot.supabase.co';
const preview = 'https://feature-cloud-xml-sync.autotax-xml-staging.pages.dev';
const source = stripTypeScriptTypes(readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
  .replace(/^import [^\n]+\n/, ''));

function setup(base, fetch = () => assert.fail('unexpected authentication call')) {
  let handler;
  const environment = {SUPABASE_URL: base, SUPABASE_ANON_KEY: 'fixture-public', SUPABASE_SERVICE_ROLE_KEY: 'fixture-service'};
  runInNewContext(source, {Deno:{env:{get:key => environment[key]}, serve:fn => {handler = fn;}}, fetch, Response});
  return (origin, method = 'OPTIONS', data) => handler(new Request(staging + '/functions/v1/autotax-username-login', {
    method, headers:{Origin:origin}, body:data && JSON.stringify(data),
  }));
}

test('the exact preview alias is allowed on staging', async () => {
  const response = await setup(staging)(preview);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), preview);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('other previews and deployments outside staging cannot use the pilot alias', async () => {
  for (const [base, origin] of [[staging, 'https://unrelated.autotax-xml-staging.pages.dev'],
    [staging, preview + '.invalid'], ['https://another-project.supabase.co', preview]]) {
    const response = await setup(base)(origin);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  }
});

test('a username request uses staging Auth and returns its login result', async () => {
  const paths = [];
  const request = setup(staging, async (url, {body}) => {
    paths.push(url);
    if (paths.length === 1) {
      assert.deepEqual(JSON.parse(body), {p_username:'fixtureuser'});
      return Response.json('fixture@example.invalid');
    }
    assert.deepEqual(JSON.parse(body), {email:'fixture@example.invalid', password:'fixture password'});
    return Response.json({ok:true});
  });
  const response = await request(preview, 'POST', {identifier:'fixtureuser', password:'fixture password'});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {ok:true});
  assert.deepEqual(paths, [staging + '/rest/v1/rpc/autotax_private_username_email_v130', staging + '/auth/v1/token?grant_type=password']);
});
