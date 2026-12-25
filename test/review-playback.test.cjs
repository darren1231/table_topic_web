const assert = require('node:assert/strict');
const { test } = require('node:test');
const { browser } = require('./helpers/frontend.cjs');
const { practiceDom } = require('./helpers/practice-dom.cjs');
const { create } = require('../public/practice-repository.js');
const { createReviewController } = require('../public/review-ui.js');
const { createSpeechController } = require('../public/speech-controller.js');
const SpeechUtils = require('../public/speech-utils.js');
const Stats = require('../public/practice-stats.js');
const Display = require('../public/practice-display.js');
const { escapeHtml } = require('../public/html-utils.js');
const messages = require('../public/locales/en-US.json').messages;
const now = Date.parse('2026-12-25T04:00:00Z');
const card = (id, extra = {}) => ({ id, language: 'en-US', status: 'active', before: `${id} old`, after: `${id} new`,
  introducedAt: null, dueAt: null, createdAt: '2026-12-20T00:00:00Z', ...extra });
function fixture(cards = [card('first'), card('second')]) {
  const dom = practiceDom(), b = browser({ createElement: dom.createElement });
  const document = b.context.document;
  document.querySelector = selector => dom.ids.get(selector) || b.get(selector);
  const $ = selector => document.querySelector(selector);
  $('#reviewLanguageFilter').innerHTML = '<button data-language="all"></button><button data-language="ja-JP"></button>';
  let writes = 0;
  const repository = create({ load: () => ({ history: [], reviewCards: cards, reviewSettings: { newCardsPerDay: 2 } }),
    write() { writes++; } });
  const spoken = [], timers = new Map(), leases = []; let timerId = 0;
  const synthesis = { getVoices: () => [], speak: item => spoken.push(item), cancel() {},
    addEventListener() {}, removeEventListener() {}, pause() {}, resume() {} };
  class Utterance { constructor(text) { this.text = text; } }
  const t = (key, vars = {}) => Object.entries(vars).reduce((text, [name, value]) =>
    text.replaceAll(`{${name}}`, String(value)), messages[key] || key);
  const speech = createSpeechController({ speechSynthesis: synthesis, SpeechSynthesisUtterance: Utterance, SpeechUtils,
    document, readSettings: () => ({ voiceURI: '', rate: .9 }), writeSettings() { throw Error('Unexpected settings write'); },
    wakeLock: { acquire: owner => leases.push(['acquire', owner]), release: owner => leases.push(['release', owner]) },
    t, ui: (_zh, en) => en, toast() {}, setTimeout: callback => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: id => timers.delete(id) });
  const controller = createReviewController({ document, repository, t, ui: (_zh, en) => en, toast() {}, confirm: () => true,
    now: () => now, getLocale: () => 'en-US', localDateKey: Stats.localDateKey, formatDate: Display.formatDate,
    escapeHtml, finiteNumber: Number, safeClass: (_value, _allowed, fallback) => fallback, safeDataId: value => value,
    playTexts: speech.playTexts, stopPlayback: speech.stopAll });
  controller.initialize(); controller.render();
  function finish() {
    let index = 0;
    while (index < spoken.length) {
      spoken[index++].onend();
      if (timers.size) { const [id, callback] = [...timers][0]; timers.delete(id); callback(); }
      assert.ok(index < 100, 'Playback should finish');
    }
  }
  return { controller, repository, speech, $, spoken, timers, leases, finish, writes: () => writes, document };
}
test('review playback reads only the displayed card and does not introduce or rate cards', () => {
  const f = fixture(), before = f.repository.getSnapshot();
  f.$('#reviewPlayCardButton').click();
  assert.equal(f.spoken[0].text, 'Original sentence');
  assert.equal(f.$('#reviewStopPlaybackButton').disabled, false);
  f.finish();
  assert.deepEqual(f.spoken.map(item => item.text), ['Original sentence', 'first old', 'Improved sentence', 'first new']);
  assert.deepEqual(f.repository.getSnapshot(), before);
  assert.equal(f.writes(), 0);
  assert.equal(f.$('#reviewStopPlaybackButton').disabled, true);
  assert.deepEqual(f.leases, [['acquire', 'speech'], ['release', 'speech']]);
  f.controller.dispose(); f.speech.dispose();
});
for (const action of ['stop', 'error', 'render', 'dispose', 'hide', 'replace']) {
  test(`review ${action} cancels playback, releases its lease and rejects stale callbacks without writes`, () => {
    const f = fixture(), before = f.repository.getSnapshot();
    f.$('#reviewPlayCardButton').click(); const stale = f.spoken[0];
    if (action === 'stop') f.$('#reviewStopPlaybackButton').click();
    if (action === 'error') stale.onerror({ error: 'network' });
    if (action === 'render') f.controller.render();
    if (action === 'dispose') f.controller.dispose();
    if (action === 'hide') {
      f.document.visibilityState = 'hidden'; f.document.dispatchEvent({ type: 'visibilitychange' });
    }
    if (action === 'replace') f.speech.playTexts(['Advice replacement.'], { language: 'en-US' });
    const count = f.spoken.length;
    stale.onend(); stale.onerror({ error: 'network' });
    assert.equal(f.spoken.length, count);
    assert.equal(f.timers.size, 0);
    assert.equal(f.$('#reviewStopPlaybackButton').disabled, true);
    assert.deepEqual(f.repository.getSnapshot(), before);
    assert.equal(f.writes(), 0);
    assert.ok(f.leases.some(call => call[0] === 'release'));
    f.controller.dispose(); f.speech.dispose();
  });
}
test('empty queues hide playback, and changing language refreshes and stops the current card', () => {
  const empty = fixture([]);
  assert.ok(!empty.$('#reviewSession').innerHTML.includes('reviewPlayCardButton'));
  assert.equal(empty.spoken.length, 0);
  assert.match(empty.$('#reviewSession').innerHTML, /review-empty/);
  empty.controller.dispose(); empty.speech.dispose();
  const f = fixture([card('en'), card('ja', { language: 'ja-JP' })]);
  f.$('#reviewPlayCardButton').click();
  f.$('#reviewLanguageFilter').querySelectorAll('[data-language]')[1].click();
  assert.equal(f.$('#reviewStopPlaybackButton').disabled, true);
  f.$('#reviewPlayCardButton').click(); f.finish();
  assert.ok(f.spoken.some(item => item.text === 'ja old'));
  assert.ok(!f.spoken.some(item => item.text === 'en old'));
  assert.equal(f.writes(), 0);
  f.controller.dispose(); f.speech.dispose();
});
test('repeated initialize does not duplicate playback handlers and dispose removes them before reinitialize', () => {
  const f = fixture(); f.controller.initialize(); f.controller.initialize();
  f.$('#reviewPlayCardButton').click();
  assert.equal(f.spoken.length, 1);
  f.controller.dispose(); f.controller.dispose();
  f.$('#reviewPlayCardButton').click(); assert.equal(f.spoken.length, 1);
  f.controller.initialize(); f.controller.render(); f.$('#reviewPlayCardButton').click();
  assert.equal(f.spoken.length, 2);
  f.controller.dispose(); f.speech.dispose();
});
test('the selected review language supplies the fallback for Japanese kanji while prompts remain in the interface language', () => {
  const f = fixture([card('ja', { language: 'ja-JP', before: '日本語', after: '改善文' })]);
  f.$('#reviewLanguageFilter').querySelectorAll('[data-language]')[1].click();
  f.$('#reviewPlayCardButton').click(); f.finish();
  assert.equal(f.spoken[0].text, 'Original sentence');
  assert.equal(f.spoken[0].lang, 'en-US');
  assert.equal(f.spoken.find(item => item.text === '日本語').lang, 'ja-JP');
  f.controller.dispose(); f.speech.dispose();
});

