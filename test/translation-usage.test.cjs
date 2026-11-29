const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { before, after, beforeEach, describe, test } = require('node:test');
const { createDatabase, initializeUsageDatabase } = require('./helpers/database.cjs');
const { signUsage } = require('../api/_lib/signing.js');
const users = { member: '00000000-0000-0000-0000-000000000001', other: '00000000-0000-0000-0000-000000000002' };
const secret = 'FAKE-TEST-ONLY-translation-signing-secret-00000000';
const usage = { p_provider: 'openai', p_model: 'FAKE-translation-model', p_kind: 'translation',
  p_status: 'success', p_error: '', p_input_tokens: 10, p_output_tokens: 20,
  p_input_rate: 0.2, p_output_rate: 1.2, p_estimated_cost: 0.000026, p_duration_ms: 1 };
let database, originalContract;
const migration = name => readFile(path.join(__dirname, '../supabase/migrations', name), 'utf8');
async function caller(id = users.member, role = 'authenticated') {
  await database.exec('reset role');
  await database.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(id ? { sub: id } : {})]);
  assert.ok(['authenticated', 'anon', 'public_only'].includes(role));
  await database.exec(`set role ${role}`);
}
async function record(signed = signUsage(users.member, usage, secret)) {
  const keys = Object.keys(signed);
  const sql = `select public.record_ai_usage(${keys.map((key, i) => `${key} => $${i + 1}`).join(', ')}) as result`;
  return (await database.query(sql, Object.values(signed))).rows[0].result;
}
async function contract() {
  return (await database.query(`select oid, proargnames, proargtypes::text, pronargdefaults,
    prorettype::regtype::text, proacl::text, prosecdef, proconfig, proowner, prosrc
    from pg_proc where pronamespace = 'public'::regnamespace and proname = 'record_ai_usage'`)).rows;
}

