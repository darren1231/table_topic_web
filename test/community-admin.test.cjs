const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Element } = require('./helpers/frontend.cjs');
const { createCommunityAdmin } = require('../public/community-admin.js');
test('admin reports load only on request, hide posts and ignore results after account reset or dispose', async () => {
  const nodes = new Map(), $ = id => { if (!nodes.has(id)) nodes.set(id, new Element()); return nodes.get(id); };
  const rows = [{ id: 'r', post_id: 'p', reason: '<b>Reported</b>', title: 'Title', status: 'open' }];
  let calls = 0, hideCalls = 0, finish;
  const adapter = { reports: async () => { calls++; return rows; }, hide: async () => { hideCalls++; return true; } };
  const c = createCommunityAdmin({ document: { getElementById: $, createElement: tag => new Element(tag) }, adapter, t: key => key });
  c.initialize(); c.initialize(); c.setSession({ user: { id: 'admin' } }, true);
  assert.equal(calls, 0); await c.load(); assert.equal(calls, 1);
  assert.equal($('communityAdminRows').children.length, 1);
  await c.hide('p'); assert.equal(hideCalls, 1);
  adapter.reports = () => new Promise(resolve => { finish = resolve; });
  const pending = c.load(); c.setSession(null, false); finish(rows); await pending;
  assert.equal($('communityAdminRows').children.length, 0);
  c.dispose(); $('communityAdminLoad').click(); assert.equal(calls, 1);
});
