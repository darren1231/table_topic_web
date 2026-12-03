const assert = require('node:assert/strict');
const { test } = require('node:test');
const TokenUI = require('../public/token-ui.js');
const { app } = require('./helpers/frontend.cjs');

function fixture(options = {}) {
  const browser = app({ signedIn: false });
  const document = browser.context.document;
  const listeners = new Map();
  for (const id of ['tokenHeader', 'tokenClose', 'tokenSigninButton', 'tokenMakeupButton',
    'tokenExchangeButton', 'tokenExchangeUnits']) {
    const element = document.querySelector(`#${id}`);
    const events = new Map();
    element.addEventListener = (name, handler) => {
      const list = events.get(name) || [];
      list.push(handler); events.set(name, list);
    };
    element.removeEventListener = (name, handler) => {
      events.set(name, (events.get(name) || []).filter(item => item !== handler));
    };
    element.dispatch = name => (events.get(name) || []).forEach(handler => handler({ target: element }));
    listeners.set(id, events);
  }
  let owner = null;
  const api = options.api || { status: async () => ({ balance: 0, streak: 0,
    checkedIn: false, canMakeup: false, makeupCost: 200, reward: 10, exchangeRate: 0.01 }),
  makeup: async () => ({}), exchange: async () => ({}) };
  const controller = TokenUI.createTokenController({ document, tokenApi: () => api,
    getOwner: () => owner, t: browser.run('t'), getLocale: () => 'en-US',
    confirm: options.confirm || (() => true), onSignIn: options.onSignIn || (() => {}),
    onExchanged: options.onExchanged || (async () => {}) });
  return { browser, controller, listeners, getOwner: () => owner,
    setOwner: value => { owner = value; } };
}

test('initialize binds once, dispose detaches handlers, and reinitialize binds again', () => {
  let signIns = 0;
  const f = fixture({ onSignIn: () => { signIns++; } });
  f.controller.initialize(); f.controller.initialize();
  f.browser.get('#tokenHeader').dispatch('click');
  assert.equal(signIns, 1);
  f.controller.dispose(); f.controller.dispose();
  f.browser.get('#tokenHeader').dispatch('click');
  assert.equal(signIns, 1);
  f.controller.initialize();
  f.browser.get('#tokenHeader').dispatch('click');
  assert.equal(signIns, 2);
  f.controller.dispose();
});

test('open shows translated server status and setCheckIn renders only a validated award', async () => {
  const status = { balance: 1240, streak: 5, checkedIn: false, canMakeup: true,
    makeupCost: 200, reward: 80, exchangeRate: 0.025 };
  const f = fixture({ api: { status: async () => status, makeup: async () => status,
    exchange: async () => ({}) } });
  f.setOwner('member-one');
  await f.controller.open();
  assert.equal(f.browser.get('#tokenDialog').open, true);
  assert.match(f.browser.get('#tokenHeader').textContent, /1,240/);
  assert.match(f.browser.get('#tokenRewardLine').textContent, /80/);
  f.controller.setCheckIn({ checkedIn: true, reward: 100, streak: 6, balance: 1240 });
  assert.match(f.browser.get('#tokenCheckInNotice').textContent, /100/);
  f.controller.setCheckIn({ checkedIn: true, reward: -1, streak: 6, balance: 1240 });
  assert.equal(f.browser.get('#tokenCheckInNotice').classList.contains('hidden'), true);
  f.controller.dispose();
});

test('owner reset prevents an old status response from rendering over the new owner', async () => {
  let resolve;
  const f = fixture({ api: { status: () => new Promise(done => { resolve = done; }),
    makeup: async () => ({}), exchange: async () => ({}) } });
  f.setOwner('member-one'); f.controller.initialize();
  const pending = f.controller.refresh();
  f.setOwner('member-two'); f.controller.resetForOwner('member-two');
  resolve({ balance: 9999, streak: 99, checkedIn: true, canMakeup: true,
    makeupCost: 200, reward: 100, exchangeRate: 0.01 });
  await pending;
  assert.doesNotMatch(f.browser.get('#tokenHeader').textContent, /9,999/);
  assert.equal(f.browser.get('#tokenCheckInNotice').classList.contains('hidden'), true);
  f.controller.dispose();
});

test('action buttons ignore duplicate requests and exchange refreshes credit once', async () => {
  let releaseMakeup, makeupCalls = 0, exchanges = 0;
  let status = { balance: 3300, streak: 0, checkedIn: false, canMakeup: true,
    makeupCost: 200, reward: 10, exchangeRate: 0.025 };
  const f = fixture({ confirm: () => true, onExchanged: async () => { exchanges++; }, api: {
    status: async () => status,
    makeup: () => { makeupCalls++; return new Promise(done => { releaseMakeup = value => {
      status = { ...value, canMakeup: false }; done(status);
    }; }); },
    exchange: async () => ({ units: 1, tokensSpent: 1000, creditAdded: 0.025,
      rateUsd: 0.025, status: { ...status, balance: 2300 } })
  } });
  f.setOwner('member-one'); await f.controller.open(); f.controller.initialize();
  const button = f.browser.get('#tokenMakeupButton');
  const click = f.listeners.get('tokenMakeupButton').get('click')[0];
  const pending = click({ target: button });
  assert.equal(button.disabled, true);
  f.listeners.get('tokenMakeupButton').get('click')[0]({ target: button });
  assert.equal(makeupCalls, 1);
  releaseMakeup({ ...status, canMakeup: false, streak: 1 });
  await pending; await new Promise(done => setImmediate(done));
  assert.equal(button.classList.contains('hidden'), true);
  f.browser.get('#tokenExchangeUnits').value = '1';
  f.listeners.get('tokenExchangeButton').get('click')[0]({ target: f.browser.get('#tokenExchangeButton') });
  await new Promise(done => setImmediate(done));
  assert.equal(exchanges, 1);
  assert.match(f.browser.get('#tokenPanelMessage').textContent, /0.025/);
  f.controller.dispose();
});

test('opening for a new owner clears the previous balance before its status request settles', async () => {
  let f, release;
  const api = { status: () => f.getOwner() === 'member-two'
    ? new Promise(done => { release = done; })
    : Promise.resolve({ balance: 1240, streak: 1, checkedIn: false,
      canMakeup: false, makeupCost: 200, reward: 10, exchangeRate: 0.01 }),
  makeup: async () => ({}), exchange: async () => ({}) };
  f = fixture({ api }); f.setOwner('member-one'); await f.controller.open();
  assert.match(f.browser.get('#tokenHeader').textContent, /1,240/);
  f.setOwner('member-two'); const pending = f.controller.open();
  assert.doesNotMatch(f.browser.get('#tokenHeader').textContent, /1,240/);
  release({ balance: 2000, streak: 2, checkedIn: false, canMakeup: false,
    makeupCost: 200, reward: 20, exchangeRate: 0.01 });
  await pending;
  assert.match(f.browser.get('#tokenHeader').textContent, /2,000/);
  f.controller.dispose();
});
