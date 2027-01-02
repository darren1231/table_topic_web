const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { createDatabase, initializeUsageDatabase } = require('./helpers/database.cjs');
const admin = '00000000-0000-0000-0000-000000000001';
const member = '00000000-0000-0000-0000-000000000002';
test('am_i_admin checks confirmed database email and restricts execution', async () => {
  const db = createDatabase();
  try {
    await initializeUsageDatabase(db, { admin, member });
    for (const file of readdirSync('supabase/migrations').sort().filter(name => name > '0001_ai_usage.sql')) {
      await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
    }
    await db.exec("insert into public.app_admins(email) values ('ADMIN@example.invalid')");
    async function check(id, role = 'authenticated') {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: id })]);
      await db.exec(`set role ${role}`);
      return (await db.query('select public.am_i_admin() as allowed')).rows[0].allowed;
    }
    assert.equal(await check(admin), true);
    assert.equal(await check(member), false);
    assert.equal(await check(null), false);
    await assert.rejects(check(admin, 'anon'), { code: '42501' });
    await assert.rejects(check(admin, 'public_only'), { code: '42501' });
    await db.exec('reset role');
    await db.query('update auth.users set email_confirmed_at = null where id = $1', [admin]);
    assert.equal(await check(admin), false);
  } finally { await db.close(); }
});
