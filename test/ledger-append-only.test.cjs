const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { createDatabase, initializeUsageDatabase } = require('./helpers/database.cjs');
const { withLedgerFixtureWrites } = require('./helpers/ledger-fixtures.cjs');
const member = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
const tables = ['token_ledger', 'ai_usage'];

async function withDatabase(run) {
  const db = createDatabase();
  try {
    await initializeUsageDatabase(db, { member, other });
    for (const file of readdirSync('supabase/migrations').sort().filter(name => name > '0001_ai_usage.sql')) {
      await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
    }
    for (const id of [member, other]) {
      await db.query(`insert into public.token_ledger(user_id, day, kind, amount)
        values ($1, '2026-12-29', 'check_in', 10)`, [id]);
      await db.query(`insert into public.ai_usage(user_id, provider, model, kind, status, input_tokens,
        output_tokens, input_rate, output_rate, estimated_cost, duration_ms)
        values ($1, 'openai', 'fake-model', 'analysis', 'success', 1, 1, 0.2, 1.2, 0.25, 1)`, [id]);
    }
    await run(db);
  } finally { await db.close(); }
}

test('database owner cannot update, delete or truncate either ledger and rejected operations preserve rows', async () => {
  await withDatabase(async db => {
    for (const table of tables) {
      const read = async () => (await db.query(`select * from public.${table} order by user_id, id`)).rows;
      const before = await read();
      const column = table === 'token_ledger' ? 'amount' : 'estimated_cost';
      for (const sql of [`update public.${table} set ${column} = 0`, `delete from public.${table}`,
        `truncate public.${table}`, `truncate public.${table} restart identity cascade`]) {
        await assert.rejects(db.exec(sql), { code: '42501', message: 'ledger_append_only' });
        assert.deepEqual(await read(), before);
      }
    }
  });
});

test('account deletion cascades at nested trigger depth after the parent disappears and preserves other accounts', async () => {
  await withDatabase(async db => {
    // Test-only probes observe the real FK cascade without replacing production protection.
    await db.exec(`create table private.cascade_observations(table_name text, depth integer, parent_exists boolean);
      create function private.observe_cascade() returns trigger language plpgsql set search_path = '' as $$
      begin
        insert into private.cascade_observations values
          (tg_table_name, pg_trigger_depth(), exists (select 1 from auth.users where id = old.user_id));
        return old;
      end $$;`);
    const before = new Map();
    for (const table of tables) {
      before.set(table, (await db.query(`select * from public.${table} where user_id = $1`, [other])).rows);
      await db.exec(`create trigger aaa_observe_cascade before delete on public.${table}
        for each row execute function private.observe_cascade()`);
    }
    await db.query('delete from auth.users where id = $1', [member]);
    for (const table of tables) {
      assert.deepEqual((await db.query(`select * from public.${table} where user_id = $1`, [member])).rows, []);
      assert.deepEqual((await db.query(`select * from public.${table} where user_id = $1`, [other])).rows, before.get(table));
    }
    const observations = (await db.query('select * from private.cascade_observations order by table_name')).rows;
    assert.deepEqual(observations, [
      { table_name: 'ai_usage', depth: 2, parent_exists: false },
      { table_name: 'token_ledger', depth: 2, parent_exists: false },
    ]);
    assert.deepEqual((await db.query('select id from auth.users order by id')).rows, [{ id: other }]);
  });
});

test('nested deletion from an unrelated trigger is refused while the account exists', async () => {
  await withDatabase(async db => {
    await db.exec(`create table private.deletion_probe(user_id uuid);
      create function private.nested_delete() returns trigger language plpgsql set search_path = '' as $$
      begin
        delete from public.token_ledger where user_id = new.user_id;
        return new;
      end $$;
      create trigger nested_delete after insert on private.deletion_probe for each row execute function private.nested_delete();`);
    await assert.rejects(db.query('insert into private.deletion_probe values ($1)', [member]),
      { code: '42501', message: 'ledger_append_only' });
    assert.equal((await db.query('select count(*)::integer as total from public.token_ledger')).rows[0].total, 2);
  });
});

test('fixture helper restores protection after successful cleanup and rolls back failed fixture writes', async () => {
  await withDatabase(async db => {
    const before = (await db.query('select * from public.ai_usage order by id')).rows;
    await assert.rejects(withLedgerFixtureWrites(db, async () => {
      await db.exec('truncate public.ai_usage');
      throw new Error('fixture failure');
    }), { message: 'fixture failure' });
    assert.deepEqual((await db.query('select * from public.ai_usage order by id')).rows, before);
    await assert.rejects(db.exec('truncate public.ai_usage'), { code: '42501', message: 'ledger_append_only' });
    await withLedgerFixtureWrites(db, () => db.exec('truncate public.ai_usage, public.token_ledger'));
    for (const table of tables) {
      await assert.rejects(db.exec(`truncate public.${table}`), { code: '42501', message: 'ledger_append_only' });
    }
  });
});
