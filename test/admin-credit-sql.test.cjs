const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { createDatabase, initializeUsageDatabase } = require('./helpers/database.cjs');
const admin = '00000000-0000-0000-0000-000000000001';
const member = '00000000-0000-0000-0000-000000000002';

test('admin credit public RPCs authorize, adjust atomically, audit and preserve tokens', async () => {
  const db = createDatabase();
  try {
    await initializeUsageDatabase(db, { admin, member });
    for (const file of readdirSync('supabase/migrations').sort().filter(name => name > '0001_ai_usage.sql')) {
      await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
    }
    await db.exec("insert into public.app_admins(email) values ('admin@example.invalid')");
    const caller = async (id, role = 'authenticated') => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id })]);
      await db.exec(`set role ${role}`);
    };
    const adjust = (amount, reason = 'Service recovery') => db.query(
      'select public.admin_adjust_ai_credit($1, $2::numeric, $3) as result', [member, amount, reason]);
    for (const id of [member, null]) {
      await caller(id);
      for (const sql of ['select * from public.admin_list_ai_credit()',
        `select * from public.admin_list_ai_credit_adjustments('${member}')`]) await assert.rejects(db.query(sql), { code: '42501' });
      await assert.rejects(adjust('0.5'), { code: '42501' });
    }
    await caller(admin, 'anon');
    await assert.rejects(adjust('0.5'), { code: '42501' });
    await caller(admin);
    assert.equal((await adjust('0.5')).rows[0].result.remaining, 1.5);
    await caller(member);
    assert.equal(Number((await db.query('select * from public.get_my_ai_balance()')).rows[0].bonus_credit), 0.5);
    const tokensBefore = (await db.query('select public.get_my_token_status() as status')).rows[0].status;
    await caller(admin);
    assert.equal((await adjust('-1.5')).rows[0].result.remaining, 0);
    for (const [amount, reason] of [['-0.0001', 'deduct'], ['0', 'zero'], ['100.0001', 'large'],
      ['-100.1', 'large'], ['0.00001', 'precision'], ['NaN', 'bad'], ['Infinity', 'bad'], ['-Infinity', 'bad'],
      ['1', ''], ['1', '   '], ['1', '\t\n'], ['1', 'x'.repeat(201)], [null, 'missing'], ['1', null]]) {
      await assert.rejects(adjust(amount, reason), { code: '22023' });
    }
    const history = (await db.query('select * from public.admin_list_ai_credit_adjustments($1)', [member])).rows;
    assert.equal(history.length, 2);
    assert.equal(history[0].admin_email, 'admin@example.invalid');
    assert.equal(history[0].email, 'member@example.invalid');
    assert.equal(history[0].reason, 'Service recovery');
    assert.equal(Number(history[0].credit_usd), -1.5);
    assert.ok(history[0].created_at);
    const list = (await db.query('select * from public.admin_list_ai_credit()')).rows;
    assert.equal(list.length, 2);
    assert.equal(Number(list.find(row => row.user_id === member).remaining), 0);
    await caller(member);
    assert.deepEqual((await db.query('select public.get_my_token_status() as status')).rows[0].status, tokensBefore);
    assert.equal(Number((await db.query('select * from public.get_my_ai_balance()')).rows[0].bonus_credit), -1);
    await caller(admin);
    await adjust('100', 'x'.repeat(200));
    await assert.rejects(db.query('select public.admin_adjust_ai_credit(null, 1, $1)', ['reason']), { code: '22023' });
    await caller(admin, 'public_only');
    await assert.rejects(adjust('1'), { code: '42501' });
    await caller(member);
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: member, email: 'admin@example.invalid' })]);
    await assert.rejects(adjust('1'), { code: '42501' });
    await db.exec('reset role');
    await db.exec(`update auth.users set email_confirmed_at = null where email = 'admin@example.invalid'`);
    await caller(admin);
    await assert.rejects(adjust('1'), { code: '42501' });
  } finally { await db.close(); }
});
