const assert = require('node:assert/strict');
const { test } = require('node:test');
const SpeechController = require('../public/speech-controller.js');
const SpeechUtils = require('../public/speech-utils.js');
const WakeLock = require('../public/wake-lock.js');

function makeNode() {
  return { value: '', textContent: '', disabled: false, children: [], handlers: {},
    replaceChildren(...items) { this.children = items; }, append(item) { this.children.push(item); } };
}
function setup(sharedWakeLock) {
  const controls = makeNode(), play = makeNode(), stop = makeNode();
  const voice = makeNode(), rate = makeNode(), article = makeNode();
  const advicePlay = makeNode(), adviceStop = makeNode();
  article.textContent = 'First sentence. Second sentence.';
  controls.querySelector = selector => selector === '[data-speech-play]' ? play : stop;
  const container = { querySelector: selector => ({
    '[data-advice-play]': advicePlay, '[data-advice-stop]': adviceStop,
    '.speech-actions': controls, '[data-speech-voice]': voice,
    '[data-speech-rate]': rate, '.rewritten-speech': article
  })[selector] || null };
  let voicesChanged;
  const synthesis = { paused: false, spoken: [], cancels: 0, pauses: 0, resumes: 0,
    getVoices: () => [{ voiceURI: 'en', lang: 'en-US', name: 'English', localService: true }],
    speak(utterance) { this.spoken.push(utterance); }, cancel() { this.cancels++; },
    pause() { this.pauses++; }, resume() { this.resumes++; },
    addEventListener(name, callback) { if (name === 'voiceschanged') voicesChanged = callback; },
    removeEventListener(name, callback) { if (voicesChanged === callback) voicesChanged = null; } };
  const timers = new Map(); let timerId = 0, settings = { voiceURI: '', rate: 0.9 };
  const writes = [];
  const wakeLock = sharedWakeLock || { calls: [], acquire(owner) { this.calls.push(['acquire', owner]); },
    release(owner) { this.calls.push(['release', owner]); } };
  class Utterance { constructor(text) { this.text = text; } }
  const document = Object.assign(new EventTarget(), { createElement: makeNode, defaultView: new EventTarget() });
  const controller = SpeechController.createSpeechController({ speechSynthesis: synthesis,
    SpeechSynthesisUtterance: Utterance, SpeechUtils, document,
    readSettings: () => ({ ...settings }), writeSettings: next => { settings = next; writes.push(next); },
    getLocale: () => 'en-US', wakeLock, t: key => key, ui: (_zh, en) => en, toast() {},
    setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); } });
  return { controller, container, controls, play, stop, voice, rate, synthesis, timers, advicePlay, adviceStop,
    document, writes, wakeLock, settings: () => settings, voicesChanged: () => voicesChanged };
}

test('playback pauses, resumes and advances through queued speech chunks', () => {
  const f = setup();
  f.controller.bind(f.container, { text: f.container.querySelector('.rewritten-speech').textContent,
    language: 'en-US' });
  f.play.onclick();
  assert.equal(f.synthesis.spoken.length, 1);
  assert.deepEqual(f.wakeLock.calls, [['acquire', 'speech']]);
  f.play.onclick();
  assert.equal(f.synthesis.pauses, 1);
  assert.deepEqual(f.wakeLock.calls.at(-1), ['release', 'speech']);
  f.synthesis.paused = true;
  f.play.onclick();
  assert.equal(f.synthesis.resumes, 1);
  assert.deepEqual(f.wakeLock.calls.at(-1), ['acquire', 'speech']);
  f.synthesis.spoken[0].onend();
  assert.equal(f.timers.size, 1);
});

test('stop and rebind invalidate old callbacks so they cannot restart speech', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'First. Second.', language: 'en-US' });
  f.play.onclick();
  const stale = f.synthesis.spoken[0];
  f.stop.onclick();
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
  stale.onend();
  assert.equal(f.timers.size, 0);
  assert.equal(f.synthesis.spoken.length, 1);
  assert.equal(f.stop.disabled, true);
  f.controller.bind(f.container, { text: 'A new speech.', language: 'en-US' });
  stale.onerror({ error: 'interrupted' });
  assert.equal(f.synthesis.spoken.length, 1);
});

