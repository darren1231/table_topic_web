const assert = require('node:assert/strict');
const { test } = require('node:test');
const SpeechController = require('../public/speech-controller.js');
const SpeechUtils = require('../public/speech-utils.js');

function makeNode() {
  return { value: '', textContent: '', disabled: false, children: [], handlers: {},
    replaceChildren(...items) { this.children = items; }, append(item) { this.children.push(item); } };
}
function setup() {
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
  class Utterance { constructor(text) { this.text = text; } }
  const controller = SpeechController.createSpeechController({ speechSynthesis: synthesis,
    SpeechSynthesisUtterance: Utterance, SpeechUtils, document: { createElement: makeNode },
    readSettings: () => ({ ...settings }), writeSettings: next => { settings = next; writes.push(next); },
    getLocale: () => 'en-US', t: key => key, ui: (_zh, en) => en, toast() {},
    setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); } });
  return { controller, container, controls, play, stop, voice, rate, synthesis, timers,
    writes, settings: () => settings, voicesChanged: () => voicesChanged };
}

test('playback pauses, resumes and advances through queued speech chunks', () => {
  const f = setup();
  f.controller.bind(f.container, { text: f.container.querySelector('.rewritten-speech').textContent,
    language: 'en-US' });
  f.play.onclick();
  assert.equal(f.synthesis.spoken.length, 1);
  f.play.onclick();
  assert.equal(f.synthesis.pauses, 1);
  f.synthesis.paused = true;
  f.play.onclick();
  assert.equal(f.synthesis.resumes, 1);
  f.synthesis.spoken[0].onend();
  assert.equal(f.timers.size, 1);
});

test('stop and rebind invalidate old callbacks so they cannot restart speech', () => {
  const f = setup();
  f.controller.bind(f.container, { text: 'First. Second.', language: 'en-US' });
  f.play.onclick();
  const stale = f.synthesis.spoken[0];
  f.stop.onclick();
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
  assert.equal(f.synthesis.cancels, 2);
  assert.equal(f.voicesChanged(), null);
});
