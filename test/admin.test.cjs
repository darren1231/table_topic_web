const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { Element, publicDir } = require('./helpers/frontend.cjs');

const rows = [
  { user_id: 'a',
    email: '<img src=x onerror=alert(1)>',
    created_at: '2026-11-07T00:00:00Z',
    kind: 'analysis',
    model: '<script>bad</script>',
    status: 'success',
    input_tokens: 10,
    output_tokens: 5,
    estimated_cost: '0.25',
    audio_seconds: '0' },
  { user_id: 'b',
    email: 'member@example.invalid',
    created_at: '2026-11-08T00:00:00Z',
    kind: 'transcription',
    model: 'gpt-transcribe',
    status: 'error',
    input_tokens: 0,
    output_tokens: 0,
    estimated_cost: '0.5',
    audio_seconds: '30.5' },
];
const tokenRows = [
  { user_id: 'a', email: rows[0].email, balance: '1240', streak: 8, last_check_in: '2026-11-10' },
  { user_id: 'b', email: rows[1].email, balance: 0, streak: 0, last_check_in: null },
];

function fixture(kind = 'usage', rpc) {
  const nodes = new Map();
  const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, new Element()); return nodes.get(id); },
    createElement: tag => new Element(tag) };
  const calls = [];
  const client = { rpc: async name => { calls.push(name); return rpc ? rpc(name) : { data: kind === 'usage' ? rows : tokenRows }; } };
  const controller = kind === 'usage'
    ? require('../public/admin/usage.js').createUsagePanel({ client, document, t: key => key, now: () => new Date('2026-11-08T12:00:00Z') })
    : require('../public/admin/tokens.js').createTokensPanel({ client, document, t: key => key });
  controller.initialize(); controller.setSession({ user: { id: 'admin' } }, true);
  return { nodes, calls, controller };
}
test('usage loads only on open, preserves totals and treats database text literally', async () => {
  const f = fixture(); assert.deepEqual(f.calls, []); await f.controller.open(); await f.controller.open();
  assert.deepEqual(f.calls, ['admin_list_ai_usage']);
  assert.equal(f.nodes.get('adminCalls').textContent, '2');
  assert.equal(f.nodes.get('adminInputTokens').textContent, '10');
  assert.equal(f.nodes.get('adminOutputTokens').textContent, '5');
  assert.equal(f.nodes.get('adminCost').textContent, 'US$0.750000');
  assert.equal(f.nodes.get('adminAudioSeconds').textContent, '30.5');
  assert.equal(f.nodes.get('adminUserRows').children.length, 2);
  assert.equal(f.nodes.get('adminUsageRows').children[0].children[1].textContent, rows[0].email);
  assert.equal(f.nodes.get('adminUsageRows').children[0].children[3].textContent, rows[0].model);
  for (const node of f.nodes.values()) assert.equal(node.htmlWrites, 0);
});
test('usage filters details while user spend remains a lifetime total', async () => {
  const f = fixture(); await f.controller.open();
  f.nodes.get('adminKind').value = 'transcription'; f.controller.render();
  assert.equal(f.nodes.get('adminCalls').textContent, '1');
  assert.equal(f.nodes.get('adminCost').textContent, 'US$0.500000');
  assert.equal(f.nodes.get('adminUserRows').children.length, 2);
  f.nodes.get('adminUserFilter').value = 'a'; f.controller.render();
  assert.equal(f.nodes.get('adminCalls').textContent, '0');
  assert.equal(f.nodes.get('adminUserRows').children[0].children[2].textContent, 'US$0.250000');
});
test('tokens preserve balances, dates, independent user filtering and literal text', async () => {
  const f = fixture('tokens'); await f.controller.open();
  assert.deepEqual(f.nodes.get('adminTokenRows').children[0].children.map(cell => cell.textContent), [rows[0].email, '1,240', '8', '2026-11-10']);
  f.nodes.get('adminTokenUserFilter').value = 'b'; f.controller.render();
  assert.equal(f.nodes.get('adminTokenRows').children.length, 1);
  assert.equal(f.nodes.get('adminTokenRows').children[0].children[3].textContent, '—');
});
for (const kind of ['usage', 'tokens']) {
  test(`${kind} reset discards old results; dispose releases handlers and initialize is repeatable`, async () => {
    let finish; const f = fixture(kind, () => new Promise(resolve => { finish = resolve; }));
    const c = f.controller; c.initialize(); const pending = c.open();
    c.setSession(null, false); finish({ data: kind === 'usage' ? rows : tokenRows }); await pending;
    const table = kind === 'usage' ? 'adminUsageRows' : 'adminTokenRows';
    assert.equal(f.nodes.get(table).children.length, 0);
    c.dispose(); c.dispose();
    assert.equal(f.nodes.get(kind === 'usage' ? 'adminRefresh' : 'adminTokensRefresh').onclick, null);
    c.initialize(); c.setSession({ user: { id: 'other' } }, true);
    const next = c.open(); finish({ data: kind === 'usage' ? rows : tokenRows }); await next;
    assert.equal(f.nodes.get(table).children.length, 2); c.dispose();
  });
  test(`${kind} failed initial loads can be retried without caching a success`, async () => {
    let count = 0; const f = fixture(kind, async () => ++count === 1 ? { error: { code: 'NETWORK' } } : { data: [] });
    await f.controller.open(); await f.controller.open(); assert.equal(count, 2);
  });
}

test('usage authorization loss clears its cached rows while preserving other panels', async () => {
  let denied = false;
  const f = fixture('usage', async () => denied ? { error: { code: '42501' } } : { data: rows });
  await f.controller.open(); denied = true; await f.controller.load();
  assert.equal(f.nodes.get('adminUsageRows').children.length, 0);
  assert.equal(f.nodes.get('adminUserRows').children.length, 0);
  assert.equal(f.nodes.get('adminUsageMessage').textContent, 'admin.denied');
});

test('token authorization loss clears its cached rows and reports denial locally', async () => {
  let denied = false;
  const f = fixture('tokens', async () => denied ? { error: { code: '42501' } } : { data: tokenRows });
  await f.controller.open(); denied = true; await f.controller.load();
  assert.equal(f.nodes.get('adminTokenRows').children.length, 0);
  assert.equal(f.nodes.get('adminTokensMessage').textContent, 'admin.denied');
});
