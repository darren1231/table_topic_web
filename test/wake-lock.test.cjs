const assert = require('node:assert/strict');
const { test } = require('node:test');

function fixture(request, { unsupported = false, fallback = false, playFails = false } = {}) {
  const events = new Map(), locks = [], calls = [], videos = [], tracks = [];
  const document = { visibilityState: 'visible', body: { appendChild: node => videos.push(node) },
    addEventListener: (name, fn) => events.set(name, fn), createElement: tag => {
      if (tag === 'canvas') return { width: 1, height: 1, getContext: () => ({}),
        captureStream: () => { const track = { stopped: false, stop() { this.stopped = true; } };
          tracks.push(track); return { getTracks: () => [track] }; } };
      const video = { style: {}, setAttribute() {}, async play() {
        if (playFails) throw new Error('Autoplay denied'); this.playing = true;
      }, pause() { this.playing = false; }, remove() { this.removed = true; } };
      videos.push(video); return video;
    } };
  const navigator = unsupported ? {} : { wakeLock: { request: async type => {
    calls.push(type);
    if (request) return request();
    const lock = { released: false, addEventListener: (name, fn) => { lock.onrelease = fn; },
      async release() { lock.released = true; lock.onrelease?.(); } };
    locks.push(lock); return lock;
  } } };
  const status = [];
  const api = require('../public/wake-lock.js').createWakeLock({ navigator, document,
    onStatus: value => status.push(value), enableVideoFallback: fallback });
  const visible = async value => { document.visibilityState = value; events.get('visibilitychange')?.(); await Promise.resolve(); await Promise.resolve(); };
  return { api, calls, locks, visible, videos, tracks, status };
}

test('wake lock acquires screen once and reacquires on visibility restoration only while recording', async () => {
  const f = fixture();
  await Promise.all([f.api.acquire(), f.api.acquire()]);
  assert.deepEqual(f.calls, ['screen']);
  await f.visible('hidden'); await f.locks[0].release();
  await f.visible('visible');
  assert.deepEqual(f.calls, ['screen', 'screen']);
  await f.api.release();
  assert.equal(f.locks[1].released, true);
  await f.visible('hidden'); await f.visible('visible');
  assert.equal(f.calls.length, 2);
});

test('wake lock ignores unsupported browsers and request or release errors', async () => {
  const { createWakeLock } = require('../public/wake-lock.js');
  const unsupported = createWakeLock({ navigator: {}, document: {} });
  await unsupported.acquire(); await unsupported.release();
  const rejected = fixture(async () => { throw new Error('Denied'); });
  await rejected.api.acquire(); await rejected.api.release();
  const failingRelease = fixture(async () => ({ release: async () => { throw new Error('Gone'); } }));
  await failingRelease.api.acquire(); await failingRelease.api.release();
});

test('wake lock releases a late request after recording has stopped', async () => {
  let resolve, released = 0;
  const f = fixture(() => new Promise(done => { resolve = done; }));
  const acquiring = f.api.acquire();
  await f.api.release();
  resolve({ release: async () => { released++; } });
  await acquiring;
  assert.equal(released, 1);
  await f.visible('visible');
  assert.equal(f.calls.length, 1);
});

test('unsupported and rejected screen locks use a muted inline video and release it', async () => {
  for (const f of [fixture(undefined, { unsupported: true, fallback: true }),
    fixture(async () => { throw new Error('Denied'); }, { fallback: true })]) {
    await f.api.acquire('recording');
    const video = f.videos.find(item => item.tagName === 'VIDEO' || item.playing);
    assert.ok(video?.playing);
    assert.equal(video.muted, true);
    assert.equal(video.playsInline, true);
    assert.deepEqual(f.status.at(-1), 'active');
    await f.api.release('recording');
    assert.equal(video.playing, false);
    assert.equal(video.removed, true);
    assert.equal(f.tracks[0].stopped, true);
    assert.equal(f.status.at(-1), 'idle');
  }
});

test('starts video fallback in the same activation before a pending native request resolves', async () => {
  let resolveRequest;
  const f = fixture(() => new Promise(resolve => { resolveRequest = resolve; }), { fallback: true });
  const acquiring = f.api.acquire('recording');
  const video = f.videos.find(item => item.playing);
  assert.ok(video?.playing);
  resolveRequest({ released: false, addEventListener() {}, async release() { this.released = true; } });
  assert.equal(await acquiring, true);
  assert.equal(video.removed, true);
  assert.equal(f.tracks[0].stopped, true);
  await f.api.release('recording');
});

test('fallback failure reports unavailable instead of claiming the screen will stay on', async () => {
  const f = fixture(undefined, { unsupported: true, fallback: true, playFails: true });
  assert.equal(await f.api.acquire('recording'), false);
  assert.equal(f.status.at(-1), 'unavailable');
  await f.api.release('recording');
});

test('recording and speech hold independent wake-lock leases', async () => {
  const f = fixture();
  await f.api.acquire('recording');
  await f.api.acquire('speech');
  await f.api.release('recording');
  assert.equal(f.locks[0].released, false);
  await f.api.release('speech');
  assert.equal(f.locks[0].released, true);
});
