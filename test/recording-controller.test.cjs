const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Recording = require('../public/recording-controller.js');
const RecordingSession = require('../public/recording-session.js');
const { browser } = require('./helpers/frontend.cjs');

function fixture({ mode = 'api', getUserMedia, transcribe, onTranscript } = {}) {
  const b = browser();
  const locales = Object.fromEntries(['zh-TW', 'en-US', 'ja-JP', 'ar'].map(locale => [locale,
    JSON.parse(fs.readFileSync(path.join(__dirname, `../public/locales/${locale}.json`), 'utf8')).messages]));
  let activeLocale = 'en-US';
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
    getLocale: () => 'en-US', t: (key, variables = {}) => Object.entries(variables).reduce(
      (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), locales[activeLocale][key] || key),
    ui: (_, english) => english, toast: message => output.toasts.push(message),
    setInterval: b.context.setInterval, clearInterval: b.context.clearInterval,
    setTimeout: b.context.setTimeout, clearTimeout: b.context.clearTimeout,
    requestAnimationFrame: callback => callback(), formatTimer: seconds => `00:${String(seconds).padStart(2, '0')}` });
  return { b, controller, devices, recorders, streams, recognitions, output, wake, createStream,
    setLocale(locale) { activeLocale = locale; controller.renderLanguage(); },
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

test('API transcription retains raw wording separately from the polished transcript', async () => {
  const f = fixture({ transcribe: async () => ({ text: 'Well, I agree.', rawText: 'Um, well, I agree.' }) });
  f.controller.initialize();
  await f.controller.start();
  f.controller.pause();
  await new Promise(done => setImmediate(done));
  assert.equal(f.output.transcript, 'Well, I agree.');
  assert.equal(f.controller.getStatus().rawTranscript, 'prior answer\nUm, well, I agree.');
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

test('status and record button are redrawn in every locale for all lifecycle states', async () => {
  const expected = {
    'zh-TW': [
      '開始錄音', '點一下開始錄音', '錄音中…', '正在錄音，暫停後會自動轉錄',
      '繼續錄音', '已暫停，可繼續錄音或重新開始',
      '內容已清除，按「開始錄音」重新開始', '無法啟動麥克風，請按「開始錄音」重試。'
    ],
    'en-US': [
      'Start recording', 'Tap to start recording', 'Recording…',
      'Recording audio. It will transcribe when paused.', 'Continue recording',
      'Paused. Continue recording or start over.', 'Cleared. Tap “Start recording” to begin again.',
      'Could not start the microphone. Tap “Start recording” to try again.'
    ],
    'ja-JP': [
      '録音を開始', 'タップして録音を開始', '録音中…',
      '録音中です。一時停止すると自動で文字起こしします', '録音を続ける',
      '一時停止中です。録音を続けるか、最初からやり直せます',
      '内容を消去しました。「録音を開始」を押してやり直してください。',
      'マイクを起動できませんでした。「録音を開始」を押して再試行してください。'
    ],
    ar: [
      'بدء التسجيل', 'اضغط لبدء التسجيل', 'جارٍ التسجيل…',
      'جارٍ تسجيل الصوت. سيُحوّل إلى نص عند الإيقاف المؤقت.', 'متابعة التسجيل',
      'متوقف مؤقتاً. اضغط «متابعة التسجيل» أو ابدأ من جديد.',
      'تم مسح المحتوى. اضغط «بدء التسجيل» للبدء من جديد.',
      'تعذر تشغيل الميكروفون. اضغط «بدء التسجيل» للمحاولة مجددًا.'
    ]
  };
  const locales = Object.keys(expected);
  const f = fixture();
  f.controller.initialize();
  for (const locale of locales) {
    f.setLocale(locale);
    assert.equal(f.b.get('#resumeRecordLabel').textContent, expected[locale][0]);
    assert.equal(f.b.get('#recordStatus').textContent, expected[locale][1]);
  }
  await f.controller.start();
  for (const locale of locales) {
    f.setLocale(locale);
    assert.equal(f.b.get('#resumeRecordLabel').textContent, expected[locale][2]);
    assert.equal(f.b.get('#recordStatus').textContent, expected[locale][3]);
  }
  f.controller.pause();
  for (const locale of locales) {
    f.setLocale(locale);
    assert.equal(f.b.get('#resumeRecordLabel').textContent, expected[locale][4]);
    assert.equal(f.b.get('#recordStatus').textContent, expected[locale][5]);
  }
  f.controller.reset();
  for (const locale of locales) {
    f.setLocale(locale);
    assert.equal(f.b.get('#recordStatus').textContent, expected[locale][6]);
  }
  f.controller.dispose();

  const failed = fixture({ getUserMedia: async () => { throw new Error('denied'); } });
  failed.controller.initialize();
  await failed.controller.start();
  for (const locale of locales) {
    failed.setLocale(locale);
    assert.equal(failed.b.get('#resumeRecordLabel').textContent, expected[locale][0]);
    assert.equal(failed.b.get('#recordStatus').textContent, expected[locale][7]);
  }
  failed.controller.dispose();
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
