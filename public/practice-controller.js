(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./review-cards.js'));
  else root.PracticeController = factory(root.ReviewCards);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (ReviewCards) {
  // Generate: idle → requesting → ready|error. Analyze: idle → requesting → ready|error|discarded.
  function validateAnalysis({ mode, title, text, isTranscribing }) {
    if (mode === 'manuscript' && !String(title || '').trim()) return 'title-required';
    if (isTranscribing) return 'transcribing';
    if (String(text || '').length < 15) return 'too-short';
    return null;
  }
  function switchPracticeDraft(current, requestedMode, fields) {
    const drafts = { question: { ...current.drafts.question,
      questions: [...current.drafts.question.questions] },
      manuscript: { ...current.drafts.manuscript } };
    if (current.mode === 'question') drafts.question = { topic: current.topic,
      questions: [...current.questions], index: current.index, text: fields.text };
    else drafts.manuscript = { ...drafts.manuscript, text: fields.text, title: fields.title };
    const mode = requestedMode === 'manuscript' ? 'manuscript' : 'question';
    if (mode === 'manuscript') return { state: { mode, drafts, topic: fields.freeTopic,
      questions: [fields.freeQuestion], index: 0 }, mode, drafts, topic: fields.freeTopic,
      questions: [fields.freeQuestion], index: 0, transcript: drafts.manuscript.text,
      title: drafts.manuscript.title || '', hasQuestion: false };
    const question = drafts.question;
    const index = Math.min(question.index, Math.max(0, question.questions.length - 1));
    return { state: { mode, drafts, topic: question.topic, questions: [...question.questions], index },
      mode, drafts, topic: question.topic, questions: [...question.questions], index,
      transcript: question.text, title: drafts.manuscript.title || '',
      hasQuestion: question.questions.length > 0 };
  }
  function createHistoryEntry({ id, date, completedAt, mode, language, title, topic,
    question, answer, result, speechMetrics }) {
    const entry = { id, date, completedAt, mode, language, title, topic, question, answer,
      score: result.overall, metrics: { ...result, _historyId: id } };
    if (speechMetrics) entry.speechMetrics = JSON.parse(JSON.stringify(speechMetrics));
    return entry;
  }
  function createSpeechMetricsForAnswer({ recording, answer, language, transcriptionMode }, metrics) {
    const rawText = recording.seconds > 0 ? recording.rawTranscript || answer : answer;
    const source = recording.seconds > 0 ? recording.source ||
      (transcriptionMode === 'api' ? 'api' : 'browser') : 'typed';
    const counts = metrics?.countFillers(rawText, language);
    const rate = source === 'typed' ? null : metrics?.speakingRate(rawText, recording.seconds,
      language) || null;
    const speech = counts ? { fillerTotal: counts.total, fillers: counts.fillers,
      rate: rate?.rate ?? null, rateUnit: rate?.rateUnit || metrics.rateUnit(language),
      durationSeconds: source === 'typed' ? null : recording.seconds, source } : null;
    return { rawText, source, speech };
  }
  function createPracticeController({ document, coach, recorder, repository, renderReportHtml,
    renderHistoryHtml, renderLegacyFeedbackHtml, renderRawResponse, bindSpeech, buildAdviceTexts,
    normalizeResult, createReviewCardDraft, confirm, openNoteCard,
    stats, refreshHistory, review, practiceScriptActions, getLanguage, activeTranscriptionMode,
    updateCharCount, applyUiLanguage, makeId, localDateKey, speechMetrics, now = () => new Date(),
    requestAnimationFrame = callback => callback(), dailyGoal = 3, t, ui, toast }) {
    let practice = { mode: 'question', drafts: {
      question: { topic: '', questions: [], index: 0, text: '' },
      manuscript: { title: '', text: '' }
    }, topic: '', questions: [], index: 0 };
    let initialized = false;
    const bindings = [];
    const reportBindings = new Map();
    const $ = selector => document.querySelector(selector);
    function bind(element, property, handler) {
      if (!element) return;
      bindings.push({ element, property, previous: element[property], handler });
      element[property] = handler;
    }
    function modeLabel() {
      return practice.mode === 'manuscript'
        ? ui('分析我的講稿 ✦', 'Analyze my manuscript ✦')
        : ui('分析我的回答 ✦', 'Analyze my answer ✦');
    }
    function showQuestion() {
      recorder.reset({ announce: false });
      $('#questionText').textContent = practice.questions[practice.index];
      $('#topicBadge').textContent = practice.topic;
      const language = getLanguage();
      $('#questionIndex').textContent = language === 'en-US'
        ? `Question ${practice.index + 1} of ${practice.questions.length}`
        : `第 ${practice.index + 1} / ${practice.questions.length} 題`;
      $('#transcript').value = '';
      $('#charCount').textContent = language === 'en-US' ? '0 characters' : '0 字';
    }
    function setMode(requestedMode) {
      const transition = switchPracticeDraft(practice, requestedMode, {
        text: $('#transcript').value, title: $('#manuscriptTitleInput').value,
        freeTopic: ui('自由講稿', 'Free manuscript'),
        freeQuestion: ui('自由講稿內容', 'Free manuscript')
      });
      practice = transition.state;
      const manuscript = practice.mode === 'manuscript';
      recorder.reset({ announce: false });
      $('#feedbackPanel').classList.add('hidden');
      $('#questionModeButton').classList.toggle('active', !manuscript);
      $('#manuscriptModeButton').classList.toggle('active', manuscript);
      $('#topicPanel').classList.toggle('hidden', manuscript);
      $('#practicePanel').classList.toggle('manuscript-mode', manuscript);
      $('#manuscriptTitleField').classList.toggle('hidden', !manuscript);
      $('#practicePanel').classList.toggle('hidden', !manuscript && !transition.hasQuestion);
      $('#practicePanel .section-heading h2').textContent = manuscript
        ? ui('開始自由講稿', 'Start your manuscript')
        : ui('開始即興回答', 'Start your impromptu answer');
      const label = $('.transcript-wrap label');
      label.childNodes[0].nodeValue = manuscript
        ? ui('講稿內容 ', 'Manuscript ') : ui('你的回答 ', 'Your answer ');
      label.querySelector('span').textContent = manuscript
        ? ui('可直接錄音或輸入文字', 'Record or type directly')
        : ui('可直接修改逐字稿', 'You can edit the transcript');
      $('#transcript').placeholder = manuscript
        ? ui('直接錄音或在這裡輸入講稿內容⋯', 'Record or type your manuscript here…')
        : ui('錄音後逐字稿會出現在這裡，也可以直接輸入你的回答⋯',
          'Your transcript will appear here, or you can type your answer.');
      $('#analyzeButton').textContent = modeLabel();
      $('#nextButton').classList.toggle('hidden', manuscript);
      $('#retryButton').textContent = manuscript
        ? ui('重新開始', 'Start over') : ui('再答一次', 'Try again');
      if (manuscript) {
        $('#manuscriptTitleInput').value = transition.title;
        $('#transcript').value = transition.transcript;
        requestAnimationFrame(() => $('#manuscriptTitleInput').focus());
      } else {
        $('#topicInput').value = practice.topic;
        $('#transcript').value = transition.transcript;
        if (transition.hasQuestion) {
          $('#questionText').textContent = practice.questions[practice.index];
          $('#topicBadge').textContent = practice.topic;
          $('#questionIndex').textContent = getLanguage() === 'en-US'
            ? `Question ${practice.index + 1} of ${practice.questions.length}`
            : `第 ${practice.index + 1} / ${practice.questions.length} 題`;
        }
      }
      updateCharCount();
      applyUiLanguage();
    }
    async function generate() {
      const topic = $('#topicInput').value.trim();
      if (!topic) { toast('先寫下一個今天想聊的主題'); $('#topicInput').focus(); return; }
      practice.topic = topic;
      practice.index = 0;
      const button = $('#generateButton');
      button.textContent = ui('正在想題目⋯', 'Creating questions…');
      button.disabled = true;
      try {
        practice.questions = await coach.generateQuestions(topic, getLanguage(), dailyGoal);
      } catch (error) {
        toast(`${ui('Agent 出題失敗', 'Agent question generation failed')}: ${error.message}`);
        button.innerHTML = `${ui('產生題目', 'Generate questions')} <span>→</span>`;
        button.disabled = false;
        return;
      }
      button.innerHTML = `${ui('產生題目', 'Generate questions')} <span>→</span>`;
      button.disabled = false;
      showQuestion();
      $('#practicePanel').classList.remove('hidden');
      $('#feedbackPanel').classList.add('hidden');
      $('#practicePanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function nextQuestion() {
      if (practice.index < practice.questions.length - 1) {
        practice.index++;
        showQuestion();
        $('#feedbackPanel').classList.add('hidden');
        $('#practicePanel').scrollIntoView({ behavior: 'smooth' });
      } else {
        toast('今天的三題完成了，做得很好！');
        $('#nextButton').textContent = '今日完成 ✓';
      }
    }
    function retry() {
      $('#feedbackPanel').classList.add('hidden');
      $('#transcript').value = '';
      updateCharCount();
      $('#practicePanel').scrollIntoView({ behavior: 'smooth' });
    }
    async function regenerateQuestion(event) {
      event?.preventDefault();
      const button = $('#regenerateButton'), card = $('.question-card');
      if (button.disabled) return;
      button.disabled = true;
      card.classList.add('is-loading');
      recorder.pause();
      try {
        practice.questions[practice.index] = (await coach.generateQuestions(
          practice.topic, getLanguage(), 1))[0];
        showQuestion();
        $('#feedbackPanel').classList.add('hidden');
        requestAnimationFrame(() => $('#practicePanel').scrollIntoView({
          behavior: 'smooth', block: 'start'
        }));
        toast('已換一個新題目，錄音已重置');
      } catch (error) {
        toast(`換題失敗：${error.message}`);
      } finally {
        button.disabled = false;
        card.classList.remove('is-loading');
      }
    }
    function validationMessage(issue) {
      if (issue === 'title-required') return ui('請先輸入演講標題，方便日後找到這筆紀錄',
        'Enter a speech title so you can find this record later');
      if (issue === 'transcribing') return ui('請等待 API 完成轉錄', 'Please wait for API transcription to finish');
      return '回答再多一點，至少 15 個字才能分析';
    }
    async function analyze() {
      const text = $('#transcript').value.trim();
      const manuscriptTitle = $('#manuscriptTitleInput').value.trim();
      const recording = recorder.getStatus();
      const issue = validateAnalysis({ mode: practice.mode, title: manuscriptTitle,
        text, isTranscribing: recording.isTranscribing });
      const apiRecording = recording.isRecording && activeTranscriptionMode() === 'api';
      if (issue && !(issue === 'too-short' && apiRecording)) {
        toast(validationMessage(issue));
        if (issue === 'title-required') $('#manuscriptTitleInput').focus();
        return;
      }
      const language = getLanguage();
      const speechData = createSpeechMetricsForAnswer({ recording, answer: text, language,
        transcriptionMode: recording.seconds > 0 ? activeTranscriptionMode() : null }, speechMetrics);
      const { speech } = speechData;
      const previousHistory = repository.getSnapshot().history;
      const speechComparison = speech && speechMetrics.compareToRecent
        ? speechMetrics.compareToRecent(previousHistory, language, speech) : null;
      if (apiRecording) {
        recorder.pause();
        toast(ui('正在轉錄，完成後請再按一次分析',
          'Transcribing now. Tap Analyze again when it finishes.'));
        return;
      }
      if (recording.isRecording) recorder.stop();
      const requestContext = practiceScriptActions.capture(null);
      const button = $('#analyzeButton');
      button.textContent = ui('分析中⋯', 'Analyzing…');
      button.disabled = true;
      let result;
      try {
        result = await coach.analyze(text);
      } catch (error) {
        toast(`${ui('Agent 分析失敗', 'Agent analysis failed')}: ${error.message}`);
        button.textContent = modeLabel();
        button.disabled = false;
        return;
      }
      button.textContent = modeLabel();
      button.disabled = false;
      if (practiceScriptActions.discardIfStale(requestContext)) return;
      $('#overallScore').textContent = result.overall;
      ['structure', 'detail', 'fluency'].forEach(key => {
        $(`#${key}Score`).textContent = result[key];
        $(`#${key}Bar`).style.width = `${result[key]}%`;
      });
      $('#strengthText').textContent = result.strength;
      $('#improveText').textContent = result.improve;
      const historyId = makeId('practice');
      const title = practice.mode === 'manuscript' ? manuscriptTitle : practice.topic;
      const completedAt = now();
      const entry = createHistoryEntry({ id: historyId, date: localDateKey(completedAt),
        completedAt: completedAt.toISOString(), mode: practice.mode, language,
        title: practice.mode === 'manuscript' ? manuscriptTitle : '', topic: title,
        question: practice.mode === 'manuscript' ? ui('自由講稿', 'Free manuscript')
          : practice.questions[practice.index], answer: text, result, speechMetrics: speech });
      practice.currentHistoryId = historyId;
      repository.addHistory(entry);
      presentReport(entry.metrics, $('#coachReport'), { speechMetrics: speech, comparison: speechComparison });
      $('#rawAgentResponse').textContent = result._rawResponse ||
        ui('目前使用內建教練，沒有外部 API 原始回覆。',
          'The built-in coach is active, so there is no external API response.');
      $('#feedbackPanel').classList.remove('hidden');
      $('#feedbackPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      refreshHistory();
      stats.renderStats();
      stats.renderCalendar();
      review.refreshBadge();
    }
    function presentReport(result, container = $('#coachReport'), speechInfo = null) {
      reportBindings.get(container)?.();
      reportBindings.delete(container);
      const normalized = normalizeResult(result);
      const saved = repository.getSnapshot();
      const addedIds = saved.reviewCards.filter(card => card.status !== 'trashed')
        .map(card => card.id);
      container.innerHTML = renderReportHtml(normalized, addedIds, speechInfo);
      const entry = saved.history.find(item => item.id === (normalized._historyId || practice.currentHistoryId));
      if (entry && openNoteCard) {
        container.insertAdjacentHTML('beforeend', '<div class="note-entry"><button type="button" class="secondary" data-note-card></button></div>');
        const button = container.querySelector('[data-note-card]');
        button.textContent = t('notes.fromAnalysis');
        const open = () => openNoteCard({ topic: entry.topic || '', question: entry.question || '', language: entry.language });
        button.addEventListener('click', open);
        reportBindings.set(container, () => button.removeEventListener('click', open));
      }
      container.querySelectorAll('[data-review-index]').forEach(input => {
        input.onchange = () => toggleReviewCard(normalized, input.dataset.reviewIndex, input);
      });
      bindSpeech(container, normalized, buildAdviceTexts(normalized, {
        summary: t('ui.049'), improvements: t('ui.050'), comparisons: t('ui.051'),
        before: t('speech.originalSentence'), after: t('speech.improvedSentence'), grammar: t('speech.grammarNotes')
      }));
      applyUiLanguage();
      return normalized;
    }
    function openHistoryDetail(index) {
      const history = repository.getSnapshot().history;
      const entry = history[index];
      if (!entry) return;
      const metrics = { ...(entry.metrics || {}), _historyId: entry.id };
      $('#historyDetailTitle').textContent = entry.topic + ' · ' + entry.date;
      const hasCoachReport = Boolean(metrics.summary || metrics.rewritten);
      const detailEntry = hasCoachReport ? { ...entry, speechMetrics: undefined } : entry;
      $('#historyDetailContent').innerHTML = renderHistoryHtml(detailEntry) +
        '<div id="historyCoachReport" class="coach-report"></div>';
      const target = $('#historyCoachReport');
      if (hasCoachReport) {
        const comparison = entry.speechMetrics && speechMetrics?.compareToRecent
          ? speechMetrics.compareToRecent(history.slice(0, index), entry.language, entry.speechMetrics) : null;
        presentReport(metrics, target, { speechMetrics: entry.speechMetrics, comparison });
      }
      else target.innerHTML = renderLegacyFeedbackHtml(metrics);
      if (metrics._rawResponse) target.insertAdjacentHTML('beforeend', renderRawResponse(metrics._rawResponse));
      $('#historyDialog').showModal();
    }
    function toggleReviewCard(result, index, input) {
      const saved = repository.getSnapshot();
      const historyId = result._historyId || practice.currentHistoryId;
      if (!historyId) {
        input.checked = false;
        toast(ui('請先完成並保存這次分析', 'Please finish and save this analysis first'));
        return;
      }
      const id = `${historyId}:${index}`;
      const existing = saved.reviewCards.find(card => card.id === id);
      if (input.checked && existing?.status === 'trashed') {
        review.restoreCards([id]);
        return;
      }
      if (input.checked && !existing) {
        const pair = ReviewCards.analysisPairs(result).find(pair => pair.reviewIndex === String(index));
        const history = saved.history.find(item => item.id === historyId);
        const createdAt = now().toISOString();
        const outcome = repository.addReviewCard(createReviewCardDraft({
          id, sourceType: 'practice', language: history?.language || getLanguage(), topic: history?.topic || '',
          question: history?.question || '', label: pair.label || '',
          before: pair.before || '', after: pair.after || '',
          extra: { sourceHistoryId: historyId,
            ...(String(index).startsWith('grammar:') ? { grammarIndex: Number(String(index).slice(8)) }
              : { comparisonIndex: Number(index) }),
            isGrammarCorrect: pair.isGrammarCorrect, grammarIssue: pair.grammarIssue || '',
            grammarExplanation: pair.grammarExplanation || '', grammarRule: pair.grammarRule || '',
            grammarExample: pair.grammarExample || '', tags: [], createdAt, updatedAt: createdAt,
            introducedAt: null, dueAt: null, intervalDays: 0, easeFactor: 2.3, repetitions: 0, lapses: 0,
            lastRating: null, lastReviewedAt: null, status: 'active' }
        }));
        if (outcome.status === 'added') toast(ui('已加入今日複習', 'Added to today’s review'));
      }
      if (!input.checked && existing) {
        if (existing.repetitions > 0 && !confirm(ui(
          '這張卡已有複習紀錄，確定移到垃圾桶嗎？',
          'This card has review history. Move it to trash?'))) {
          input.checked = true;
          return;
        }
        review.trashCards([id]);
        return;
      }
      review.refreshBadge();
      review.render();
    }
    function clearQuestionDraft() {
      practice.drafts.question = { topic: '', questions: [], index: 0, text: '' };
      practice.topic = '';
      practice.questions = [];
      practice.index = 0;
      $('#topicInput').value = '';
      $('#transcript').value = '';
      $('#practicePanel').classList.add('hidden');
      updateCharCount();
    }
    function updateManuscriptTitle(title) { practice.drafts.manuscript.title = title; }
    function initialize() {
      if (initialized) return;
      initialized = true;
      bind($('#generateButton'), 'onclick', generate);
      bind($('#topicInput'), 'onkeydown', event => { if (event.key === 'Enter') generate(); });
      bind($('#questionModeButton'), 'onclick', () => setMode('question'));
      bind($('#manuscriptModeButton'), 'onclick', () => setMode('manuscript'));
      bind($('#nextButton'), 'onclick', nextQuestion);
      bind($('#retryButton'), 'onclick', retry);
      bind($('#analyzeButton'), 'onclick', analyze);
      bind($('#regenerateButton'), 'onclick', regenerateQuestion);
      bind($('#manuscriptTitleInput'), 'oninput', event => updateManuscriptTitle(event.target.value));
    }
    function dispose() {
      reportBindings.forEach(cleanup => cleanup()); reportBindings.clear();
      if (!initialized) return;
      for (const binding of bindings.splice(0)) {
        if (binding.element[binding.property] === binding.handler) {
          binding.element[binding.property] = binding.previous;
        }
      }
      initialized = false;
    }
    return { initialize, dispose, setMode, generate, nextQuestion, retry, analyze,
      regenerateQuestion, clearQuestionDraft, updateManuscriptTitle,
      presentReport, openHistoryDetail, toggleReviewCard,
      getMode: () => practice.mode, getCurrentHistoryId: () => practice.currentHistoryId || null };
  }
  return { validateAnalysis, switchPracticeDraft, createHistoryEntry, createSpeechMetricsForAnswer,
    createPracticeController };
});
