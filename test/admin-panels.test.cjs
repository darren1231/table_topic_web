const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Element } = require('./helpers/frontend.cjs');
function fixture(kind, overrides = {}) {
  const nodes = new Map();
  const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, new Element()); return nodes.get(id); },
    createElement: tag => new Element(tag) };
  let count = 0;
  const factories = {
    feedback: () => require('../public/admin/feedback.js').createFeedbackAdmin({ document, t: key => key,
      client: { rpc: async () => { count++; return { data: [] }; }, ...overrides } }),
    credit: () => require('../public/admin/credit.js').createCreditAdmin({ document, t: key => key,
      adapter: { list: async () => { count++; return []; }, ...overrides } }),
    community: () => require('../public/admin/community.js').createCommunityAdmin({ document, t: key => key,
      adapter: { reports: async () => { count++; return []; }, ...overrides } }),
  };
  return { c: factories[kind](), nodes, count: () => count };
}
for (const kind of ['feedback', 'credit', 'community']) {
  test(`${kind} public panel interface loads once per session and ignores open after dispose`, async () => {
    const f = fixture(kind), c = f.c;
    assert.equal(c.id, kind); assert.ok(c.title);
    c.initialize(); c.initialize(); c.setSession({ user: { id: 'first' } }, true);
    assert.equal(f.count(), 0); await c.open(); await c.open(); assert.equal(f.count(), 1);
    c.setSession({ user: { id: 'second' } }, true); await c.open(); assert.equal(f.count(), 2);
    c.dispose(); c.dispose(); await c.open(); assert.equal(f.count(), 2);
    c.initialize(); c.setSession({ user: { id: 'third' } }, true); await c.open(); assert.equal(f.count(), 3); c.dispose();
  });
  test(`${kind} pending initial load cannot render after reset or dispose`, async () => {
    for (const reset of ['setSession', 'dispose']) {
      let finish;
      const deferred = () => new Promise(resolve => { finish = resolve; });
      const overrides = kind === 'feedback' ? { rpc: deferred } : kind === 'credit' ? { list: deferred } : { reports: deferred };
      const f = fixture(kind, overrides), c = f.c;
      c.initialize(); c.setSession({ user: { id: 'first' } }, true); const pending = c.open();
      if (reset === 'dispose') c.dispose(); else c.setSession({ user: { id: 'second' } }, true);
      finish(kind === 'feedback' ? { data: [{ id: 1, message: 'old' }] } : [{ user_id: 'old', post_id: 'old' }]); await pending;
      const id = kind === 'feedback' ? 'adminFeedbackRows' : kind === 'credit' ? 'adminCreditRows' : 'communityAdminRows';
      assert.ok(!JSON.stringify(f.nodes.get(id).children).includes('old'));
    }
  });
}
test('feedback dispose removes captured row handlers and form lifecycle handlers', () => {
  const f = fixture('feedback'), c = f.c; c.initialize();
  c.setRecords([{ id: 1, message: 'item', type: 'bug', status: 'new' }]);
  const row = f.nodes.get('adminFeedbackRows').children[0]; c.dispose();
  assert.equal(row.children[0].children[0].onchange, null); assert.equal(row.children[4].children[0].onclick, null);
  assert.equal(f.nodes.get('feedbackIssueForm').onsubmit, null);
  c.initialize(); assert.equal(typeof f.nodes.get('feedbackIssueForm').onsubmit, 'function'); c.dispose();
});

test('denied feedback initial load clears private UI and displays a local denial', async () => {
  const f = fixture('feedback', { rpc: async () => ({ error: { code: '42501' } }) });
  f.c.initialize(); f.c.setSession({ user: { id: 'admin' } }, true); await f.c.open();
  assert.equal(f.nodes.get('adminFeedbackRows').children.length, 0);
  assert.equal(f.nodes.get('adminFeedbackMessage').textContent, 'admin.denied');
});
