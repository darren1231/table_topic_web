const assert = require('node:assert/strict');
const { test } = require('node:test');
const Recording = require('../public/recording-controller.js');
const RecordingSession = require('../public/recording-session.js');
const { browser } = require('./helpers/frontend.cjs');

function fixture({ mode = 'api', getUserMedia, transcribe, onTranscript } = {}) {
  const b = browser();
  const streams = [], recorders = [], recognitions = [];
  const createStream = () => {
    const stream = { stopped: false, getTracks() { return [this]; }, getAudioTracks() { return [this]; },
      stop() { this.stopped = true; }, addEventListener() {} };
    streams.push(stream); return stream;
  };
  const devices = { getUserMedia: getUserMedia || (async () => createStream()) };
  class MediaRecorder {
    static isTypeSupported() { return true; }
    constructor(mediaStream, options) {
      this.stream = mediaStream; this.mimeType = options.mimeType; this.state = 'inactive';
      this.stops = 0; recorders.push(this);
    }
    start() { this.state = 'recording'; }
    stop() { this.stops++; this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['audio']) }); this.onstop?.(); }
  }
  class Recognition { constructor() { recognitions.push(this); } start() {} stop() {} abort() {} }
  b.context.navigator = { mediaDevices: devices };
  b.context.window.MediaRecorder = MediaRecorder;
  b.context.window.SpeechRecognition = Recognition;
  const wake = { acquires: 0, releases: 0,
    acquire() { this.acquires++; }, release() { this.releases++; } };
  const output = { transcript: 'unchanged', toasts: [] };
  let signedIn = false;
  const controller = Recording.createRecordingController({ document: b.context.document,
    window: b.context.window, getMediaDevices: () => devices, getMediaRecorder: () => MediaRecorder,
    getSpeechRecognition: () => Recognition, recorderOptions: type => ({ mimeType: type }),
    wakeLock: wake, RecordingSession,
    getMode: () => mode, getProject: () => ({ provider: 'system' }),
    transcribe: transcribe || (async () => 'recognized words'),
    onTranscript: onTranscript || (text => { output.transcript = text; }),
    getTranscript: () => 'prior answer', getOwner: () => signedIn ? 'member-one' : null,
    getLocale: () => 'en-US', t: b.context.I18n.translate, ui: (_, english) => english, toast: message => output.toasts.push(message),
    setInterval: b.context.setInterval, clearInterval: b.context.clearInterval,
    setTimeout: b.context.setTimeout, clearTimeout: b.context.clearTimeout,
    requestAnimationFrame: callback => callback(), formatTimer: seconds => `00:${String(seconds).padStart(2, '0')}` });
  return { b, controller, devices, recorders, streams, recognitions, output, wake, createStream,
    setSignedIn: value => { signedIn = value; } };
}

test('initialize is idempotent and dispose removes recording controls', async () => {
  const f = fixture();
  f.controller.initialize(); f.controller.initialize();
  f.b.get('#resumeRecordButton').click();
  await new Promise(done => setImmediate(done));
  assert.equal(f.recorders.length, 1);
  f.controller.dispose(); f.controller.dispose();
  f.b.get('#resumeRecordButton').click();
  assert.equal(f.recorders.length, 1);
  assert.equal(f.controller.getStatus().capture, 'idle');
  f.controller.reset(); f.controller.dispose();
});


test('hidden capture enters interrupted state and waits for explicit resume', async () => {
  let uploads = 0;
  const f = fixture({ transcribe: async () => { uploads++; return 'segment'; } });
  f.controller.initialize(); await f.controller.start();
  f.b.context.document.visibilityState = 'hidden';
  f.b.context.document.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(f.controller.getStatus().capture, 'interrupted');
  assert.equal(f.controller.getStatus().isRecording, false);
  assert.equal(f.recorders[0].stops, 1);
  assert.equal(f.streams[0].stopped, true);
  assert.equal(uploads, 0);
  f.b.context.document.visibilityState = 'visible';
  f.b.context.document.dispatchEvent({ type: 'visibilitychange' });
  await f.controller.resume();
  assert.equal(f.controller.getStatus().capture, 'recording');
  assert.equal(f.streams.length, 2);
  f.controller.reset(); f.controller.dispose();
});

test('reset while microphone permission is pending rejects the late stream', async () => {
  let resolveStream;
  const f = fixture({ getUserMedia: () => new Promise(done => { resolveStream = done; }) });
  f.controller.initialize(); const starting = f.controller.start();
  await new Promise(done => setImmediate(done));
  f.controller.reset();
  const lateStream = f.createStream(); resolveStream(lateStream);
  await starting;
  assert.equal(f.controller.getStatus().capture, 'idle');
  assert.equal(f.controller.getStatus().isRecording, false);
  assert.equal(lateStream.stopped, true);
  assert.equal(f.recorders.length, 0);
  f.controller.dispose();
});

test('API recording acquires the screen lock before awaiting microphone permission', async () => {
  let resolveStream;
  const f = fixture({ getUserMedia: () => new Promise(done => { resolveStream = done; }) });
  const starting = f.controller.start();
  assert.equal(f.wake.acquires, 1);
  f.controller.reset();
  resolveStream(f.createStream());
  await starting;
  assert.ok(f.wake.releases > 0);
  f.controller.dispose();
});

test('record button label follows idle, recording, paused and stopped states', async () => {
  const f = fixture();
  const label = f.b.get('#resumeRecordLabel');
  f.controller.initialize();
  assert.equal(label.textContent, 'Start recording');
  await f.controller.start();
  assert.equal(label.textContent, 'Recording…');
  f.controller.pause();
  assert.equal(label.textContent, 'Continue recording');
  f.controller.stop();
  assert.equal(label.textContent, 'Start recording');
  f.controller.dispose();
});

test('duplicate MediaRecorder onstop only uploads one segment and reports done', async () => {
  let uploads = 0;
  const f = fixture({ transcribe: async () => { uploads++; return 'recognized words'; } });
  f.controller.initialize(); await f.controller.start();
  const recorder = f.recorders[0]; f.controller.pause(); recorder.onstop();
  await new Promise(done => setImmediate(done));
  assert.equal(uploads, 1);
  assert.equal(f.output.transcript, 'recognized words');
  assert.deepEqual(f.controller.getStatus().uploads, [{ sequence: 1, status: 'done' }]);
  f.controller.dispose();
});

test('reset rejects an already running transcription result from the old generation', async () => {
  let resolveTranscript;
  const f = fixture({ transcribe: () => new Promise(done => { resolveTranscript = done; }) });
  f.controller.initialize(); await f.controller.start(); f.controller.pause();
  await new Promise(done => setImmediate(done));
  assert.equal(f.controller.getStatus().uploads[0].status, 'running');
  f.controller.reset(); resolveTranscript('stale result');
  await new Promise(done => setImmediate(done));
  assert.equal(f.output.transcript, 'unchanged');
  assert.deepEqual(f.controller.getStatus().uploads, []);
  f.controller.dispose();
});

test('browser recognition returns text through callback and never writes the answer field', async () => {
  const f = fixture({ mode: 'browser' });
  f.b.get('#transcript').value = 'prior answer';
  f.controller.initialize(); await f.controller.start();
  f.recognitions[0].onresult({ resultIndex: 0, results: [
    Object.assign([{ transcript: 'new words' }], { isFinal: true })
  ] });
  assert.equal(f.output.transcript, 'prior answernew words');
  assert.equal(f.b.get('#transcript').value, 'prior answer');
  f.controller.reset(); f.controller.dispose();
});