test('changing voice or rate persists settings and stops active playback', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'A speech.', language: 'en-US' });
  f.play.onclick();
  const beforeVoiceChange = f.synthesis.cancels;
  f.voice.value = 'en'; f.voice.onchange();
  assert.equal(f.synthesis.spoken.length, 1);
  assert.equal(f.synthesis.cancels, beforeVoiceChange + 1);
  assert.equal(f.settings().voiceURI, 'en');
  f.play.onclick();
  const beforeRateChange = f.synthesis.cancels;
  f.rate.value = '1.1'; f.rate.onchange();
  assert.equal(f.synthesis.cancels, beforeRateChange + 1);
  assert.equal(f.settings().rate, 1.1);
  assert.equal(f.writes.length, 2);
});

test('dispose stops speech and removes the voices-changed listener', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'A speech.', language: 'en-US' });
  f.play.onclick();
  assert.equal(typeof f.voicesChanged(), 'function');
  f.controller.dispose();
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
  assert.equal(f.synthesis.cancels, 2);
  assert.equal(f.voicesChanged(), null);
});

test('natural playback completion releases the speech wake lock', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Short.', language: 'en-US' });
  f.play.onclick();
  f.synthesis.spoken[0].onend();
  [...f.timers.values()][0]();
  assert.deepEqual(f.wakeLock.calls, [['acquire', 'speech'], ['release', 'speech']]);
});

test('speech playback and recording keep independent leases on one shared manager', async () => {
  const lock = { released: false, addEventListener() {}, async release() { this.released = true; } };
  const sharedWakeLock = WakeLock.createWakeLock({
    navigator: { wakeLock: { request: async () => lock } },
    document: { visibilityState: 'visible' }
  });
  await sharedWakeLock.acquire('recording');
  const f = setup(sharedWakeLock);
  f.controller.bind(f.container, { text: 'Short.', language: 'en-US' });
  f.play.onclick();
  await sharedWakeLock.release('recording');
  assert.equal(sharedWakeLock.getStatus(), 'active');
  f.stop.onclick();
  assert.equal(sharedWakeLock.getStatus(), 'idle');
  assert.equal(lock.released, true);
});

function flushOne(f) {
  const [id, callback] = [...f.timers][0];
  f.timers.delete(id); callback();
}
test('advice follows text order and releases its shared speech lease on completion', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Summary.', 'Improve.'] });
  f.advicePlay.onclick();
  assert.equal(f.synthesis.spoken[0].text, 'Summary.');
  assert.equal(f.adviceStop.disabled, false);
  f.synthesis.spoken[0].onend(); flushOne(f);
  assert.equal(f.synthesis.spoken[1].text, 'Improve.');
  f.synthesis.spoken[1].onend(); flushOne(f);
  assert.equal(f.adviceStop.disabled, true);
  assert.deepEqual(f.wakeLock.calls, [['acquire', 'speech'], ['release', 'speech']]);
});
test('advice and manuscript replace each other, release before reacquire and reject old callbacks', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Advice.'] });
  f.play.onclick(); const manuscript = f.synthesis.spoken.at(-1);
  f.advicePlay.onclick(); const advice = f.synthesis.spoken.at(-1);
  manuscript.onend(); manuscript.onerror({ error: 'interrupted' });
  assert.equal(f.timers.size, 0);
  assert.equal(f.synthesis.spoken.at(-1).text, 'Advice.');
  f.play.onclick();
  advice.onend(); advice.onerror({ error: 'network' });
  assert.equal(f.synthesis.spoken.at(-1).text, 'Manuscript.');
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.wakeLock.calls, [['acquire', 'speech'], ['release', 'speech'],
    ['acquire', 'speech'], ['release', 'speech'], ['acquire', 'speech']]);
  f.stop.onclick();
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
});
for (const error of ['network', 'canceled', 'interrupted']) {
  test(`advice ${error} error releases the lease and discards pending work`, () => {
    const f = setup();
    f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['First.', 'Second.'] });
    f.advicePlay.onclick(); const utterance = f.synthesis.spoken[0];
    utterance.onerror({ error }); utterance.onend();
    assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
    assert.equal(f.adviceStop.disabled, true);
    assert.equal(f.synthesis.spoken.length, 1);
    assert.equal(f.timers.size, 0);
  });
}
test('a duplicate error from a completed advice chunk cannot stop the following chunk', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['First.', 'Second.'] });
  f.advicePlay.onclick(); const first = f.synthesis.spoken[0];
  first.onend(); flushOne(f); first.onerror({ error: 'network' });
  assert.equal(f.adviceStop.disabled, false);
  assert.equal(f.wakeLock.calls.at(-1)[0], 'acquire');
});

