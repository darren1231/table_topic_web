const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createTranslateController } = require('../public/translate-ui.js');

class Element {
  constructor(value = '') {
    this.value = value; this.listeners = new Map(); this.hidden = false; this.disabled = false;
    this.classList = { toggle: (name, force) => { if (name === 'hidden') this.hidden = force; } };
  }
  addEventListener(name, handler) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(handler);
  }
  removeEventListener(name, handler) { this.listeners.get(name)?.delete(handler); }
  emit(name, event = {}) { this.listeners.get(name)?.forEach(handler => handler({ target: this, ...event })); }
}

function setup(overrides = {}) {
  const names = ['translateText', 'translateTarget', 'translateCount', 'translateButton',
    'translateStatus', 'translateResults', 'translateSignIn', 'translateCredits'];
  const elements = Object.fromEntries(names.map(name => [name, new Element()]));
  const authEvents = new Element();
  const storage = new Map();
  let owner = 'user-a';
  const calls = [], saved = [];
  const restored = [];
  const document = { getElementById: id => elements[id] };
  const controller = createTranslateController({ document,
    translate: async value => { calls.push(value); return { translation: result, usage: {}, cost: 0.1, balance: {} }; },
    addReviewCard: async card => { saved.push(card); return { status: 'added', card }; },
    restoreReviewCard: async id => { restored.push(id); return { status: 'restored', id }; },
    t: (key, variables = {}) => key === 'translation.counter'
      ? `${variables.count} / ${variables.limit}` : Object.entries(variables)
        .reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), key), getLocale: () => 'zh-TW',
    getOwner: () => owner, storage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    authEvents, makeId: () => 'card-id', now: () => '2026-11-30T00:00:00.000Z',
    onSignIn: () => { calls.push('sign-in'); }, onCreditExhausted: () => { calls.push('credits'); }, ...overrides,
  });
  const setOwner = value => { owner = value; authEvents.emit('tabletopics:auth'); };
  return { controller, elements, calls, saved, storage, restored, setOwner };
}

const result = { version: 1, targetLanguage: 'en-US', variants: [
  { style: 'formal', text: 'Formal', note: 'Formal note' },
  { style: 'conversational', text: 'Natural', note: 'Natural note' },
  { style: 'concise', text: 'Brief', note: 'Brief note' },
] };

test('input is limited to 300 Unicode code points while the counter remains accurate', () => {
  const f = setup();
  f.controller.initialize();
  f.elements.translateText.value = `${'a'.repeat(299)}😀b`;
  f.elements.translateText.emit('input');
  assert.equal(Array.from(f.elements.translateText.value).length, 300);
  assert.equal(f.elements.translateText.value.endsWith('😀'), true);
  assert.match(f.elements.translateCount.textContent, /300/);
  f.controller.dispose();
});

test('controller prevents duplicate requests and validates successful results', async () => {
  let release;
  const f = setup({ translate: async value => new Promise(resolve => {
    f.calls.push(value); release = () => resolve({ translation: result, usage: { inputTokens: 4 }, cost: 0.2 });
  }) });
  f.elements.translateText.value = 'Hello';
  f.controller.initialize();
  f.elements.translateButton.emit('click');
  f.elements.translateButton.emit('click');
  assert.equal(f.calls.length, 1);
  assert.equal(f.controller.getState().phase, 'loading');
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.controller.getState().phase, 'ready');
  assert.match(f.elements.translateResults.innerHTML, /Formal/);
  f.controller.dispose();
});

