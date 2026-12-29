const assert = require('node:assert/strict');
const { fakeSigningSecret } = require('./helpers/signing.cjs');
const { test } = require('node:test');
const { assertTiming } = require('./helpers/server-timing.cjs');
const env = { USAGE_SIGNING_SECRET: fakeSigningSecret, SUPABASE_URL: 'https://database.example.invalid', SUPABASE_PUBLISHABLE_KEY: 'public-placeholder' };
const handle = args => require('../api/_lib/balance.js').handleBalance(args);

test('balance includes bonus credit and rejects invalid bonus totals', async () => {
  const { response } = await run({ spent: '1', bonus: '0.5' });
  assert.deepEqual(await response.json(), { spent: 1, credit: 1.5, balance: 0.5, exhausted: false });
  for (const bonus_credit of [null, '-1.01', 'NaN', 'Infinity']) assert.equal((await run({ balanceBody: [{ spent: '0', bonus_credit }] })).response.status, 503);
});

async function run({ method = 'GET', auth = 'Bearer user-placeholder', spent = '0.25', bonus = '0', balanceStatus = 200,
  balanceBody, credit, fail = false, signingSecret = fakeSigningSecret } = {}) {
  const calls = [];
  const response = await handle({
    request: new Request('https://app.example.invalid/api/ai/balance', { method, headers: { Authorization: auth } }),
    env: { ...env, USAGE_SIGNING_SECRET: signingSecret },
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (fail) throw new Error('PRIVATE_NETWORK_BODY');
      assert.equal(url, `${env.SUPABASE_URL}/rest/v1/rpc/get_my_ai_balance`);
      return Response.json(balanceBody ?? [{ spent, bonus_credit: bonus, ...(credit === undefined ? {} : { base_credit: credit }) }], { status: balanceStatus });
    },
  });
  return { response, calls };
}

test('balance is GET-only and rejects missing credentials before service access', async () => {
  const wrong = await run({ method: 'POST' });
  assert.equal(wrong.response.status, 405); assert.equal(wrong.response.headers.get('Allow'), 'GET');
  assert.equal(wrong.calls.length, 0);
  for (const auth of ['', 'Basic placeholder', 'Bearer two values']) {
    const result = await run({ auth }); assert.equal(result.response.status, 401); assert.equal(result.calls.length, 0);
  }
});

test('balance requires signing configuration even though it never generates or records usage', async () => {
  for (const signingSecret of [null, '', 'FAKE-short']) {
    const { response, calls } = await run({ signingSecret });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'configuration_error' });
    assert.equal(calls.length, 0);
  }
});

test('balance verifies identity and forwards user authorization and apikey to exactly one balance RPC', async () => {
  const { response, calls } = await run();
  assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { spent: 0.25, credit: 1, balance: 0.75, exhausted: false });
  assert.deepEqual(calls.map(call => [call.url, call.init.method]), [
    [`${env.SUPABASE_URL}/rest/v1/rpc/get_my_ai_balance`, 'POST'],
  ]);
  for (const call of calls) {
    const headers = new Headers(call.init.headers);
    assert.equal(headers.get('Authorization'), 'Bearer user-placeholder');
    assert.equal(headers.get('apikey'), 'public-placeholder');
  }
  assert.equal(calls[0].init.body, '{}');
});

test('balance returns exhausted with a successful status even at zero or exceeded credit, without AI keys', async () => {
  for (const [spent, credit] of [['1', '1'], ['2', '1'], ['0', '0']]) {
    const { response } = await run({ spent, credit });
    assert.equal(response.status, 200);
    const data = await response.json(); assert.equal(data.exhausted, true); assert.equal(data.balance, 0);
  }
});

test('balance rejects invalid JWTs through the single balance RPC', async () => {
  for (const options of [{ balanceStatus: 401 }, { balanceStatus: 403 },
    ...['42501', 'PGRST301', 'PGRST302', 'PGRST303', '28000', '28P01'].map(code => ({ balanceStatus: 400, balanceBody: { code } }))]) {
    const { response, calls } = await run(options); assert.equal(response.status, 401); assert.equal(calls.length, 1);
    assert.deepEqual(await response.json(), { error: 'unauthorized' });
  }
});

test('balance fails closed for malformed totals, failed RPCs and invalid credit without leaking raw errors', async () => {
  for (const options of [{ fail: true }, { balanceStatus: 400, balanceBody: { code: 'PGRST300' } }, { spent: null }, { spent: '-1' }, { spent: 'NaN' }, { balanceStatus: 500 }, { credit: '-1' }, { credit: 'Infinity' }]) {
    const { response } = await run(options); assert.equal(response.status, 503);
    assert.ok(!(await response.text()).includes('PRIVATE'));
  }
});

test('balance exports a GET Web handler', async () => {
  const { GET } = require('../api/ai/balance.js');
  assert.ok(await GET(new Request('https://app.example.invalid/api/ai/balance', { method: 'POST' })) instanceof Response);
});

test('balance sends only numeric balance and total Server-Timing for all responses', async () => {
  for (const options of [{}, { method: 'POST' }, { auth: '' }, { balanceStatus: 401 },
    { balanceStatus: 500 }, { fail: true }, { credit: '-1' }]) {
    const { response } = await run(options);
    assertTiming(response, ['balance', 'total']);
  }
});

test('balance uses the database base credit and accepts signed bonus', async () => {
  const deducted = await run({ spent: '0.2', bonus: '-0.5' });
  assert.deepEqual(await deducted.response.json(), { spent: 0.2, credit: 0.5, balance: 0.3, exhausted: false });
  const databaseCredit = await run({ balanceBody: [{ spent: '0.25', bonus_credit: '-0.5', base_credit: '2' }] });
  assert.equal(databaseCredit.response.status, 200);
  assert.deepEqual(await databaseCredit.response.json(), { spent: 0.25, credit: 1.5, balance: 1.25, exhausted: false });
});

test('balance falls back to one only when the legacy RPC omits base_credit', async () => {
  const result = await run({ balanceBody: [{ spent: '0.25', bonus_credit: '0' }] });
  assert.equal(result.response.status, 200);
  assert.deepEqual(await result.response.json(), { spent: 0.25, credit: 1, balance: 0.75, exhausted: false });
});

test('balance rejects present malformed database base credit with a fixed 503 error', async () => {
  for (const base_credit of ['-1', 'NaN', null, 'not-a-number', 'Infinity', '-Infinity', '', ' ', true, {}, []]) {
    const result = await run({ balanceBody: [{ spent: '0', bonus_credit: '0', base_credit }] });
    assert.equal(result.response.status, 503);
    assert.deepEqual(await result.response.json(), { error: 'balance_unavailable' });
  }
});
