const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createSystemAiUiController } = require('../public/system-ai-ui.js');

function setup(fetchBalance = async () => ({ exhausted: false, spent: 0, credit: 1 })) {
  let owner = null, changes = 0, notices = [], balances = [];
  const controller = createSystemAiUiController({ getOwner: () => owner,
    isSignedIn: () => Boolean(owner), fetchBalance, renderNotice: value => notices.push(value),
    renderBalance: value => balances.push(value), onOwnerChange: () => changes++, onUnauthorized() {} });
  return { controller, setOwner: value => { owner = value; }, changes: () => changes,
    notices, balances };
}

test('owner reset clears account balance and invalidates a pending refresh', async () => {
  let release;
  const ui = setup(() => new Promise(resolve => { release = resolve; }));
  ui.setOwner('member-one'); ui.controller.initialize();
  const initialChanges = ui.changes();
  const pending = ui.controller.refresh();
  await new Promise(resolve => setImmediate(resolve));
  ui.setOwner('member-two'); ui.controller.resetForOwner('member-two');
  release({ exhausted: true, spent: 1, credit: 1 });
  await pending;
  assert.equal(ui.controller.getBalance(), null);
  assert.equal(ui.controller.isExhausted(), false);
  assert.equal(ui.changes(), initialChanges + 1);
});

test('refresh accepts current balance and usage updates preserve owner isolation', async () => {
  const ui = setup(async () => ({ exhausted: true, spent: 1, credit: 1 }));
  ui.setOwner('member-one'); ui.controller.initialize();
  await ui.controller.refresh();
  assert.equal(ui.controller.isExhausted(), true);
  ui.controller.recordUsage({ exhausted: false, spent: 0.5, credit: 1 }, 'member-two');
  assert.equal(ui.controller.isExhausted(), true);
  ui.controller.recordUsage(null, 'member-one');
  assert.equal(ui.controller.getBalance(), null);
  assert.equal(ui.controller.isExhausted(), true);
});

test('initialize is idempotent and dispose prevents rendering pending results', async () => {
  let release;
  const ui = setup(() => new Promise(resolve => { release = resolve; }));
  ui.setOwner('member-one'); ui.controller.initialize(); ui.controller.initialize();
  const before = ui.notices.length;
  const pending = ui.controller.refresh();
  await new Promise(resolve => setImmediate(resolve));
  ui.controller.dispose();
  release({ exhausted: false, spent: 0, credit: 1 });
  await pending;
  assert.equal(ui.notices.length, before);
  assert.equal(ui.controller.getBalance(), null);
});
