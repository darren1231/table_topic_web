// Isolated PGlite fixture maintenance only. Production RPCs never disable protection.
// Keep the exact four user triggers disabled only inside this transaction; a failed
// fixture write rolls back both data and ALTER TABLE, restoring protection as well.
async function withLedgerFixtureWrites(database, writeFixtures) {
  await database.exec('begin');
  try {
    await database.exec(`
      alter table public.token_ledger disable trigger token_ledger_append_only_row;
      alter table public.token_ledger disable trigger token_ledger_append_only_truncate;
      alter table public.ai_usage disable trigger ai_usage_append_only_row;
      alter table public.ai_usage disable trigger ai_usage_append_only_truncate;
    `);
    const result = await writeFixtures();
    await database.exec(`
      alter table public.token_ledger enable trigger token_ledger_append_only_row;
      alter table public.token_ledger enable trigger token_ledger_append_only_truncate;
      alter table public.ai_usage enable trigger ai_usage_append_only_row;
      alter table public.ai_usage enable trigger ai_usage_append_only_truncate;
      commit;
    `);
    return result;
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
}

module.exports = { withLedgerFixtureWrites };
