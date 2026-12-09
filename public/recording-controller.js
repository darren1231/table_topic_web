/*
 * Capture transitions: idle -> starting -> recording; starting may return to
 * idle or become interrupted; recording -> paused, interrupted, or stopped;
 * paused/interrupted -> starting, stopped, or idle; stopped -> starting/idle.
 * Reset forces idle. Upload transitions: queued -> running -> done/failed.
 * A failed upload stays failed until reset; reset discards pending generations.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RecordingController = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function createRecordingController({ document, window, getMediaDevices, getMediaRecorder, recorderOptions,
    getSpeechRecognition, wakeLock, RecordingSession, getMode, getProject, transcribe,
    onTranscript, getTranscript, getLocale, t, ui, toast, setInterval, clearInterval,
    setTimeout, clearTimeout, requestAnimationFrame, formatTimer }) {
    let isRecording = false, isPaused = false, isTranscribing = false, discardAudio = false;
    let seconds = 0, timerId = null, recognition = null, recognitionRestartTimer = null;
    let browserFinalText = '', rawTranscript = '', transcriptSource = '';
    let mediaRecorder = null, mediaStream = null, audioChunks = [];
    let apiRecordingSession = RecordingSession.create();
    let apiCapture = null, apiStarting = null, apiGeneration = 0;
    const apiSegments = new Map(), apiUploadWaiters = new Set(), uploadStates = new Map();
    let transcriptionQueue = Promise.resolve(), captureState = 'idle';
    let statusKey = 'recording.initialStatus', statusVariables = {};
    let initialized = false, removers = [];

    function mode() { return getMode() || 'browser'; }
    function setStatus(key, variables = {}) {
      statusKey = key; statusVariables = variables;
      $('#recordStatus').textContent = t(key, variables);
    }
    function renderButtonLabel() {
      const labelKey = captureState === 'recording' || captureState === 'starting'
        ? 'recording.inProgressButton'
        : ['paused', 'interrupted'].includes(captureState)
          ? 'recording.resumeButton' : 'recording.startButton';
      $('#resumeRecordLabel').textContent = t(labelKey);
    }
    function stopStream(stream = mediaStream) {
      stream?.getTracks().forEach(track => track.stop());
      if (stream === mediaStream) mediaStream = null;
    }
    function renderInterrupted() {
      if (mode() !== 'api' || captureState !== 'interrupted'
        || apiRecordingSession.status !== 'interrupted'
        || isRecording || document.visibilityState === 'hidden') return;
      setStatus('recording.interrupted', {
        time: formatTimer(apiRecordingSession.totalSeconds)
      });
    }
    function $(selector) { return document.querySelector(selector); }
    function render() {
      $('#recordVisual').classList.toggle('recording', isRecording);
      $('#recordVisual').classList.toggle('paused', isPaused && !isRecording);
      $('#recordVisual').classList.toggle('transcribing', isTranscribing);
      $('#resumeRecordButton').disabled = isRecording || Boolean(apiStarting)
        || (isTranscribing && mode() !== 'api');
      renderButtonLabel();
      $('#pauseRecordButton').disabled = !isRecording;
      $('#restartRecordButton').disabled = isTranscribing && mode() !== 'api';
      $('#stopRecordButton').classList.toggle('hidden', mode() !== 'api'
        || apiRecordingSession.status !== 'interrupted');
      $('#stopRecordButton').textContent = t('recording.finish');
      renderInterrupted();
    }
    function renderLanguage() {
      renderButtonLabel();
      if (statusKey) $('#recordStatus').textContent = t(statusKey, statusVariables);
    }
    function getStatus() {
      return { isRecording, isPaused, isTranscribing, seconds, rawTranscript,
        source: transcriptSource, capture: captureState,
        isStarting: Boolean(apiStarting), uploads: [...uploadStates].map(([sequence, status]) => ({ sequence, status })) };
    }
    function isBusy() { return isTranscribing || Boolean(apiStarting); }
    function currentGeneration(generation) { return generation === apiGeneration; }
    function startTimer() {
      if (timerId !== null) clearInterval(timerId);
      timerId = setInterval(() => {
        seconds++;
        $('#timer').textContent = formatTimer(seconds);
      }, 1000);
    }
    function stopTimer() {
      if (timerId !== null) clearInterval(timerId);
      timerId = null;
    }
    async function transcribeBlobResult(blob, project) {
      isTranscribing = true; render();
      try {
        const result = await transcribe(blob, project);
        return typeof result === 'string' ? { text: result, rawText: result } : result;
      }
      finally { isTranscribing = false; render(); }
    }
    async function transcribeBlob(blob, project) {
      return (await transcribeBlobResult(blob, project))?.text;
    }
    function queueAudioTranscription(blob, project, generation, sequence, shouldUpload) {
      uploadStates.set(sequence, 'queued');
      const run = async () => {
        if (!await shouldUpload() || !currentGeneration(generation)) return;
        uploadStates.set(sequence, 'running');
        try {
          const result = await transcribeBlobResult(blob, project);
          if (!currentGeneration(generation)) return;
          if (typeof result?.text !== 'string' || !result.text.trim()) throw new Error('Transcription returned no text');
          rawTranscript = [rawTranscript, result.rawText || result.text].filter(Boolean).join('\n');
          onTranscript(result.text, { append: true, rawText: result.rawText || result.text });
          uploadStates.set(sequence, 'done');
        } catch (error) {
          if (currentGeneration(generation)) uploadStates.set(sequence, 'failed');
          throw error;
        }
      };
      transcriptionQueue = transcriptionQueue.then(run, run);
      return transcriptionQueue;
    }
    function flushApiSegments() {
      if (document.visibilityState === 'hidden' || apiCapture) return;
      for (const wake of apiUploadWaiters) wake();
      apiUploadWaiters.clear();
      const pending = RecordingSession.takePending(apiRecordingSession);
      apiRecordingSession = pending.session;
      const generation = apiGeneration;
      for (const segment of pending.segments) {
        const audio = apiSegments.get(segment.sequence);
        apiSegments.delete(segment.sequence);
        if (!audio) continue;
        queueAudioTranscription(audio.blob, audio.project, generation, segment.sequence, () => {
          if (!currentGeneration(generation)) return false;
          if (document.visibilityState !== 'hidden') return true;
          return new Promise(resolve => apiUploadWaiters.add(() => {
            resolve(currentGeneration(generation) && document.visibilityState !== 'hidden');
          }));
        }).finally(renderInterrupted).catch(() => {});
      }
    }
    function finishApiSegment(capture) {
      if (capture.finalized) return;
      if (!capture.closed && !capture.discarded) closeApiSegment(capture, 'interrupted', false);
      capture.finalized = true;
      stopStream(capture.stream);
      if (!capture.discarded && currentGeneration(capture.generation) && capture.chunks.length) {
        const type = capture.recorder.mimeType || capture.chunks[0]?.type || 'audio/webm';
        apiSegments.set(capture.sequence, { blob: new Blob(capture.chunks, { type }), project: capture.project });
        capture.chunks.length = 0;
      }
      if (mediaRecorder === capture.recorder) mediaRecorder = null;
      if (apiCapture === capture) apiCapture = null;
      capture.resolve();
      if (!capture.discarded && currentGeneration(capture.generation)) {
        if (capture.action === 'pause' || capture.action === 'stop') flushApiSegments();
        render();
      }
    }
    function closeApiSegment(capture, action, stopRecorder = true) {
      if (!capture || capture.discarded || capture !== apiCapture) return;
      if (!capture.closed) {
        capture.closed = true; capture.action = action;
        const elapsed = Math.max(0, seconds - capture.startSeconds);
        apiRecordingSession = action === 'stop'
          ? RecordingSession.stop(apiRecordingSession, elapsed)
          : RecordingSession.interrupt(apiRecordingSession, elapsed);
        isRecording = false; isPaused = true;
        captureState = action === 'stop' ? 'stopped'
          : action === 'interrupted' ? 'interrupted' : 'paused';
        setStatus(action === 'interrupted' ? 'recording.interrupted'
          : 'recording.pausedStatus', { time: formatTimer(apiRecordingSession.totalSeconds) });
        stopTimer(); wakeLock.release();
        if (stopRecorder && capture.recorder.state !== 'inactive') {
          try { capture.recorder.stop(); } catch { finishApiSegment(capture); }
        }
        stopStream(capture.stream); render();
      } else if (action === 'stop') {
        capture.action = action;
        apiRecordingSession = RecordingSession.stop(apiRecordingSession);
        captureState = 'stopped';
      }
      return capture.finished;
    }
    function interruptApiRecording() {
      if (apiStarting) {
        apiStarting.cancelled = true; captureState = 'interrupted'; wakeLock.release();
      }
      if (apiCapture) closeApiSegment(apiCapture, 'interrupted');
      render();
    }
    function discardApiRecording() {
      apiGeneration++;
      if (apiStarting) apiStarting.cancelled = true;
      apiStarting = null;
      const capture = apiCapture;
      if (capture) {
        capture.discarded = true;
        if (capture.recorder.state !== 'inactive') {
          try { capture.recorder.stop(); } catch { finishApiSegment(capture); }
        }
        stopStream(capture.stream);
        if (mediaRecorder === capture.recorder) mediaRecorder = null;
        apiCapture = null;
      }
      apiSegments.clear(); uploadStates.clear(); apiRecordingSession = RecordingSession.create();
      for (const wake of apiUploadWaiters) wake();
      apiUploadWaiters.clear();
    }
    async function beginApiSegment(project) {
      if (apiStarting || document.visibilityState === 'hidden') return false;
      const ticket = { generation: apiGeneration, cancelled: false };
      apiStarting = ticket; captureState = 'starting'; render();
      let stream;
      try {
        if (apiCapture) await apiCapture.finished;
        if (ticket.cancelled || !currentGeneration(ticket.generation)
          || document.visibilityState === 'hidden') return false;
        flushApiSegments();
        stream = await getMediaDevices().getUserMedia({ audio: {
          echoCancellation: true, noiseSuppression: true, autoGainControl: true
        } });
        if (ticket.cancelled || !currentGeneration(ticket.generation)
          || document.visibilityState === 'hidden') {
          stopStream(stream); return false;
        }
        const Recorder = getMediaRecorder();
        if (!Recorder) throw new Error('MediaRecorder unavailable');
        const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm']
          .find(item => Recorder.isTypeSupported?.(item)) || '';
        const recorder = new Recorder(stream, recorderOptions(type));
        const capture = { recorder, stream, project, chunks: [], startSeconds: seconds,
          sequence: apiRecordingSession.segments.length + 1, generation: apiGeneration };
        capture.finished = new Promise(resolve => { capture.resolve = resolve; });
        apiCapture = capture; mediaStream = stream; mediaRecorder = recorder; audioChunks = capture.chunks;
        recorder.ondataavailable = event => {
          if (!capture.discarded && event.data?.size) capture.chunks.push(event.data);
        };
        recorder.onstop = () => finishApiSegment(capture);
        recorder.onerror = () => {
          if (apiCapture === capture && !capture.closed) interruptApiRecording();
        };
        for (const track of stream.getAudioTracks()) {
          for (const event of ['ended', 'mute']) track.addEventListener(event, () => {
            if (apiCapture === capture && !capture.closed) interruptApiRecording();
          });
        }
        recorder.start(500);
        apiRecordingSession = RecordingSession.resume(apiRecordingSession);
        captureState = 'recording';
        return true;
      } catch (error) {
        stopStream(stream);
        if (currentGeneration(ticket.generation)) {
          captureState = ticket.cancelled ? 'interrupted' : 'idle';
          setStatus('recording.startFailed');
          toast(t('recording.startFailed')); wakeLock.release();
        }
        return false;
      } finally {
        if (apiStarting === ticket) apiStarting = null;
        render();
      }
    }
    function speechRecognition() {
      const Recognition = getSpeechRecognition();
      if (!Recognition) return null;
      const instance = new Recognition();
      instance.lang = getLocale(); instance.continuous = true; instance.interimResults = true;
      let lastInterim = '';
      instance.onstart = () => { lastInterim = ''; };
      instance.onresult = event => {
        if (recognition !== instance || discardAudio) return;
        let interim = '';
        for (let index = event.resultIndex; index < event.results.length; index++) {
          if (event.results[index].isFinal) browserFinalText += event.results[index][0].transcript;
          else interim += event.results[index][0].transcript;
        }
        lastInterim = interim;
        rawTranscript = browserFinalText + interim;
        onTranscript(browserFinalText + interim, { append: false, rawText: rawTranscript });
      };
      instance.onerror = event => {
        if (event.error === 'aborted') return;
        if (event.error === 'no-speech') { setStatus('recording.listening'); return; }
        toast(t('recording.pausedHint'));
        pause();
      };
      instance.onend = () => {
        if (recognition !== instance || discardAudio) return;
        if (lastInterim) {
          browserFinalText += lastInterim; lastInterim = '';
          rawTranscript = browserFinalText;
          onTranscript(browserFinalText, { append: false, rawText: rawTranscript });
        }
        if (!isRecording) return;
        setStatus('recording.reconnecting');
        clearTimeout(recognitionRestartTimer);
        recognitionRestartTimer = setTimeout(() => {
          if (!isRecording || mode() !== 'browser' || discardAudio) return;
          try {
            const next = speechRecognition();
            if (!next) throw new Error('unsupported');
            recognition = next; next.start();
            setStatus('recording.listening');
          } catch {
            pause();
            toast(t('recording.resumeHint'));
          }
        }, 180);
      };
      return instance;
    }
    async function start() {
      const currentMode = mode();
      if (isRecording || apiStarting || (isTranscribing && currentMode !== 'api')) return false;
      discardAudio = false;
      if (!transcriptSource || captureState === 'idle' || captureState === 'stopped') {
        transcriptSource = currentMode === 'api' ? 'api' : 'browser';
      }
      if (!rawTranscript) rawTranscript = getTranscript();
      if (currentMode === 'api') {
        const project = getProject();
        if (project.provider !== 'system' && (!project.apiKey
          || !project.transcriptionEndpoint || !project.transcriptionModel)) {
          toast(ui('請先在 AI 專案設定完成 Audio-to-Text API',
            'Configure the Audio-to-Text API in AI project settings first'));
          return false;
        }
        if (!getMediaDevices()?.getUserMedia || !getMediaRecorder()) {
          toast(ui('這個瀏覽器不支援音訊錄製', 'This browser does not support audio recording'));
          return false;
        }
        wakeLock.acquire();
        if (!await beginApiSegment(project) || apiRecordingSession.status !== 'recording') {
          wakeLock.release(); return false;
        }
      } else {
        browserFinalText = getTranscript();
        recognition = speechRecognition();
        if (!recognition) {
          toast(ui('這個瀏覽器不支援即時辨識，請改用 API 高品質轉錄',
            'Live recognition is unavailable. Try API transcription.'));
          return false;
        }
        try { recognition.start(); } catch { pause(); return false; }
        wakeLock.acquire();
        captureState = 'recording';
      }
      const scrollPosition = window.scrollY;
      isRecording = true; isPaused = false;
      render();
      setStatus(currentMode === 'api' ? 'recording.apiRecording' : 'recording.listening');
      startTimer();
      requestAnimationFrame(() => window.scrollTo({ top: scrollPosition, behavior: 'auto' }));
      return true;
    }
    function pause() {
      wakeLock.release();
      if (!isRecording) return;
      if (mode() === 'api') { closeApiSegment(apiCapture, 'pause'); return; }
      isRecording = false; isPaused = true; captureState = 'paused';
      stopTimer(); clearTimeout(recognitionRestartTimer); recognitionRestartTimer = null;
      render();
      if (recognition) { try { recognition.stop(); } catch {} }
      setStatus('recording.pausedStatus');
    }
    function stop() {
      if (mode() !== 'api') {
        pause();
        if (captureState === 'paused') captureState = 'stopped';
        render();
        return;
      }
      wakeLock.release();
      if (apiStarting) apiStarting.cancelled = true;
      if (apiCapture) return closeApiSegment(apiCapture, 'stop');
      apiRecordingSession = RecordingSession.stop(apiRecordingSession);
      captureState = 'stopped'; flushApiSegments(); render();
    }
    function reset({ announce = true } = {}) {
      discardAudio = true; discardApiRecording(); wakeLock.release();
      clearTimeout(recognitionRestartTimer); recognitionRestartTimer = null;
      const oldRecognition = recognition; recognition = null;
      if (oldRecognition) { try { oldRecognition.abort(); } catch {} }
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        try { mediaRecorder.stop(); } catch {}
      }
      stopStream(); audioChunks = []; mediaRecorder = null;
      isRecording = false; isPaused = false; isTranscribing = false;
      browserFinalText = ''; rawTranscript = ''; transcriptSource = '';
      stopTimer(); seconds = 0; captureState = 'idle';
      $('#timer').textContent = '00:00'; render();
      setStatus(announce ? 'recording.cleared' : 'recording.initialStatus');
      if (announce) {
        toast(ui('錄音與逐字稿已清除', 'Recording and transcript cleared'));
      }
    }
    function handleVisibility() {
      if (document.visibilityState === 'hidden') {
        if (mode() === 'api') interruptApiRecording();
      } else renderInterrupted();
    }
    function listen(target, event, handler) {
      target.addEventListener(event, handler);
      removers.push(() => target.removeEventListener(event, handler));
    }
    function initialize() {
      if (initialized) return;
      initialized = true;
      listen($('#resumeRecordButton'), 'click', () => { void start(); });
      listen($('#pauseRecordButton'), 'click', pause);
      listen($('#restartRecordButton'), 'click', () => reset());
      listen($('#stopRecordButton'), 'click', stop);
      listen(document, 'visibilitychange', handleVisibility);
      listen(window, 'pagehide', interruptApiRecording);
      render();
      renderLanguage();
    }
    function dispose() {
      if (initialized) removers.splice(0).forEach(remove => remove());
      initialized = false;
      reset({ announce: false });
    }
    return { initialize, dispose, start, pause, stop, resume: start, reset, render, renderLanguage,
      getStatus, isBusy, transcribeBlob };
  }
  return { createRecordingController };
});