test('revealed playback stops on rating and next playback reads only the next card', () => {
  const f = fixture();
  f.$('#reviewSession').querySelector('#revealAnswerButton').click();
  f.$('#reviewPlayCardButton').click(); const stale = f.spoken[0];
  f.$('#reviewSession').querySelectorAll('[data-rating]')[2].click();
  stale.onend();
  assert.equal(f.spoken.length, 1);
  assert.equal(f.$('#reviewStopPlaybackButton').disabled, true);
  f.$('#reviewPlayCardButton').click(); f.finish();
  assert.deepEqual(f.spoken.slice(1).map(item => item.text),
    ['Original sentence', 'second old', 'Improved sentence', 'second new']);
  assert.equal(f.writes(), 1);
  f.controller.dispose(); f.speech.dispose();
});

test('before and after reveal the same complete card includes optional grammar notes', () => {
  const f = fixture([card('first', { grammarExplanation: 'A grammar explanation.' }), card('second')]);
  const before = f.repository.getSnapshot();
  const expected = ['Original sentence', 'first old', 'Improved sentence', 'first new',
    'Grammar notes', 'A grammar explanation.'];
  f.$('#reviewPlayCardButton').click(); f.finish();
  assert.deepEqual(f.spoken.map(item => item.text), expected);
  f.$('#reviewSession').querySelector('#revealAnswerButton').click();
  f.$('#reviewPlayCardButton').click();
  // Complete only this second session; the earlier utterances have already finished.
  for (let index = expected.length; index < f.spoken.length; index++) {
    f.spoken[index].onend();
    const [id, callback] = [...f.timers][0]; f.timers.delete(id); callback();
  }
  assert.deepEqual(f.spoken.map(item => item.text), [...expected, ...expected]);
  assert.deepEqual(f.repository.getSnapshot(), before);
  assert.equal(f.writes(), 0);
  f.controller.dispose(); f.speech.dispose();
});
