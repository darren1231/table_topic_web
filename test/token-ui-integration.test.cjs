const assert = require('node:assert/strict');
const { test } = require('node:test');
const { app } = require('./helpers/frontend.cjs');

async function settle() {
  await new Promise(done => setImmediate(done));
  await new Promise(done => setImmediate(done));
}
async function openPanel(browser) {
  browser.get('#tokenHeader').click();
  await settle();
}

test('guest token header offers sign-in without fetching token data', () => {
  const b = app({ signedIn: false });
  let opened = false;
  b.get('#accountButton').onclick = () => { opened = true; };
  b.get('#tokenHeader').click();
  assert.equal(opened, true);
  assert.equal(b.tokenCalls.length, 0);
});

test('makeup and exchange require confirmation and refresh server credit after exchange', async () => {
  let state = { balance: 3300, streak: 0, checkedIn: false, canMakeup: true,
    makeupCost: 200, reward: 10, exchangeRate: 0.025 };
  let credit = 1;
  const b = app({ tokenFetch: async (url, init) => {
    if (url.endsWith('status')) return Response.json(state);
    if (url.endsWith('makeup')) {
      state = { ...state, balance: 3100, streak: 1, canMakeup: false, reward: 20 };
      return Response.json(state);
    }
    assert.equal(init.body, '{"units":1}'); credit = 1.025;
    state = { ...state, balance: 2100 };
    return Response.json({ units: 1, tokensSpent: 1000, creditAdded: 0.025,
      rateUsd: 0.025, status: state });
  }, balanceFetch: async () => Response.json({ spent: 1, credit, balance: credit - 1,
    exhausted: credit <= 1 }) });
  await openPanel(b);
  const before = b.tokenCalls.length;
  b.context.confirm = () => false;
  b.get('#tokenMakeupButton').click(); b.get('#tokenExchangeButton').click();
  assert.equal(b.tokenCalls.length, before);
  b.context.confirm = () => true;
  b.get('#tokenMakeupButton').click(); await settle();
  assert.equal(b.get('#tokenMakeupButton').classList.contains('hidden'), true);
  b.get('#tokenExchangeButton').click(); await settle();
  assert.match(b.get('#tokenBalance').textContent, /2,100/);
  assert.match(b.get('#systemAiBalance').textContent, /1\.0250/);
});

test('token panel renders server status and today then tomorrow reward after refresh', async () => {
  let checkedIn = false;
  const b = app({ tokenFetch: async () => Response.json({ balance: 1240, streak: 5,
    checkedIn, canMakeup: true, makeupCost: 200, reward: 80, exchangeRate: 0.025 }) });
  await openPanel(b);
  assert.equal(b.get('#tokenDialog').open, true);
  assert.match(b.get('#tokenHeader').textContent, /1,240/);
  assert.match(b.get('#tokenRewardLine').textContent, /80/);
  checkedIn = true;
  b.get('#tokenHeader').click(); await settle();
  assert.match(b.get('#tokenRewardLine').textContent, /100/);
  assert.equal(b.get('#tokenMakeupButton').classList.contains('hidden'), false);
  for (const id of ['tokenHeader', 'tokenBalance', 'tokenStreak', 'tokenToday',
    'tokenRewardLine', 'tokenExchangeHint', 'tokenPanelMessage']) {
    assert.equal(b.get(`#${id}`).htmlWrites, 0);
  }
});

test('analysis displays a check-in notice only for a validated new server award', async () => {
  let award = true;
  const b = app({ fetch: async () => Response.json({ text: 'Feedback',
    usage: { inputTokens: 1, outputTokens: 1 }, cost: 0.01,
    balance: { spent: 0.01, credit: 1, balance: 0.99, exhausted: false },
    checkIn: { checkedIn: award, reward: award ? 100 : 0, streak: 6, balance: 1240 } }) });
  await b.run("callSystemApi('respond', {instructions:'Coach', input:'Answer', kind:'analysis'}, getActiveProject(), 'analysis')");
  assert.match(b.get('#tokenCheckInNotice').textContent, /100/);
  assert.equal(b.get('#tokenCheckInNotice').classList.contains('hidden'), false);
  assert.equal(b.get('#tokenCheckInNotice').htmlWrites, 0);
  award = false;
  await b.run("callSystemApi('respond', {instructions:'Coach', input:'Answer', kind:'analysis'}, getActiveProject(), 'analysis')");
  assert.equal(b.get('#tokenCheckInNotice').classList.contains('hidden'), true);
});