test('repeat bind installs one handler; dispose removes every bound report and can rebind', () => {
  const f = setup();
  const options = { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Advice.'] };
  f.controller.bind(f.container, options); f.controller.bind(f.container, options);
  f.advicePlay.onclick();
  assert.equal(f.synthesis.spoken.length, 1);
  const stale = f.synthesis.spoken[0];
  f.controller.dispose(); f.controller.dispose(); stale.onend();
  assert.equal(f.advicePlay.onclick, null);
  assert.equal(f.adviceStop.onclick, null);
  assert.equal(f.play.onclick, null);
  assert.equal(f.rate.onchange, null);
  assert.equal(f.timers.size, 0);
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
  f.controller.bind(f.container, options); f.advicePlay.onclick();
  assert.equal(f.synthesis.spoken.length, 2);
  f.controller.dispose();
});
test('hiding the page or leaving its document releases speech and discards old results', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['First.', 'Second.'] });
  f.advicePlay.onclick(); const stale = f.synthesis.spoken[0];
  f.document.visibilityState = 'hidden'; f.document.dispatchEvent(new Event('visibilitychange'));
  stale.onend();
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
  assert.equal(f.timers.size, 0);
  f.document.visibilityState = 'visible'; f.advicePlay.onclick();
  f.document.defaultView.dispatchEvent(new Event('pagehide'));
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
  f.controller.dispose();
  const calls = f.synthesis.cancels;
  f.document.defaultView.dispatchEvent(new Event('pagehide'));
  assert.equal(f.synthesis.cancels, calls);
});
test('advice shares the selected rate and matching voice; a synchronous engine failure releases its lease', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Advice.'] });
  f.rate.value = '1.1'; f.voice.value = 'en';
  f.advicePlay.onclick();
  assert.equal(f.synthesis.spoken[0].voice.voiceURI, 'en');
  assert.equal(f.synthesis.spoken[0].rate, 1.1 * .95);
  f.adviceStop.onclick();
  f.synthesis.speak = () => { throw new Error('engine unavailable'); };
  f.advicePlay.onclick();
  assert.equal(f.adviceStop.disabled, true);
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
});
test('closing a bound history dialog stops only its active playback and removes the listener on dispose', () => {
  const f = setup(), dialog = new EventTarget();
  f.container.closest = () => dialog;
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Advice.'] });
  f.advicePlay.onclick(); dialog.dispatchEvent(new Event('close'));
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
  f.controller.dispose(); const cancels = f.synthesis.cancels;
  dialog.dispatchEvent(new Event('close'));
  assert.equal(f.synthesis.cancels, cancels);
});
test('repeated stop preserves the advice label after its session has ended', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Advice.'] });
  f.advicePlay.onclick(); f.adviceStop.onclick();
  const label = f.advicePlay.textContent;
  f.controller.stopAll();
  assert.equal(f.advicePlay.textContent, label);
});
test('dispose removes handlers from both main and history report bindings', () => {
  const f = setup(), history = setup();
  const options = { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Advice.'] };
  f.controller.bind(f.container, options); f.advicePlay.onclick();
  f.controller.bind(history.container, options);
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
  history.advicePlay.onclick();
  f.controller.dispose();
  for (const report of [f, history]) {
    assert.equal(report.play.onclick, null);
    assert.equal(report.advicePlay.onclick, null);
    assert.equal(report.voice.onchange, null);
  }
});
test('a previously queued advice timer cannot speak after stopping', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['First.', 'Second.'] });
  f.advicePlay.onclick(); f.synthesis.spoken[0].onend();
  const pending = [...f.timers.values()][0];
  f.adviceStop.onclick(); pending();
  assert.equal(f.timers.size, 0);
  assert.equal(f.synthesis.spoken.length, 1);
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
});
test('Arabic advice uses an Arabic voice before returning to the selected English voice', () => {
  const f = setup();
  f.synthesis.getVoices = () => [{ voiceURI: 'en', lang: 'en-US', name: 'English' },
    { voiceURI: 'ar', lang: 'ar-SA', name: 'Arabic' }];
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['مرحبا English'] });
  f.voice.value = 'en'; f.advicePlay.onclick();
  assert.equal(f.synthesis.spoken[0].lang, 'ar');
  assert.equal(f.synthesis.spoken[0].voice.voiceURI, 'ar');
  f.synthesis.spoken[0].onend(); flushOne(f);
  assert.equal(f.synthesis.spoken[1].lang, 'en-US');
  assert.equal(f.synthesis.spoken[1].voice.voiceURI, 'en');
  f.controller.dispose();
});
test('public text playback shares advice playback, preserves settings and reports completion after releasing the lease', () => {
  const f = setup(), ended = [];
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Advice.'] });
  f.advicePlay.onclick(); const stale = f.synthesis.spoken[0];
  assert.equal(f.controller.playTexts(['Card 1', 'Original', 'Old.'], { language: 'en-US',
    onEnd: () => ended.push(f.wakeLock.calls.at(-1)[0]) }), true);
  assert.equal(f.adviceStop.disabled, true);
  stale.onend();
  for (let index = 1; index <= 3; index++) { f.synthesis.spoken[index].onend(); flushOne(f); }
  assert.deepEqual(ended, ['release']);
  assert.equal(f.writes.length, 0);
});
test('public text playback is stopped by advice, and its end callback cannot change the next session', () => {
  const f = setup(), ended = [];
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Advice.'] });
  f.controller.playTexts(['Review.'], { language: 'en-US', onEnd: () => ended.push('done') });
  const review = f.synthesis.spoken[0];
  f.advicePlay.onclick(); review.onend(); review.onerror({ error: 'network' });
  assert.deepEqual(ended, ['done']);
  assert.equal(f.synthesis.spoken.at(-1).text, 'Advice.');
  assert.equal(f.adviceStop.disabled, false);
  assert.equal(f.timers.size, 0);
  f.controller.dispose(); assert.deepEqual(ended, ['done']);
});
test('public text playback resumes an engine left paused by a prior manuscript session', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US' });
  f.play.onclick(); f.play.onclick(); f.synthesis.paused = true;
  f.controller.playTexts(['Review.'], { language: 'en-US' });
  assert.equal(f.synthesis.resumes, 1);
  assert.equal(f.synthesis.spoken.at(-1).text, 'Review.');
  f.controller.dispose();
});

test('advice uses current selectors while public text playback reads saved settings without changing advice controls', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'Manuscript.', language: 'en-US', adviceTexts: ['Advice.'] });
  f.rate.value = '1.1'; f.voice.value = 'en';
  f.advicePlay.onclick();
  assert.equal(f.synthesis.spoken.at(-1).rate, 1.1 * .95);
  assert.equal(f.advicePlay.disabled, true);
  const ended = [];
  f.controller.playTexts(['Review.'], { language: 'en-US', onEnd: () => ended.push('ended') });
  assert.equal(f.synthesis.spoken.at(-1).rate, .9 * .95);
  assert.equal(f.advicePlay.disabled, false);
  assert.equal(f.adviceStop.disabled, true);
  f.synthesis.spoken.at(-1).onerror({ error: 'network' });
  f.controller.stopAll();
  assert.deepEqual(ended, ['ended']);
  assert.equal(f.wakeLock.calls.at(-1)[0], 'release');
  assert.equal(f.writes.length, 0);
  f.advicePlay.onclick();
  assert.equal(f.synthesis.spoken.at(-1).rate, 1.1 * .95);
  assert.equal(f.advicePlay.disabled, true);
  f.controller.dispose();
});