test('editing source or target invalidates pending results and account changes discard ready results', async () => {
  let release;
  const f = setup({ translate: () => new Promise(resolve => { release = resolve; }) });
  f.elements.translateText.value = 'Hello';
  f.controller.initialize();
  f.elements.translateButton.emit('click');
  f.elements.translateText.emit('input');
  release({ translation: result, usage: {}, cost: 0 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.controller.getState().phase, 'idle');
  assert.equal(f.elements.translateResults.innerHTML, '');
  f.elements.translateButton.emit('click');
  release({ translation: result, usage: {}, cost: 0 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.controller.getState().phase, 'ready');
  f.setOwner('user-b');
  assert.equal(f.controller.getState().phase, 'idle');
  assert.equal(f.elements.translateResults.innerHTML, '');
  f.controller.dispose();
});

test('sign-in and exhausted-credit failures preserve input and expose their action callbacks', async () => {
  const f = setup({ translate: async () => { throw Object.assign(new Error(), { code: 'unauthorized' }); } });
  f.elements.translateText.value = 'Keep this';
  f.controller.initialize();
  f.elements.translateButton.emit('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.elements.translateText.value, 'Keep this');
  assert.equal(f.elements.translateSignIn.hidden, false);
  f.elements.translateSignIn.emit('click');
  assert.equal(f.calls.at(-1), 'sign-in');
  f.controller.dispose();

  const credit = setup({ translate: async () => { throw Object.assign(new Error(), { code: 'credit_exhausted' }); } });
  credit.elements.translateText.value = 'Keep this';
  credit.controller.initialize();
  credit.elements.translateButton.emit('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(credit.elements.translateCredits.hidden, false);
  credit.elements.translateCredits.emit('click');
  assert.equal(credit.calls.at(-1), 'credits');
  credit.controller.dispose();
});

const tick = () => new Promise(resolve => setImmediate(resolve));
test('translation cards play only their text, stop, copy, and release timers on disposal', async () => {
  const played = [], copied = [], timers = new Map();
  let stops = 0, end;
  const f = setup({
    playTexts: (texts, options) => { played.push([texts, options.language]); end = options.onEnd; return true; },
    stopAll: () => { stops++; end?.(); },
    copyText: async text => { copied.push(text); },
    setTimeout: fn => { timers.set(1, fn); return 1; },
    clearTimeout: id => timers.delete(id),
  });
  f.controller.initialize(); f.controller.initialize();
  f.elements.translateText.value = 'Hello';
  f.elements.translateButton.emit('click'); await tick();
  const click = dataset => f.elements.translateResults.emit('click', { target: { dataset } });
  click({ listenStyle: 'formal' });
  assert.deepEqual(played, [[['Formal'], 'en-US']]);
  assert.match(f.elements.translateResults.innerHTML, /translation.stop/);
  click({ listenStyle: 'formal' });
  assert.equal(stops, 1);
  click({ copyStyle: 'conversational' }); await tick();
  assert.deepEqual(copied, ['Natural']);
  assert.match(f.elements.translateResults.innerHTML, /translation.copied/);
  assert.equal(timers.size, 1);
  click({ listenStyle: 'concise' });
  f.elements.translateButton.emit('click'); await tick();
  assert.equal(stops, 2);
  f.controller.dispose();
  assert.equal(timers.size, 0);
  click({ listenStyle: 'formal' });
  assert.equal(played.length, 2);
});
test('copy failures are visible and stale copy completions after reset are ignored', async () => {
  let resolve;
  const f = setup({ copyText: async () => { throw Error('denied'); } });
  f.controller.initialize(); f.elements.translateText.value = 'Hello';
  f.elements.translateButton.emit('click'); await tick();
  f.elements.translateResults.emit('click', { target: { dataset: { copyStyle: 'formal' } } }); await tick();
  assert.match(f.elements.translateResults.innerHTML, /translation.copyError/);
  f.controller.dispose();
  const g = setup({ copyText: () => new Promise(done => { resolve = done; }) });
  g.controller.initialize(); g.elements.translateText.value = 'Hello';
  g.elements.translateButton.emit('click'); await tick();
  g.elements.translateResults.emit('click', { target: { dataset: { copyStyle: 'formal' } } });
  g.controller.invalidate(); resolve(); await tick();
  assert.equal(g.elements.translateResults.innerHTML, '');
  g.controller.dispose();
});
test('account change and stale speech callbacks cannot stop a new card', async () => {
  const endings = [];
  let stops = 0;
  const f = setup({ playTexts: (texts, options) => { endings.push(options.onEnd); return true; },
    stopAll: () => { stops++; } });
  f.controller.initialize(); f.elements.translateText.value = 'Hello';
  f.elements.translateButton.emit('click'); await tick();
  const click = style => f.elements.translateResults.emit('click', { target: { dataset: { listenStyle: style } } });
  click('formal'); click('concise'); endings[0]();
  assert.match(f.elements.translateResults.innerHTML, /data-listen-style="concise">\s+translation.stop/);
  f.setOwner('user-b');
  assert.equal(stops, 2);
  endings[1]();
  assert.equal(f.elements.translateResults.innerHTML, '');
  f.controller.dispose();
});
test('clipboard fallback removes the temporary field and restores focus even on failure', async () => {
  const f = setup();
  let removed = 0, focused = 0, selected = 0;
  // Exercise the controller through the same DOM capability used in the browser.
  const elements = f.elements;
  const g = createTranslateController({
    document: { getElementById: id => elements[id],
      activeElement: { focus: () => focused++ },
      body: { append: () => {} },
      createElement: () => ({ style: {}, select: () => selected++, remove: () => removed++ }),
      execCommand: () => false },
    translate: async () => ({ translation: result }), addReviewCard: async () => {},
    t: key => key, getLocale: () => 'zh-TW', getOwner: () => 'user-a',
    onSignIn() {}, onCreditExhausted() {},
  });
  g.initialize(); elements.translateText.value = 'Hello';
  elements.translateButton.emit('click'); await tick();
  elements.translateResults.emit('click', { target: { dataset: { copyStyle: 'formal' } } }); await tick();
  assert.equal(selected, 1); assert.equal(removed, 1); assert.equal(focused, 1);
  assert.match(elements.translateResults.innerHTML, /translation.copyError/);
  g.dispose();
});
test('repeated copy clicks share one pending operation and cannot orphan feedback timers', async () => {
  let finish, calls = 0, next = 0;
  const timers = new Map();
  const f = setup({ copyText: () => { calls++; return new Promise(resolve => { finish = resolve; }); },
    setTimeout: fn => { timers.set(++next, fn); return next; }, clearTimeout: id => timers.delete(id) });
  f.controller.initialize(); f.elements.translateText.value = 'Hello';
  f.elements.translateButton.emit('click'); await tick();
  const click = () => f.elements.translateResults.emit('click', { target: { dataset: { copyStyle: 'formal' } } });
  click(); click(); assert.equal(calls, 1);
  finish(); await tick(); assert.equal(timers.size, 1);
  f.controller.dispose(); assert.equal(timers.size, 0);
});

const { create } = require('../public/practice-repository.js');
function segmentFixture(overrides = {}) {
  let raw = JSON.stringify({ history: [] }), fail = false;
  const repository = create({ load: () => JSON.parse(raw), readRaw: () => raw,
    write: value => { if (fail) throw Error('quota'); raw = value; } });
  const f = setup({
    getReviewCards: () => repository.getSnapshot().reviewCards,
    addReviewCard: card => repository.addReviewCard(card),
    restoreReviewCard: id => repository.restoreReviewCard(id),
    trashReviewCard: id => repository.trashCards([id]),
    confirm: () => true,
    ...overrides,
  });
  f.controller.initialize(); f.elements.translateText.value = 'Hello';
  const toggle = async (checked, style = 'formal', index = 0) => {
    f.elements.translateResults.emit('change', { target: { checked, dataset: { segmentStyle: style, segmentIndex: String(index) } } });
    await tick();
  };
  return { ...f, repository, toggle, fail: value => { fail = value; }, raw: () => JSON.parse(raw) };
}
test('segments start unchecked, commit as new cards, deduplicate, trash and restore through repository', async () => {
  const f = segmentFixture();
  f.elements.translateButton.emit('click'); await tick();
  assert.match(f.elements.translateResults.innerHTML, /type="checkbox"/);
  assert.doesNotMatch(f.elements.translateResults.innerHTML, / checked/);
  await f.toggle(true); await f.toggle(true);
  let cards = f.repository.getSnapshot().reviewCards;
  assert.equal(cards.length, 1); assert.equal(cards[0].introducedAt, null); assert.equal(cards[0].dueAt, null);
  assert.equal(cards[0].before, 'Hello'); assert.equal(cards[0].after, 'Formal');
  await f.toggle(false); assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'trashed');
  await f.toggle(true); assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'active');
  f.elements.translateButton.emit('click'); await tick();
  assert.match(f.elements.translateResults.innerHTML, / checked/);
  assert.equal(f.repository.getSnapshot().reviewCards.length, 1);
  f.controller.dispose(); await f.toggle(false);
  assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'active');
});
test('reviewed cards require confirmation and failed commits preserve storage and checkbox state', async () => {
  let allow = false, confirmations = 0;
  const f = segmentFixture({ confirm: () => { confirmations++; return allow; } });
  f.elements.translateButton.emit('click'); await tick(); await f.toggle(true);
  const id = f.repository.getSnapshot().reviewCards[0].id;
  f.repository.rateCard(id, 'good');
  await f.toggle(false);
  assert.equal(confirmations, 1); assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'active');
  allow = true; f.fail(true);
  const before = f.raw(); await f.toggle(false);
  assert.deepEqual(f.raw(), before); assert.deepEqual(f.repository.getSnapshot().reviewCards, before.reviewCards);
  assert.match(f.elements.translateResults.innerHTML, /translation.error.save/);
  assert.match(f.elements.translateResults.innerHTML, / checked/);
  f.fail(false); await f.toggle(false);
  assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'trashed');
  f.controller.dispose();
});
test('failed additions and restores show failure without changing the committed selection', async () => {
  const f = segmentFixture();
  f.elements.translateButton.emit('click'); await tick();
  f.fail(true); await f.toggle(true);
  assert.equal(f.repository.getSnapshot().reviewCards.length, 0);
  assert.doesNotMatch(f.elements.translateResults.innerHTML, / checked/);
  assert.match(f.elements.translateResults.innerHTML, /translation.error.save/);
  f.fail(false); await f.toggle(true); await f.toggle(false);
  f.fail(true); await f.toggle(true);
  assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'trashed');
  assert.doesNotMatch(f.elements.translateResults.innerHTML, / checked/);
  f.fail(false); await f.toggle(true);
  assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'active');
  f.controller.dispose();
});
test('stale selection completions cannot change a new request, account or disposed controller', async () => {
  for (const reset of ['translate', 'account', 'dispose']) {
    let reject, requests = 0;
    const f = segmentFixture({ addReviewCard: () => {
      requests++; return new Promise((resolve, no) => { reject = no; });
    } });
    f.elements.translateButton.emit('click'); await tick();
    await f.toggle(true); await f.toggle(true);
    assert.equal(requests, 1);
    if (reset === 'translate') { f.elements.translateButton.emit('click'); await tick(); }
    if (reset === 'account') f.setOwner('user-b');
    if (reset === 'dispose') f.controller.dispose();
    const before = f.elements.translateResults.innerHTML;
    reject(Error('old storage failure')); await tick();
    assert.equal(f.elements.translateResults.innerHTML, before);
    assert.deepEqual(f.controller.getState().saving, []);
    f.controller.dispose();
  }
});
test('pending confirmation cannot trash cards after a new translation, account change or disposal', async () => {
  for (const reset of ['translate', 'account', 'dispose']) {
    let accept;
    const f = segmentFixture({ confirm: () => new Promise(resolve => { accept = resolve; }) });
    f.elements.translateButton.emit('click'); await tick(); await f.toggle(true);
    const id = f.repository.getSnapshot().reviewCards[0].id;
    f.repository.rateCard(id, 'good'); await f.toggle(false);
    if (reset === 'translate') { f.elements.translateButton.emit('click'); await tick(); }
    if (reset === 'account') f.setOwner('user-b');
    if (reset === 'dispose') f.controller.dispose();
    accept(true); await tick();
    assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'active');
    f.controller.dispose();
  }
});
test('independent segment operations preserve old cards and respect the daily new-card limit', async () => {
  const multi = { ...result, variants: result.variants.map(v => ({ ...v, segments: [
    { source: 'First', target: `${v.text} one` }, { source: 'Second', target: `${v.text} two` }] })) };
  const f = segmentFixture({ translate: async () => ({ translation: multi }) });
  const old = { id: 'old-whole-card', sourceType: 'translation', language: 'en-US', translationStyle: 'formal',
    before: 'First Second', after: 'Formal one Formal two', status: 'active', dueAt: '2026-01-01T00:00:00Z' };
  f.repository.addReviewCard(old);
  f.elements.translateText.value = 'First Second';
  f.elements.translateButton.emit('click'); await tick();
  await Promise.all([f.toggle(true, 'formal', 0), f.toggle(true, 'formal', 1)]);
  const cards = f.repository.getSnapshot().reviewCards;
  assert.deepEqual(cards[0], old); assert.equal(cards.length, 3);
  assert.deepEqual(cards.slice(1).map(c => [c.before, c.after, c.segmentIndex, c.segmentCount]),
    [['First', 'Formal one', 0, 2], ['Second', 'Formal two', 1, 2]]);
  const queue = require('../public/review-cards.js').todaysNewCards(cards, { newCardsPerDay: 1 });
  assert.equal(queue.length, 1); assert.equal(queue[0].introducedAt, null);
  f.controller.dispose();
});
test('content duplicates use the existing card identity, including trash restore', async () => {
  const f = segmentFixture();
  const existing = { id: 'different-id', sourceType: 'translation', language: 'en-US', translationStyle: 'formal',
    before: ' Hello ', after: 'Formal', status: 'trashed', dueAt: '2026-01-01T00:00:00Z' };
  f.repository.addReviewCard(existing);
  f.elements.translateButton.emit('click'); await tick(); await f.toggle(true);
  const cards = f.repository.getSnapshot().reviewCards;
  assert.equal(cards.length, 1); assert.equal(cards[0].id, 'different-id'); assert.equal(cards[0].status, 'active');
  assert.equal(cards[0].dueAt, existing.dueAt);
  f.controller.dispose();
});
test('successful stale add outcomes cannot restore another card or publish stale success', async () => {
  let finish, restores = 0, updates = 0;
  const f = segmentFixture({ addReviewCard: () => new Promise(resolve => { finish = resolve; }),
    restoreReviewCard: () => { restores++; }, onReviewChanged: () => { updates++; } });
  f.elements.translateButton.emit('click'); await tick(); await f.toggle(true);
  f.elements.translateButton.emit('click'); await tick();
  finish({ status: 'trashed', card: { id: 'old' } }); await tick();
  assert.equal(restores, 0); assert.equal(updates, 0);
  assert.doesNotMatch(f.elements.translateResults.innerHTML, / checked/);
  f.controller.dispose();
});
