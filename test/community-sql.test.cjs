const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { createDatabase, initializeUsageDatabase } = require('./helpers/database.cjs');
const { withLedgerFixtureWrites } = require('./helpers/ledger-fixtures.cjs');
const users = { member: '00000000-0000-0000-0000-000000000001', other: '00000000-0000-0000-0000-000000000002',
  admin: '00000000-0000-0000-0000-000000000003', unconfirmed: '00000000-0000-0000-0000-000000000004' };
const content = { title: 'Title', before: 'Before', after: 'After', language: 'en-US', tags: [],
  grammarIssue: '', grammarExplanation: '', grammarRule: '', grammarExample: '', topic: '', question: '' };
let db, id, listContract;
async function listPermissions() {
  return (await db.query(`select proacl::text,proowner,prosecdef,provolatile,proconfig,proargnames
    from pg_proc where oid='public.community_list(integer)'::regprocedure`)).rows;
}
async function caller(user = users.member, role = 'authenticated') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(user ? { sub: user } : {})]);
  await db.exec(`set role ${role}`);
}
async function rpc(name, args = [], casts = []) {
  return (await db.query(`select public.${name}(${args.map((_, i) => '$' + (i + 1) + (casts[i] || '')).join(',')}) as result`, args)).rows[0].result;
}
describe('community SQL authorization and reward transactions', { concurrency: false }, () => {
  before(async () => {
    db = createDatabase(); await initializeUsageDatabase(db, users);
    for (const name of ['0002_fix_admin_email_type.sql', '0003_signed_usage_and_tokens.sql', '0004_user_feedback.sql',
      '0005_translation_usage_kind.sql', '0006_community.sql', '0007_community_list_after.sql', '0008_admin_ai_credit.sql']) {
      if (name === '0007_community_list_after.sql') listContract = await listPermissions();
      await db.exec(await readFile(path.join(__dirname, '../supabase/migrations', name), 'utf8'));
    }
  });
  after(async () => { await db?.close(); });
  test('0007 preserves existing list RPC permissions, owner, arguments and security settings', async () => {
    assert.deepEqual(await listPermissions(), listContract);
  });
  test('only confirmed members publish explicit whitelisted previews and summaries omit full bodies', async () => {
    await caller(null, 'anon'); await assert.rejects(rpc('community_list', [0]), { code: '42501' });
    await caller(users.unconfirmed); await assert.rejects(rpc('community_profile'), { code: '42501' });
    await caller();
    await assert.rejects(rpc('community_publish', [content]), { code: '22023' });
    await rpc('community_set_profile', ['Learner', false, true]);
    await assert.rejects(rpc('community_publish', [{ ...content, answer: 'private' }]), { code: '22023' });
    id = (await rpc('community_publish', [content])).id;
    const rows = await rpc('community_list', [0]);
    assert.equal(rows.length, 1); assert.equal(rows[0].excerpt, 'Before');
    assert.equal(rows[0].after, 'After'); assert.equal('author_id' in rows[0], false); assert.equal('email' in rows[0], false);
  });
  test('list truncates both excerpts at 120 Unicode characters while detail keeps complete sentences', async () => {
    await caller();
    const before = '😀'.repeat(121), after = '改善'.repeat(61);
    const post = await rpc('community_publish', [{ ...content, before, after }]);
    const summary = (await rpc('community_list', [0])).find(row => row.id === post.id);
    assert.equal(summary.excerpt, '😀'.repeat(120));
    assert.equal(summary.after, '改善'.repeat(60));
    assert.equal((await rpc('community_get', [post.id])).after, after);
    await rpc('community_withdraw', [post.id]);
  });
  test('self saves give no tokens; distinct saves award 20 once, capped at 200 per author and Taipei day', async () => {
    await caller();
    assert.equal((await rpc('community_save', [id, true])).reward, 0);
    await caller(users.other);
    assert.equal((await rpc('community_save', [id, true])).reward, 20);
    assert.equal((await rpc('community_save', [id, true])).reward, 0);
    await rpc('community_save', [id, false]);
    assert.equal((await rpc('community_save', [id, true])).reward, 0);
    for (let n = 0; n < 11; n++) {
      await caller(); const post = await rpc('community_publish', [{ ...content, title: `Post ${n}` }]);
      await caller(users.other); await rpc('community_save', [post.id, true]);
    }
    await caller();
    const balance = (await db.query('select * from public.get_my_ai_balance()')).rows[0];
    assert.equal(Number(balance.bonus_credit), 0);
    const status = await rpc('get_my_token_status');
    assert.equal(Number(status.balance), 200);
    assert.equal(status.checkedIn, false);
    await db.exec('reset role');
    assert.equal((await db.query("select count(*)::int n from public.token_ledger where kind='share_reward'")).rows[0].n, 10);
    const rewards = (await db.query("select amount,detail from public.token_ledger where kind='share_reward'")).rows;
    assert.ok(rewards.every(row => row.amount === 20 && !('credit_usd' in row.detail)));
  });
  test('likes are idempotent, author withdrawal hides new reads but saved snapshots remain recoverable', async () => {
    await caller(users.other);
    await rpc('community_like', [id, true]); const liked = await rpc('community_like', [id, true]);
    assert.equal(liked.like_count, 1); assert.equal(liked.liked, true);
    assert.equal((await rpc('community_like', [id, false])).like_count, 0);
    await assert.rejects(rpc('community_withdraw', [id]), { code: '22023' });
    await caller(); await rpc('community_withdraw', [id]);
    await caller(users.other); await assert.rejects(rpc('community_get', [id]), { code: '22023' });
    const recovered = await rpc('community_save', [id, true]);
    assert.equal(recovered.post.after, 'After'); assert.equal(recovered.reward, 0);
    await caller(users.admin); await assert.rejects(rpc('community_save', [id, true]), { code: '22023' });
  });
  test('server input validation handles Unicode boundaries and anonymous profiles never expose email', async () => {
    await caller(users.other);
    await assert.rejects(rpc('community_set_profile', ['mail@example.invalid', false, true]), { code: '22023' });
    await assert.rejects(rpc('community_set_profile', ['Name', false, false]), { code: '22023' });
    await rpc('community_set_profile', ['', true, true]);
    const post = await rpc('community_publish', [{ ...content, before: '😀'.repeat(1000) }]);
    assert.equal(post.author_name, null);
    for (const extra of [{ before: '😀'.repeat(1001) }, { tags: [1] }, { after: ' \n ' }, { language: 'other' }, { title: null }]) {
      await assert.rejects(rpc('community_publish', [{ ...content, ...extra }]), { code: '22023' });
    }
  });
  test('ledger failure rolls the save back in the same transaction', async () => {
    await caller(users.other); const post = await rpc('community_publish', [content]);
    await db.exec(`reset role;
      create function private.fail_community_reward() returns trigger language plpgsql as $$ begin raise exception 'test failure'; end $$;
      create trigger fail_reward before insert on public.token_ledger for each row execute function private.fail_community_reward();`);
    await caller(); await assert.rejects(rpc('community_save', [post.id, true]), { code: 'P0001' });
    await db.exec('reset role; drop trigger fail_reward on public.token_ledger; drop function private.fail_community_reward();');
    assert.equal((await db.query('select count(*)::int n from public.community_saves where post_id=$1', [post.id])).rows[0].n, 0);
  });
  test('RLS and revocations block direct access, private helpers and forged admin actions', async () => {
    await db.exec("reset role; insert into public.app_admins values ('admin@example.invalid')");
    await caller();
    for (const table of ['community_profiles', 'community_posts', 'community_likes', 'community_saves', 'community_reports']) {
      await assert.rejects(db.query(`select * from public.${table}`), { code: '42501' });
    }
    await assert.rejects(db.query('select private.community_reward_tokens()'), { code: '42501' });
    await assert.rejects(rpc('admin_community_reports', [0]), { code: '42501' });
    const post = await rpc('community_publish', [content]);
    await caller(users.other); await rpc('community_report', [post.id, 'Contains personal information']);
    await caller(users.admin); assert.equal((await rpc('admin_community_reports', [0])).length, 1);
    await rpc('admin_community_hide', [post.id]);
    await caller(); await assert.rejects(rpc('community_get', [post.id]), { code: '22023' });
    await caller(null, 'public_only'); await assert.rejects(rpc('community_list', [0]), { code: '42501' });
  });
  test('list pages stay bounded and disjoint, and a new Taipei day resets the reward cap', async () => {
    await caller();
    for (let n = 0; n < 25; n++) await rpc('community_publish', [{ ...content, title: `Page ${n}` }]);
    const first = await rpc('community_list', [0]), second = await rpc('community_list', [1]);
    assert.equal(first.length, 20); assert.ok(second.length > 0 && second.length <= 20);
    assert.ok(second.every(row => !first.some(other => other.id === row.id)));
    await assert.rejects(rpc('community_list', [-1]), { code: '22023' });
    const post = await rpc('community_publish', [content]);
    await db.exec(`reset role; create or replace function private.token_today() returns date
      language sql stable security definer set search_path = '' as $$ select '2099-01-02'::date $$;`);
    await caller(users.other); assert.equal((await rpc('community_save', [post.id, true])).reward, 20);
    await caller(); assert.equal(Number((await db.query('select * from public.get_my_ai_balance()')).rows[0].bonus_credit), 0);
    assert.equal(Number((await rpc('get_my_token_status')).balance), 220);
  });
  test('legacy dollar rewards no longer fund AI; exchange credit still does', async () => {
    await db.exec('reset role');
    await db.query(`insert into public.token_ledger(user_id,day,kind,amount,detail) values
      ($1,'2099-01-01','share_reward',0,'{"credit_usd":12}'),
      ($1,'2099-01-01','exchange',0,'{"credit_usd":0.25}')`, [users.member]);
    await caller();
    assert.equal(Number((await db.query('select * from public.get_my_ai_balance()')).rows[0].bonus_credit), 0.25);
    assert.equal(Number((await rpc('get_my_token_status')).balance), 220);
  });
  test('share tokens fund makeup, incur missed-day penalties, and never count as check-ins', async () => {
    await db.exec('reset role');
    await withLedgerFixtureWrites(db, () => db.query('delete from public.token_ledger where user_id=$1', [users.member]));
    await db.query(`insert into public.token_ledger(user_id,day,kind,amount,streak)
      values ($1,'2098-12-31','check_in',200,1)`, [users.member]);
    await caller();
    const post = await rpc('community_publish', [content]);
    await caller(users.other);
    assert.equal((await rpc('community_save', [post.id, true])).reward, 20);
    await caller();
    const status = await rpc('get_my_token_status');
    assert.equal(Number(status.balance), 170);
    assert.equal(status.checkedIn, false);
    assert.equal(status.canMakeup, true);
    const madeUp = await rpc('makeup_yesterday');
    assert.equal(Number(madeUp.balance), 20);
    assert.equal(madeUp.checkedIn, false);
    await db.exec('reset role');
    assert.deepEqual((await db.query(`select kind,amount from public.token_ledger
      where user_id=$1 and kind in ('miss_penalty','penalty_refund') order by kind`, [users.member])).rows,
    [{ kind: 'miss_penalty', amount: -50 }, { kind: 'penalty_refund', amount: 50 }]);
    await db.exec(`create or replace function private.token_today() returns date
      language sql stable security definer set search_path = '' as $$ select '2099-01-03'::date $$;`);
    await caller();
    const nextDay = await rpc('get_my_token_status');
    assert.equal(Number(nextDay.balance), 0);
    assert.equal(nextDay.checkedIn, false);
    await assert.rejects(rpc('makeup_yesterday'), { code: '22023' });
    await db.exec('reset role');
    assert.equal((await db.query(`select count(*)::int n from public.token_ledger
      where user_id=$1 and kind='miss_penalty'`, [users.member])).rows[0].n, 1);
  });
  test('0006 defines token rewards directly and keeps helpers private', async () => {
    await db.exec('reset role');
    assert.equal((await db.query('select private.community_reward_tokens() as tokens')).rows[0].tokens, 20);
    assert.equal((await db.query("select to_regprocedure('private.community_reward_credit()') as old")).rows[0].old, null);
    await caller();
    await assert.rejects(db.query('select private.community_reward_tokens()'), { code: '42501' });
    const post = await rpc('community_publish', [content]);
    await caller(users.other);
    assert.equal((await rpc('community_save', [post.id, true])).reward, 20);
  });
});
