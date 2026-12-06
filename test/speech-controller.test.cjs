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
  article.textContent = 'First sentence. Second sentence.';
  controls.querySelector = selector => selector === '[data-speech-play]' ? play : stop;
  const container = { querySelector: selector => ({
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
  const controller = SpeechController.createSpeechController({ speechSynthesis: synthesis,
    SpeechSynthesisUtterance: Utterance, SpeechUtils, document: { createElement: makeNode },
    readSettings: () => ({ ...settings }), writeSettings: next => { settings = next; writes.push(next); },
    getLocale: () => 'en-US', wakeLock, t: key => key, ui: (_zh, en) => en, toast() {},
    setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); } });
  return { controller, container, controls, play, stop, voice, rate, synthesis, timers,
    writes, wakeLock, settings: () => settings, voicesChanged: () => voicesChanged };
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