test('business errors display translated messages and ignore duplicate clicks while waiting', async () => {
  let release, makeupCalls = 0;
  const b = app({ tokenFetch: async url => {
    if (url.endsWith('status')) return Response.json({ balance: 2000, streak: 0,
      checkedIn: false, canMakeup: true, makeupCost: 200, reward: 10, exchangeRate: 0.01 });
    makeupCalls++;
    return new Promise(resolve => { release = resolve; });
  } });
  await openPanel(b); b.context.confirm = () => true;
  b.get('#tokenMakeupButton').click(); await new Promise(done => setImmediate(done));
  assert.equal(b.get('#tokenMakeupButton').disabled, true);
  const before = b.tokenCalls.length;
  b.get('#tokenMakeupButton').click(); await settle();
  assert.equal(b.tokenCalls.length, before);
  assert.equal(makeupCalls, 1);
  release(Response.json({ error: 'makeup_unavailable' }, { status: 400 })); await settle();
  assert.equal(b.get('#tokenPanelMessage').textContent, b.context.I18n.translate('tokens.makeupUnavailable'));
});

test('sign-out clears token UI and late status replies cannot restore the old account', async () => {
  let resolve;
  const b = app({ signedIn: false, tokenFetch: () => new Promise(done => { resolve = done; }) });
  b.setUser('member-one'); await new Promise(done => setImmediate(done));
  b.setUser(null);
  resolve(Response.json({ balance: 9999, streak: 99, checkedIn: true, canMakeup: true,
    makeupCost: 200, reward: 0, exchangeRate: 0.01 }));
  await settle();
  assert.equal(b.get('#tokenHeader').textContent,
    b.context.I18n.translate('tokens.signInHint'));
  assert.equal(b.get('#tokenCheckInNotice').classList.contains('hidden'), true);
});

test('makeup eligibility uses the server flag even below its visible cost', async () => {
  const b = app({ tokenFetch: async () => Response.json({ balance: 150, streak: 0,
    checkedIn: false, canMakeup: true, makeupCost: 200, reward: 10, exchangeRate: 0.01 }) });
  await openPanel(b);
  assert.equal(b.get('#tokenMakeupButton').disabled, false);
  assert.equal(b.get('#tokenMakeupButton').classList.contains('hidden'), false);
  assert.equal(b.get('#tokenExchangeButton').disabled, true);
});

test('expired token status displays the sign-in action', async () => {
  const b = app({ tokenFetch: async () => Response.json({ error: 'unauthorized' }, { status: 401 }) });
  await openPanel(b);
  assert.match(b.get('#tokenPanelMessage').textContent, /sign in/i);
  assert.equal(b.get('#tokenSigninButton').classList.contains('hidden'), false);
  let opened = false; b.get('#accountButton').onclick = () => { opened = true; };
  b.get('#tokenSigninButton').click(); assert.equal(opened, true);
});

test('all four token catalogs are complete and translated, including the two reward lines', () => {
  const fs = require('node:fs'), path = require('node:path');
  const { publicDir } = require('./helpers/frontend.cjs');
  const catalogs = Object.fromEntries(['zh-TW', 'en-US', 'ja-JP', 'ar'].map(locale => [locale, JSON.parse(fs.readFileSync(path.join(publicDir, 'locales', `${locale}.json`), 'utf8')).messages]));
  const keys = Object.keys(catalogs['zh-TW']).filter(key => key.startsWith('tokens.'));
  for (const [locale, messages] of Object.entries(catalogs)) {
    assert.deepEqual(Object.keys(messages).filter(key => key.startsWith('tokens.')), keys);
    for (const key of keys) { assert.ok(messages[key]?.trim(), key); if (locale !== 'zh-TW') assert.notEqual(messages[key], catalogs['zh-TW'][key], `${locale}: ${key}`); }
  }
  assert.equal(catalogs['zh-TW']['tokens.todayReward'], '今天完成 AI 分析可得 {count} 枚');
  assert.equal(catalogs['zh-TW']['tokens.tomorrowReward'], '明天繼續可得 {count} 枚');
});