describe('translation usage migration after the complete 0001–0005 chain', { concurrency: false }, () => {
  before(async () => {
    database = createDatabase();
    await initializeUsageDatabase(database, users);
    for (const name of ['0002_fix_admin_email_type.sql', '0003_signed_usage_and_tokens.sql',
      '0004_user_feedback.sql']) await database.exec(await migration(name));
    originalContract = await contract();
    await database.exec(await migration('0005_translation_usage_kind.sql'));
  });
  after(async () => { await database?.close(); });
  beforeEach(async () => {
    await database.exec('reset role; truncate public.ai_usage, public.token_ledger, private.signing_keys, public.app_admins');
    await database.query("insert into private.signing_keys values ('usage', $1)", [secret]);
    // Test-owner clock only; production still uses its fixed token_today implementation.
    await database.exec(`create or replace function private.token_today() returns date
      language sql stable security definer set search_path = '' as $$ select '2026-11-15'::date $$`);
    await caller();
  });

  test('a correctly signed translation records its actual cost without a check-in or ledger entry', async () => {
    const result = await record();
    assert.equal(result.checkIn.checkedIn, false);
    assert.equal(result.checkIn.reward, 0);
    const { rows } = await database.query('select kind, estimated_cost, user_id from public.ai_usage');
    assert.deepEqual(rows, [{ kind: 'translation', estimated_cost: '0.000026', user_id: users.member }]);
    assert.deepEqual((await database.query('select * from public.token_ledger')).rows, []);
  });

  test('all five old kinds still record success and error, and only successful analysis checks in', async () => {
    const kinds = ['agent', 'analysis', 'questions', 'transcription', 'polish'];
    for (const p_kind of kinds) for (const p_status of ['error', 'success']) {
      const result = await record(signUsage(users.member, { ...usage, p_kind, p_status }, secret));
      assert.equal(result.checkIn.checkedIn, p_kind === 'analysis' && p_status === 'success');
    }
    assert.equal((await database.query('select count(*)::int as count from public.ai_usage')).rows[0].count, 10);
    assert.deepEqual((await database.query('select kind, amount from public.token_ledger')).rows,
      [{ kind: 'check_in', amount: 10 }]);
  });

  test('translation success and error neither check in nor settle pending missed-day penalties', async () => {
    await database.exec('reset role');
    await database.query(`insert into public.token_ledger (user_id, day, kind, amount, streak)
      values ($1, '2026-11-10', 'check_in', 10, 1)`, [users.member]);
    const before = (await database.query('select * from public.token_ledger')).rows;
    await caller();
    for (const p_status of ['success', 'error']) {
      const result = await record(signUsage(users.member, { ...usage, p_status }, secret));
      assert.equal(result.checkIn.checkedIn, false);
      assert.equal(result.checkIn.reward, 0);
    }
    assert.deepEqual((await database.query('select * from public.token_ledger')).rows, before);
    const analysis = await record(signUsage(users.member, { ...usage, p_kind: 'analysis' }, secret));
    assert.equal(analysis.checkIn.checkedIn, true);
    const ledger = (await database.query('select kind from public.token_ledger')).rows.map(row => row.kind);
    assert.ok(ledger.includes('miss_penalty'), 'analysis still settles missed days');
    assert.equal(ledger.filter(kind => kind === 'check_in').length, 2);
  });

  test('forged signatures and cross-user signatures are rejected, and nonce remains single-use globally', async () => {
    const signed = signUsage(users.member, usage, secret);
    await assert.rejects(record({ ...signed, p_signature: '0'.repeat(64) }), { code: '42501' });
    await caller(users.other);
    await assert.rejects(record(signed), { code: '42501' });
    assert.deepEqual((await database.query('select * from public.ai_usage')).rows, []);
    await caller();
    await record(signed);
    await assert.rejects(record(signed), { code: '22023' });
    await caller(users.other);
    await assert.rejects(record(signUsage(users.other, usage, secret, { nonce: signed.p_nonce })), { code: '22023' });
    await database.exec('reset role');
    assert.equal((await database.query('select count(*)::int as count from public.ai_usage')).rows[0].count, 1);
    assert.deepEqual((await database.query('select * from public.token_ledger')).rows, []);
  });

  test('translation errors on a new account record cost without minting any tokens', async () => {
    const result = await record(signUsage(users.member, { ...usage, p_status: 'error', p_error: 'Invalid model output' }, secret));
    assert.equal(result.checkIn.checkedIn, false);
    assert.equal(result.checkIn.reward, 0);
    assert.deepEqual((await database.query('select * from public.token_ledger')).rows, []);
    assert.equal((await database.query('select status from public.ai_usage')).rows[0].status, 'error');
  });

  test('anonymous or unauthenticated callers, direct writes and signing-key reads remain forbidden', async () => {
    for (const role of ['anon', 'public_only', 'authenticated']) {
      await caller(role === 'authenticated' ? null : users.member, role);
      await assert.rejects(record(), { code: '42501' });
      await assert.rejects(database.exec('insert into public.ai_usage default values'), { code: '42501' });
      await assert.rejects(database.query('select * from private.signing_keys'), { code: '42501' });
    }
  });

  test('admin usage query includes translation success and error and balance includes both costs', async () => {
    for (const p_status of ['success', 'error']) await record(signUsage(users.member, { ...usage, p_status }, secret));
    const balance = (await database.query('select * from public.get_my_ai_balance()')).rows[0];
    assert.equal(Number(balance.spent), 0.000052);
    await caller(users.other);
    await assert.rejects(database.query('select * from public.admin_list_ai_usage()'), { code: '42501' });
    await database.exec('reset role');
    await database.exec("insert into public.app_admins values ('member@example.invalid')");
    await caller();
    const rows = (await database.query('select kind, status, estimated_cost, email from public.admin_list_ai_usage()')).rows;
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map(row => row.status).sort(), ['error', 'success']);
    for (const row of rows) assert.deepEqual(row, { kind: 'translation', status: row.status,
      estimated_cost: '0.000026', email: 'member@example.invalid' });
  });

  test('rerunning 0005 retains records, keys and the original function contract except the kind whitelist', async () => {
    await record();
    const rows = (await database.query('select * from public.ai_usage')).rows;
    await database.exec('reset role');
    const keys = (await database.query('select * from private.signing_keys')).rows;
    for (let i = 0; i < 2; i++) await database.exec(await migration('0005_translation_usage_kind.sql'));
    assert.deepEqual((await database.query('select * from public.ai_usage')).rows, rows);
    assert.deepEqual((await database.query('select * from private.signing_keys')).rows, keys);
    const expected = originalContract.map(row => ({ ...row, prosrc: row.prosrc.replace(
      "('agent', 'analysis', 'questions', 'transcription', 'polish')",
      "('agent', 'analysis', 'questions', 'transcription', 'polish', 'translation')") }));
    assert.deepEqual(await contract(), expected);
    await caller();
    await record();
    await assert.rejects(record(signUsage(users.member, { ...usage, p_kind: 'unsupported' }, secret)), { code: '22023' });
    await database.exec('reset role');
    await assert.rejects(database.exec("update public.ai_usage set kind = 'unsupported'"), { code: '23514' });
  });

  test('the README read-only verification SQL runs against the complete chain and shows the expected protections', async () => {
    await database.exec('reset role');
    const readme = await readFile(path.join(__dirname, '../README.md'), 'utf8');
    const sql = readme.split('<!-- translation-usage-verification -->')[1].match(/```sql\r?\n([\s\S]*?)```/)[1];
    const [constraint, rpc] = await database.exec(sql);
    assert.equal(constraint.rows.length, 1);
    assert.equal(constraint.rows[0].convalidated, true);
    assert.match(constraint.rows[0].definition, /translation/);
    assert.equal(rpc.rows.length, 1);
    const row = rpc.rows[0];
    assert.equal(row.return_type, 'jsonb');
    assert.equal(row.security_definer, true);
    assert.deepEqual(row.settings, ['search_path=""']);
    assert.equal(row.rpc_accepts_translation, true);
    assert.equal(row.analysis_only_check_in, true);
    assert.equal(row.authenticated_can_execute, true);
    assert.equal(row.anon_can_execute, false);
  });
});
