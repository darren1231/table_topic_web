(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WakeLock = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function createWakeLock({ navigator = {}, document = {}, onStatus = () => {},
    enableVideoFallback = true } = {}) {
    const owners = new Set();
    let sentinel = null, pending = null, generation = 0, status = 'idle';
    let fallbackVideo = null, fallbackStream = null;

    function report(next) {
      if (status === next) return;
      status = next;
      try { onStatus(next); } catch {}
    }
    async function releaseSentinel(lock) {
      try { await lock?.release(); } catch {}
    }
    function stopFallback() {
      const video = fallbackVideo;
      fallbackVideo = null;
      try { video?.pause(); } catch {}
      if (video) video.srcObject = null;
      fallbackStream?.getTracks().forEach(track => { try { track.stop(); } catch {} });
      fallbackStream = null;
      try { video?.remove(); } catch {}
    }
    function startFallback() {
      if (!enableVideoFallback || !document.createElement || !document.body?.appendChild) {
        return Promise.resolve(false);
      }
      if (!fallbackVideo) {
        try {
          const canvas = document.createElement('canvas');
          fallbackStream = canvas.captureStream?.(1);
          if (!fallbackStream) return Promise.resolve(false);
          fallbackVideo = document.createElement('video');
          fallbackVideo.muted = true;
          fallbackVideo.loop = true;
          fallbackVideo.autoplay = true;
          fallbackVideo.playsInline = true;
          fallbackVideo.setAttribute('aria-hidden', 'true');
          fallbackVideo.tabIndex = -1;
          fallbackVideo.style.cssText = 'position:fixed;width:1px;height:1px;left:-2px;opacity:0.01;pointer-events:none;';
          fallbackVideo.srcObject = fallbackStream;
          document.body.appendChild(fallbackVideo);
        } catch {
          stopFallback();
          return Promise.resolve(false);
        }
      }
      try {
        return Promise.resolve(fallbackVideo.play()).then(() => true, () => {
          stopFallback(); return false;
        });
      } catch {
        stopFallback();
        return Promise.resolve(false);
      }
    }
    function active(ticket) {
      return owners.size > 0 && ticket === generation && document.visibilityState !== 'hidden';
    }
    function acquire(owner = 'default') {
      owners.add(owner);
      if (document.visibilityState === 'hidden') {
        report('unavailable');
        return Promise.resolve(false);
      }
      if (sentinel && !sentinel.released) {
        report('active');
        return Promise.resolve(true);
      }
      if (pending) return pending;
      const ticket = generation;
      const fallbackTask = startFallback();
      let request;
      try { request = navigator.wakeLock?.request?.('screen'); } catch (error) {
        request = Promise.reject(error);
      }
      const task = (async () => {
        if (request) {
          try {
            const lock = await request;
            if (!active(ticket)) { await releaseSentinel(lock); return false; }
            sentinel = lock;
            lock.addEventListener?.('release', () => {
              if (sentinel !== lock) return;
              sentinel = null;
              if (owners.size && document.visibilityState !== 'hidden') {
                const fallbackTicket = generation;
                void startFallback().then(ok => {
                  if (!active(fallbackTicket)) return;
                  report(ok ? 'active' : 'unavailable');
                });
              }
            });
            stopFallback();
            report('active');
            return true;
          } catch {}
        }
        const fallbackStarted = await fallbackTask;
        if (!active(ticket)) {
          if (ticket === generation) stopFallback();
          return false;
        }
        report(fallbackStarted ? 'active' : 'unavailable');
        return fallbackStarted;
      })();
      pending = task;
      task.finally(() => { if (pending === task) pending = null; });
      return task;
    }
    async function release(owner = 'default') {
      owners.delete(owner);
      if (owners.size) return;
      generation++;
      pending = null;
      const lock = sentinel;
      sentinel = null;
      report('idle');
      await Promise.all([releaseSentinel(lock), Promise.resolve(stopFallback())]);
    }
    document.addEventListener?.('visibilitychange', () => {
      if (!owners.size) return;
      if (document.visibilityState === 'hidden') {
        generation++;
        pending = null;
        const lock = sentinel;
        sentinel = null;
        void releaseSentinel(lock);
        stopFallback();
        report('unavailable');
      } else {
        void acquire(owners.values().next().value);
      }
    });
    return { acquire, release, getStatus: () => status };
  }
  return { createWakeLock };
});
