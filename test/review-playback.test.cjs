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
  const repository = create({ load: () => ({ history: [], reviewCards: cards, reviewSettings: { newCardsPerDay: 1 } }),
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
test('review playback reads only the actual daily queue and does not introduce or rate cards', () => {
  const f = fixture(), before = f.repository.getSnapshot();
  f.$('#reviewPlayAllButton').click();
  assert.equal(f.spoken[0].text, 'Card 1');
  assert.equal(f.$('#reviewStopPlaybackButton').disabled, false);
  f.finish();
  assert.deepEqual(f.spoken.map(item => item.text), ['Card 1', 'Original sentence', 'first old', 'Improved sentence', 'first new']);
  assert.deepEqual(f.repository.getSnapshot(), before);
  assert.equal(f.writes(), 0);
  assert.equal(f.$('#reviewStopPlaybackButton').disabled, true);
  assert.deepEqual(f.leases, [['acquire', 'speech'], ['release', 'speech']]);
  f.controller.dispose(); f.speech.dispose();
});
for (const action of ['stop', 'error', 'render', 'dispose', 'hide', 'replace']) {
  test(`review ${action} cancels playback, releases its lease and rejects stale callbacks without writes`, () => {
    const f = fixture(), before = f.repository.getSnapshot();
    f.$('#reviewPlayAllButton').click(); const stale = f.spoken[0];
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
test('empty or filtered-out queues disable playback, and changing language refreshes and stops the queue', () => {
  const empty = fixture([]);
  assert.equal(empty.$('#reviewPlayAllButton').disabled, true);
  empty.$('#reviewPlayAllButton').click(); assert.equal(empty.spoken.length, 0);
  assert.match(empty.$('#reviewSession').innerHTML, /review-empty/);
  empty.controller.dispose(); empty.speech.dispose();
  const f = fixture([card('en'), card('ja', { language: 'ja-JP' })]);
  f.$('#reviewPlayAllButton').click();
  f.$('#reviewLanguageFilter').querySelectorAll('[data-language]')[1].click();
  assert.equal(f.$('#reviewStopPlaybackButton').disabled, true);
  f.$('#reviewPlayAllButton').click(); f.finish();
  assert.ok(f.spoken.some(item => item.text === 'ja old'));
  assert.ok(!f.spoken.some(item => item.text === 'en old'));
  assert.equal(f.writes(), 0);
  f.controller.dispose(); f.speech.dispose();
});
test('repeated initialize does not duplicate playback handlers and dispose removes them before reinitialize', () => {
  const f = fixture(); f.controller.initialize(); f.controller.initialize();
  f.$('#reviewPlayAllButton').click();
  assert.equal(f.spoken.length, 1);
  f.controller.dispose(); f.controller.dispose();
  f.$('#reviewPlayAllButton').click(); assert.equal(f.spoken.length, 1);
  f.controller.initialize(); f.$('#reviewPlayAllButton').click();
  assert.equal(f.spoken.length, 2);
  f.controller.dispose(); f.speech.dispose();
});
test('the selected review language supplies the fallback for Japanese kanji while prompts remain in the interface language', () => {
  const f = fixture([card('ja', { language: 'ja-JP', before: '日本語', after: '改善文' })]);
  f.$('#reviewLanguageFilter').querySelectorAll('[data-language]')[1].click();
  f.$('#reviewPlayAllButton').click(); f.finish();
  assert.equal(f.spoken[0].text, 'Card 1');
  assert.equal(f.spoken[0].lang, 'en-US');
  assert.equal(f.spoken.find(item => item.text === '日本語').lang, 'ja-JP');
  f.controller.dispose(); f.speech.dispose();
});
