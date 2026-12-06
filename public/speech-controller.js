(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SpeechController = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function createSpeechController({ speechSynthesis, SpeechSynthesisUtterance, SpeechUtils,
    document, readSettings, writeSettings, wakeLock = { acquire() {}, release() {} },
    t, ui, toast, setTimeout = globalThis.setTimeout,
    clearTimeout = globalThis.clearTimeout }) {
    let settings = readSettings(), utterance = null, controls = null, chunks = [];
    let holdsWakeLock = false;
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
      if (playButton) playButton.textContent = `▶ ${ui('朗讀', 'Listen')}`;
      if (stopButton) stopButton.disabled = true;
      controls = null;
      utterance = null;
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
        resetControls();
        chunks = [];
        queue = SpeechUtils.resetQueueState(queue);
        releaseSpeechLock();
        return;
      }
      const next = new SpeechSynthesisUtterance(chunk.text);
      const voice = SpeechUtils.selectVoice(speechSynthesis.getVoices(), chunk.language,
        settings.voiceURI);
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
        if (event.error !== 'canceled' && event.error !== 'interrupted') advance();
      };
      speechSynthesis.speak(next);
    }
    function persistSettings(next) {
      settings = next;
      writeSettings({ ...next });
    }
    function bind(container, { text, language }) {
      if (voicesChanged) speechSynthesis?.removeEventListener('voiceschanged', voicesChanged);
      voicesChanged = null;
      const actionBar = container.querySelector('.speech-actions');
      const play = actionBar?.querySelector('[data-speech-play]');
      const stop = actionBar?.querySelector('[data-speech-stop]');
      const voice = container.querySelector('[data-speech-voice]');
      const rate = container.querySelector('[data-speech-rate]');
      if (!actionBar || !play || !stop) return;
      if (!speechSynthesis || !SpeechSynthesisUtterance) {
        play.disabled = true;
        play.textContent = ui('無法播放朗讀', 'Playback unavailable');
        return;
      }
      settings = readSettings();
      playButton = play;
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
        playButton = play;
        stopButton = stop;
        voiceSelect = voice;
        rateSelect = rate;
        play.textContent = `Ⅱ ${ui('暫停', 'Pause')}`;
        stop.disabled = false;
        acquireSpeechLock();
        playNextChunk();
      };
      stop.onclick = stopAll;
    }
    function dispose() {
      if (voicesChanged) speechSynthesis?.removeEventListener('voiceschanged', voicesChanged);
      if (playButton) playButton.onclick = null;
      if (stopButton) stopButton.onclick = null;
      if (voiceSelect) voiceSelect.onchange = null;
      if (rateSelect) rateSelect.onchange = null;
      voicesChanged = null;
      stopAll();
      playButton = stopButton = voiceSelect = rateSelect = null;
    }
    return { bind, stopAll, dispose };
  }
  return { createSpeechController };
});
