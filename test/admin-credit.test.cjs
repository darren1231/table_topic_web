const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Element } = require('./helpers/frontend.cjs');
const { createCreditAdapter } = require('../public/admin-credit-adapter.js');
const { createCreditAdmin } = require('../public/admin-credit.js');
const record = { user_id: 'member', email: '<img src=x>', spent: '0.2', bonus_credit: '0', base_credit: '1', remaining: '0.8' };
function fixture(adapter = {}) {
  const nodes = new Map();
  const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, new Element()); return nodes.get(id); },
    createElement: tag => new Element(tag) };
  let adjustments = 0;
  const controller = createCreditAdmin({ document, t: key => key, confirm: () => true,
    adapter: { list: async () => [record], history: async () => [], adjust: async () => { adjustments++; }, ...adapter } });
  return { controller, nodes, document, count: () => adjustments };
}
test('credit adapter uses RPC contracts and rejects malformed results and sanitizes errors', async () => {
  const calls = [];
  const adapter = createCreditAdapter({ client: { rpc: async (name, args) => {
    calls.push([name, args]); return { data: name === 'admin_list_ai_credit' ? [record] : { id: 'id', remaining: 0 } };
  } } });
  assert.deepEqual(await adapter.list(), [record]);
  await adapter.adjust('member', '-0.5', 'reason');
  assert.deepEqual(calls[1], ['admin_adjust_ai_credit', { p_user_id: 'member', p_credit_usd: '-0.5', p_reason: 'reason' }]);
  const bad = createCreditAdapter({ client: { rpc: async () => ({ data: [{ ...record, remaining: 'NaN' }] }) } });
  await assert.rejects(bad.list(), { message: 'adminCredit.failed' });
  const denied = createCreditAdapter({ client: { rpc: async () => ({ error: { code: '42501', message: 'SECRET' } }) } });
  await assert.rejects(denied.list(), { message: 'adminCredit.denied' });
});
test('credit controller initializes once, adjusts once, validates and disposes handlers', async () => {
  const f = fixture(); const c = f.controller;
  c.initialize(); c.initialize(); c.setSession({ user: { id: 'admin' } }, true);
  await c.load(); await c.select('member');
  const amount = f.nodes.get('adminCreditAmount'), reason = f.nodes.get('adminCreditReason');
  amount.value = '0.00001'; reason.value = 'reason'; await c.adjust(); assert.equal(f.count(), 0);
  amount.value = '-0.5'; await Promise.all([c.adjust(), c.adjust()]); assert.equal(f.count(), 1);
  assert.equal(f.nodes.get('adminCreditMessage').textContent, 'adminCredit.saved');
  c.dispose(); f.nodes.get('adminCreditLoad').click(); await c.adjust(); assert.equal(f.count(), 1);
  assert.equal(f.nodes.get('adminCreditLoad').listeners.get('click').length, 0);
  c.initialize(); assert.equal(f.nodes.get('adminCreditLoad').listeners.get('click').length, 1); c.dispose();
});
test('credit controller ignores old list and history after account reset', async () => {
  let resolve;
  const f = fixture({ list: () => new Promise(done => { resolve = done; }) });
  f.controller.initialize(); f.controller.setSession({ user: { id: 'admin' } }, true);
  const pending = f.controller.load(); f.controller.setSession(null, false); resolve([record]); await pending;
  assert.equal(f.nodes.get('adminCreditRows').children.length, 0);
  f.controller.dispose();
});

test('old history and committed adjustment results cannot repopulate a new session', async () => {
  let finishHistory;
  const f = fixture({ history: () => new Promise(done => { finishHistory = done; }) });
  const c = f.controller;
  c.initialize(); c.setSession({ user: { id: 'admin' } }, true); await c.load();
  const pending = c.select('member');
  c.setSession({ user: { id: 'other' } }, true);
  finishHistory([{ id: 'old' }]); await pending;
  assert.equal(f.nodes.get('adminCreditHistory').children.length, 0);
  c.dispose();
  let finishAdjust;
  const g = fixture({ adjust: () => new Promise(done => { finishAdjust = done; }) });
  g.controller.initialize(); g.controller.setSession({ user: { id: 'admin' } }, true);
  await g.controller.load(); await g.controller.select('member');
  g.nodes.get('adminCreditAmount').value = '1'; g.nodes.get('adminCreditReason').value = 'reason';
  const adjusting = g.controller.adjust(); g.controller.dispose(); finishAdjust(); await adjusting;
  assert.equal(g.nodes.get('adminCreditRows').children.length, 0);
  assert.equal(g.nodes.get('adminCreditMessage').textContent, '');
});

test('failed writes preserve displayed balances and successful writes report reload failure separately', async () => {
  let failWrite = true, failLoad = false;
  const f = fixture({ list: async () => { if (failLoad) throw new Error('adminCredit.failed'); return [record]; },
    adjust: async () => { if (failWrite) throw new Error('adminCredit.insufficient'); failLoad = true; } });
  const c = f.controller;
  c.initialize(); c.setSession({ user: { id: 'admin' } }, true); await c.load(); await c.select('member');
  f.nodes.get('adminCreditAmount').value = '-1'; f.nodes.get('adminCreditReason').value = 'reason';
  await c.adjust();
  assert.equal(f.nodes.get('adminCreditMessage').textContent, 'adminCredit.insufficient');
  assert.equal(f.nodes.get('adminCreditRows').children[0].children[3].textContent, 'US$0.800000');
  failWrite = false; await c.adjust();
  assert.equal(f.nodes.get('adminCreditMessage').textContent, 'adminCredit.reloadFailed'); c.dispose();
});
