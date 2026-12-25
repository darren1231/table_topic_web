(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SpeechController = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function createSpeechController({ speechSynthesis, SpeechSynthesisUtterance, SpeechUtils,
    document, readSettings, writeSettings, wakeLock = { acquire() {}, release() {} },
    t, ui, toast, setTimeout = globalThis.setTimeout,
    clearTimeout = globalThis.clearTimeout }) {
    let settings = readSettings(), utterance = null, controls = null, chunks = [];
    let holdsWakeLock = false, playingTextList = false, playIsAdvice = false, listening = false;
    const bindings = new Map();
    let textEnd = null;
    const onVisibility = () => { if (document.visibilityState === 'hidden') stopAll(); };
    function listenForExit() {
      if (listening) return;
      listening = true;
      document.addEventListener?.('visibilitychange', onVisibility);
      document.defaultView?.addEventListener('pagehide', stopAll);
    }
    let queue = SpeechUtils.createQueueState(), voicesChanged = null;
    let playButton = null, stopButton = null, voiceSelect = null, rateSelect = null;
    function acquireSpeechLock() {
      if (holdsWakeLock) return;
      holdsWakeLock = true;
      wakeLock.acquire('speech');
    }
    function releaseSpeechLock() {
      if (!holdsWakeLock) return;
      holdsWakeLock = false;
      wakeLock.release('speech');
    }
    function resetControls() {
      if (playButton) {
        playButton.textContent = playIsAdvice ? `▶ ${t('speech.advicePlay')}` : `▶ ${ui('朗讀', 'Listen')}`;
        if (playIsAdvice) playButton.disabled = false;
      }
      playingTextList = false;
      if (stopButton) stopButton.disabled = true;
      controls = null;
      utterance = null;
      const onEnd = textEnd; textEnd = null;
      try { onEnd?.(); } catch {}
    }
    function stopAll() {
      if (queue.timeoutId) clearTimeout(queue.timeoutId);
      queue = SpeechUtils.resetQueueState(queue);
      chunks = [];
      speechSynthesis?.cancel();
      releaseSpeechLock();
      resetControls();
    }
    function populateVoices(container, language) {
      const select = container.querySelector('[data-speech-voice]');
      if (!select || !speechSynthesis) return;
      const voices = speechSynthesis.getVoices()
        .filter(voice => SpeechUtils.voiceSupportsLanguage(voice, language))
        .sort((a, b) => Number(b.lang.toLowerCase() === language.toLowerCase())
          - Number(a.lang.toLowerCase() === language.toLowerCase()));
      select.replaceChildren();
      const defaultOption = document.createElement('option');
      defaultOption.textContent = ui('裝置預設語音', 'Device default');
      select.append(defaultOption);
      voices.forEach(voice => {
        const option = document.createElement('option');
        option.value = voice.voiceURI;
        option.textContent = `${voice.name} · ${voice.lang}${voice.localService ? '' : ' · online'}`;
        select.append(option);
      });
      if (voices.some(voice => voice.voiceURI === settings.voiceURI)) {
        select.value = settings.voiceURI;
      }
    }
    function playNextChunk() {
      if (queue.stopped || queue.paused) return;
      const chunk = chunks[queue.index];
      if (!chunk) {
        chunks = [];
        queue = SpeechUtils.resetQueueState(queue);
        releaseSpeechLock();
        resetControls();
        return;
      }
      const next = new SpeechSynthesisUtterance(chunk.text);
      const available = speechSynthesis.getVoices();
      const voice = playingTextList && chunk.language === 'ar'
        ? available.find(voice => voice.lang.split('-')[0] === 'ar' && voice.voiceURI === settings.voiceURI)
          || available.find(voice => voice.lang.split('-')[0] === 'ar')
        : SpeechUtils.selectVoice(available, chunk.language, settings.voiceURI);
      next.lang = chunk.language;
      next.rate = chunk.rate;
      if (voice) next.voice = voice;
      const queueId = queue.id;
      let finished = false;
      utterance = next;
      const advance = () => {
        if (finished || queue.id !== queueId || queue.stopped) return;
        finished = true;
        queue.index++;
        utterance = null;
        if (queue.paused) return;
        queue.timeoutId = setTimeout(() => {
          if (queue.id !== queueId) return;
          queue.timeoutId = null;
          playNextChunk();
        }, chunk.pauseMs);
      };
      next.onend = advance;
      next.onerror = event => {
        if (finished || queue.id !== queueId || queue.stopped) return;
        if (playingTextList) { if (queue.id === queueId) stopAll(); return; }
        if (event.error !== 'canceled' && event.error !== 'interrupted') advance();
      };
      try { speechSynthesis.speak(next); }
      catch (error) { if (playingTextList) stopAll(); else throw error; }
    }
    function startTextList(texts, { language, onEnd, selection, buttons, resume = false }) {
      stopAll();
      if (!speechSynthesis || !SpeechSynthesisUtterance) return false;
      listenForExit();
      settings = selection ? { ...settings, voiceURI: selection.voiceURI } : readSettings();
      chunks = SpeechUtils.buildAdviceChunks(texts, { language, rate: selection?.rate ?? settings.rate });
      if (!chunks.length) return false;
      queue = SpeechUtils.createQueueState(queue.id + 1);
      controls = buttons?.play || {}; playingTextList = true; playIsAdvice = Boolean(buttons);
      playButton = buttons?.play || null; stopButton = buttons?.stop || null;
      voiceSelect = rateSelect = null;
      textEnd = onEnd;
      if (buttons) { buttons.play.disabled = true; buttons.stop.disabled = false; }
      if (resume && speechSynthesis.paused) speechSynthesis.resume();
      acquireSpeechLock(); playNextChunk();
      return !queue.stopped;
    }
    function playTexts(texts, { language, onEnd } = {}) {
      try { return startTextList(texts, { language, onEnd, resume: true }); }
      catch { stopAll(); return false; }
    }
    function persistSettings(next) {
      settings = next;
      writeSettings({ ...next });
    }
    function bind(container, { text, language, adviceTexts = [] }) {
      bindings.get(container)?.();
      if (controls) stopAll();
      listenForExit();
      if (voicesChanged) speechSynthesis?.removeEventListener('voiceschanged', voicesChanged);
      voicesChanged = null;
      const actionBar = container.querySelector('.speech-actions');
      const play = actionBar?.querySelector('[data-speech-play]');
      const stop = actionBar?.querySelector('[data-speech-stop]');
      const voice = container.querySelector('[data-speech-voice]');
      const rate = container.querySelector('[data-speech-rate]');
      const advicePlay = container.querySelector('[data-advice-play]');
      const adviceStop = container.querySelector('[data-advice-stop]');
      if (!actionBar || !play || !stop) return;
      if (!speechSynthesis || !SpeechSynthesisUtterance) {
        play.disabled = true;
        if (advicePlay) advicePlay.disabled = true;
        play.textContent = ui('無法播放朗讀', 'Playback unavailable');
        return;
      }
      settings = readSettings();
      playButton = play; playIsAdvice = false;
      stopButton = stop;
      voiceSelect = voice;
      rateSelect = rate;
      const articleLanguage = language;
      const articleText = text?.trim() || container.querySelector('.rewritten-speech')?.textContent.trim() || '';
      populateVoices(container, articleLanguage);
      voicesChanged = () => populateVoices(container, articleLanguage);
      speechSynthesis.addEventListener('voiceschanged', voicesChanged, { once: true });
      rate.value = String(settings.rate);
      voice.onchange = () => {
        persistSettings({ ...settings, voiceURI: voice.value });
        stopAll();
      };
      rate.onchange = () => {
        persistSettings({ ...settings, rate: Number(rate.value) });
        stopAll();
      };
      play.onclick = () => {
        if (controls === actionBar && !queue.stopped) {
          if (queue.paused) {
            queue.paused = false;
            acquireSpeechLock();
            if (speechSynthesis.paused) speechSynthesis.resume();
            else playNextChunk();
            play.textContent = `Ⅱ ${ui('暫停', 'Pause')}`;
          } else {
            queue.paused = true;
            if (queue.timeoutId) {
              clearTimeout(queue.timeoutId);
              queue.timeoutId = null;
            }
            speechSynthesis.pause();
            releaseSpeechLock();
            play.textContent = `▶ ${ui('繼續', 'Resume')}`;
          }
          return;
        }
        if (!articleText) return toast(ui('沒有可朗讀的文章', 'There is no article to play'));
        stopAll();
        settings = { ...settings, voiceURI: voice.value };
        chunks = SpeechUtils.buildSpeechChunks(articleText, { language: articleLanguage,
          rate: Number(rate.value) || 0.9 });
        queue = SpeechUtils.createQueueState(queue.id + 1);
        controls = actionBar;
        playButton = play; playIsAdvice = false;
        stopButton = stop;
        voiceSelect = voice;
        rateSelect = rate;
        play.textContent = `Ⅱ ${ui('暫停', 'Pause')}`;
        stop.disabled = false;
        acquireSpeechLock();
        playNextChunk();
      };
      stop.onclick = stopAll;
      if (advicePlay && adviceStop) {
        advicePlay.disabled = !adviceTexts.length;
        advicePlay.onclick = () => startTextList(adviceTexts, { language,
          selection: { voiceURI: voice.value, rate: Number(rate.value) || .9 },
          buttons: { play: advicePlay, stop: adviceStop } });
        adviceStop.onclick = stopAll;
      }
      const handlers = [[play, 'onclick'], [stop, 'onclick'], [voice, 'onchange'], [rate, 'onchange'],
        [advicePlay, 'onclick'], [adviceStop, 'onclick']].filter(([node]) => node)
        .map(([node, key]) => [node, key, node[key]]);
      const stopBound = () => { if (controls === actionBar || controls === advicePlay) stopAll(); };
      const dialog = container.closest?.('dialog');
      dialog?.addEventListener('close', stopBound);
      bindings.set(container, () => {
        stopBound();
        dialog?.removeEventListener('close', stopBound);
        handlers.forEach(([node, key, handler]) => { if (node[key] === handler) node[key] = null; });
      });
    }
    function dispose() {
      if (voicesChanged) speechSynthesis?.removeEventListener('voiceschanged', voicesChanged);
      voicesChanged = null;
      stopAll();
      bindings.forEach(cleanup => cleanup()); bindings.clear();
      document.removeEventListener?.('visibilitychange', onVisibility);
      document.defaultView?.removeEventListener('pagehide', stopAll);
      listening = false;
      playButton = stopButton = voiceSelect = rateSelect = null;
    }
    return { bind, playTexts, stopAll, dispose };
  }
  return { createSpeechController };
});
