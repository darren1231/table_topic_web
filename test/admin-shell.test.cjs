const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Element } = require('./helpers/frontend.cjs');
const { createAdminController } = require('../public/admin/shell.js');
function fixture({ rpc = async () => ({ data: true }), hash = '', panelError = false, schedule = fn => fn(), cancelSchedule } = {}) {
  const nodes = new Map();
  const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, new Element()); return nodes.get(id); },
    createElement: tag => new Element(tag), querySelectorAll: () => [] };
  const navigation = new EventTarget(); navigation.location = { hash };
  let listener, unsubscribed = 0;
  const calls = [], sessions = [], opens = [];
  const panels = ['usage', 'tokens'].map(id => ({ id, title: id, initialize() {},
    setSession(session, allowed) { sessions.push([id, session?.user?.id, allowed]); },
    async open() { opens.push(id); if (panelError && id === 'usage') throw new Error('PRIVATE_TOKEN'); }, dispose() {} }));
  const controller = createAdminController({ document, navigation, panels, t: key => key, schedule, cancelSchedule,
    logger: { error() {} }, client: { rpc: async name => { calls.push(name); return rpc(name); },
      auth: { getSession: async () => ({ data: { session: { user: { id: 'admin' }, access_token: 'PRIVATE_TOKEN' } } }),
        onAuthStateChange(fn) { listener = fn; return { data: { subscription: { unsubscribe() { unsubscribed++; } } } }; },
        signOut: async () => ({}) } } });
  return { controller, nodes, calls, sessions, opens, navigation, panels, auth: (...args) => listener(...args), unsubscribed: () => unsubscribed };
}
test('home checks am_i_admin only; hash navigation opens just the requested panel', async () => {
  const f = fixture(); await f.controller.initialize();
  assert.deepEqual(f.calls, ['am_i_admin']); assert.deepEqual(f.opens, []);
  f.navigation.location.hash = '#usage'; await f.controller.navigate();
  assert.deepEqual(f.opens, ['usage']);
  f.navigation.location.hash = '#tokens'; await f.controller.navigate(); assert.deepEqual(f.opens, ['usage', 'tokens']);
  f.navigation.location.hash = '#unknown'; await f.controller.navigate();
  assert.equal(f.nodes.get('adminHome').classList.contains('hidden'), false);
});
test('bookmarked hash restores a panel and failed panel does not disable another', async () => {
  const f = fixture({ hash: '#usage', panelError: true }); await f.controller.initialize();
  assert.equal(f.nodes.get('adminData').classList.contains('hidden'), false);
  f.navigation.location.hash = '#tokens'; await f.controller.navigate(); assert.equal(f.opens.at(-1), 'tokens');
});
test('late authorization after sign out cannot authorize or open a panel', async () => {
  let resolve; const f = fixture({ hash: '#usage', rpc: () => new Promise(done => { resolve = done; }) });
  const pending = f.controller.initialize(); await new Promise(setImmediate);
  await f.controller.signOut(); resolve({ data: true }); await pending;
  assert.deepEqual(f.opens, []); assert.equal(f.nodes.get('adminData').classList.contains('hidden'), true);
});
test('initialize is idempotent, dispose unsubscribes and old callbacks have no effect', async () => {
  const f = fixture(); await f.controller.initialize(); await f.controller.initialize(); assert.equal(f.calls.length, 1);
  f.controller.dispose(); assert.equal(f.unsubscribed(), 1);
  await f.auth('SIGNED_IN', { user: { id: 'other' } }); assert.equal(f.calls.length, 1);
  f.navigation.location.hash = '#usage'; f.navigation.dispatchEvent(new Event('hashchange')); assert.deepEqual(f.opens, []);
});
test('authorization false and malformed RPC results never expose panels', async () => {
  for (const data of [false, [], null, 'true']) {
    const f = fixture({ rpc: async () => ({ data }), hash: '#usage' }); await f.controller.initialize();
    assert.deepEqual(f.opens, []); assert.equal(f.nodes.get('adminData').classList.contains('hidden'), true);
  }
});

test('authorization errors redact session tokens and bearer/JWT values from logs', async () => {
  const logs = [];
  const nodes = new Map();
  const document = { getElementById(id) { if (!nodes.has(id)) nodes.set(id, new Element()); return nodes.get(id); },
    querySelectorAll: () => [], createElement: tag => new Element(tag) };
  let brokenSession = false;
  const controller = createAdminController({ document, panels: [], navigation: new EventTarget(),
    logger: { error(...values) { logs.push(values); } }, client: {
      auth: { onAuthStateChange() {}, getSession: async () => brokenSession
        ? { error: { code: 'FAIL', message: 'PRIVATE_TOKEN REFRESH_TOKEN Bearer hidden eyJheader.payload.signature' } }
        : { data: { session: { user: { id: 'admin' }, access_token: 'PRIVATE_TOKEN', refresh_token: 'REFRESH_TOKEN' } } } },
      rpc: async () => ({ data: true }),
    } });
  await controller.initialize(); brokenSession = true; await controller.refresh();
  assert.equal(logs.length, 1);
  assert.ok(!/PRIVATE_TOKEN|REFRESH_TOKEN|Bearer hidden|eyJheader/.test(JSON.stringify(logs)));
});

test('shell cancels deferred auth tasks when replaced or disposed', async () => {
  const tasks = new Map(); let id = 0;
  const f = fixture({ schedule(fn) { tasks.set(++id, fn); return id; }, cancelSchedule(handle) { tasks.delete(handle); } });
  await f.controller.initialize();
  f.auth('SIGNED_IN', { user: { id: 'first' } }); assert.equal(tasks.size, 1);
  f.auth('SIGNED_IN', { user: { id: 'second' } }); assert.equal(tasks.size, 1);
  f.controller.dispose(); assert.equal(tasks.size, 0);
});

test('old account authorization cannot override a newer authorized session', async () => {
  const pending = [];
  const f = fixture({ hash: '#usage', rpc: () => new Promise(resolve => pending.push(resolve)) });
  const initializing = f.controller.initialize(); await new Promise(setImmediate);
  f.auth('SIGNED_IN', { user: { id: 'new-admin' } });
  pending[1]({ data: true }); await new Promise(setImmediate);
  pending[0]({ data: false }); await initializing;
  assert.equal(f.nodes.get('adminData').classList.contains('hidden'), false);
  assert.equal(f.sessions.filter(item => item[2]).at(-1)[1], 'new-admin');
  assert.deepEqual(f.opens, ['usage']);
});

test('a late panel failure cannot overwrite the status of a different open panel', async () => {
  const f = fixture(); await f.controller.initialize(); let fail;
  f.panels[0].open = () => new Promise((resolve, reject) => { fail = reject; });
  f.navigation.location.hash = '#usage'; const pending = f.controller.navigate();
  f.navigation.location.hash = '#tokens'; await f.controller.navigate();
  fail(new Error('old failure')); await pending;
  assert.equal(f.nodes.get('adminStatus').textContent, '');
  assert.equal(f.nodes.get('adminPanel-tokens').classList.contains('hidden'), false);
});
