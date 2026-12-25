(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./review-cards.js'),
      require('./review-card-presentation.js'), require('./practice-data.js'));
  } else root.ReviewUI = factory(root.ReviewCards, root.ReviewCardPresentation, root.PracticeData);
})(globalThis, function (ReviewCards, Presentation, Data) {
  function createReviewController({ document, repository, t, ui, toast, confirm, now,
    getLocale, localDateKey, formatDate, escapeHtml, finiteNumber, safeClass, safeDataId, playTexts, stopPlayback }) {
    const state = { language: 'all', revealed: false, page: 1, pageSize: 20,
      search: '', status: 'active', dateType: 'createdAt', dateFrom: '', dateTo: '',
      sort: 'dueAsc', selected: new Set() };
    const cleanups = [];
    const reviewCleanups = [];
    const libraryCleanups = [];
    let initialized = false, playing = false, playbackRevision = 0;
    const $ = selector => document.querySelector(selector);
    const bind = (element, event, listener, target = cleanups) => {
      if (!element) return;
      element.addEventListener(event, listener);
      target.push(() => element.removeEventListener(event, listener));
    };
    const clearBindings = target => target.splice(0).forEach(cleanup => cleanup());
    const snapshot = () => repository.getSnapshot();
    const languageNames = () => ({
      'zh-TW': t('translation.language.zhTW'), 'en-US': t('translation.language.enUS'),
      'ja-JP': t('translation.language.jaJP'), ar: t('translation.language.ar'),
    });
    const presentationLabels = () => ({
      languageLabel: code => Presentation.languageLabel(code, languageNames()),
      styleLabel: style => t(`translation.style.${style}`), noteLabel: t('translation.note'),
    });
    const sideLabels = card => Presentation.cardLabels(card, { before: t('speech.originalSentence'),
      after: t('speech.improvedSentence'), front: t('notes.front'), back: t('notes.back') });
    function openNoteCard({ topic = '', question = '', language = getLocale() } = {}) {
      if (!initialized) return;
      $('#noteBefore').value = question;
      $('#noteAfter').value = '';
      $('#noteTopic').value = topic;
      $('#noteQuestion').value = question;
      $('#noteLanguage').innerHTML = Presentation.languageOptions(language, languageNames());
      $('#noteLanguage').value = language;
      $('#noteTags').value = '';
      $('#noteError').textContent = '';
      $('#noteCardDialog').showModal();
      $('#noteBefore').focus();
    }
    function saveNoteCard() {
      const fields = { before: $('#noteBefore').value, after: $('#noteAfter').value,
        language: $('#noteLanguage').value, topic: $('#noteTopic').value, question: $('#noteQuestion').value,
        tags: [...new Set($('#noteTags').value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean))] };
      const issue = Data.noteCardIssue(fields);
      if (issue) { $('#noteError').textContent = t(issue); return; }
      try {
        const outcome = repository.addNoteCard(fields, { now });
        if (outcome.status !== 'added') { $('#noteError').textContent = t('review.saveFailed'); return; }
      } catch (error) { $('#noteError').textContent = t(error.messageKey || 'review.saveFailed'); return; }
      $('#noteCardDialog').close(); state.revealed = false; renderReview(); toast(t('notes.saved'));
    }
    const filters = () => ({ reviewLanguage: state.language, libraryStatus: state.status,
      librarySearch: state.search, libraryDateType: state.dateType,
      libraryDateFrom: state.dateFrom, libraryDateTo: state.dateTo,
      librarySort: state.sort });
    const filtered = () => ReviewCards.filteredLibraryCards(
      snapshot().reviewCards, filters());
    const options = (saved, language = state.language) => ({ now: now(), language,
      newCardsPerDay: saved.reviewSettings?.newCardsPerDay, reviewEvents: saved.reviewEvents });
    const dueCards = () => { const saved = snapshot();
      return ReviewCards.buildReviewQueue(saved.reviewCards, options(saved)); };
    function updatePlaybackControls() {
      const play = $('#reviewPlayCardButton'), stop = $('#reviewStopPlaybackButton');
      if (play) play.disabled = playing || !dueCards().length;
      if (stop) stop.disabled = !playing;
    }
    function stopReviewPlayback() {
      const active = playing;
      playbackRevision++; playing = false;
      if (active) stopPlayback();
      updatePlaybackControls();
    }
    function playCard(card) {
      if (playing) return;
      const texts = Presentation.reviewSpeechTexts(card, {
        before: t('speech.originalSentence'), after: t('speech.improvedSentence'), grammar: t('speech.grammarNotes'),
        front: t('notes.front'), back: t('notes.back') });
      if (!texts.length) { updatePlaybackControls(); return; }
      const revision = ++playbackRevision;
      playing = true; updatePlaybackControls();
      const onEnd = () => {
        if (revision !== playbackRevision) return;
        playing = false; updatePlaybackControls();
      };
      try {
        if (playTexts(texts, { language: state.language === 'all' ? getLocale() : state.language, onEnd }) !== false) return;
      } catch { stopReviewPlayback(); }
      onEnd(); toast(ui('無法播放朗讀', 'Playback unavailable'));
    }
    const statusLabel = status => ReviewCards.reviewStatusLabel(status, ui);
    const dateText = (value, includeTime = false) =>
      formatDate(value, getLocale(), ui, includeTime);
    function reviewGrammar(card) {
      const fields = [card.grammarIssue, card.grammarExplanation, card.grammarRule,
        card.grammarExample];
      if (!fields.some(Boolean)) return '';
      const rows = [
        ['What was wrong:', card.grammarIssue], ['Why:', card.grammarExplanation],
        ['Rule:', card.grammarRule], ['Example:', card.grammarExample],
      ].filter(([, value]) => value).map(([label, value]) =>
        `<p><b>${label}</b> ${escapeHtml(value)}</p>`).join('');
      return `<div class="review-grammar-note"><h4>${card.isGrammarCorrect
        ? '✓ Grammar correct' : '📘 Original grammar note'}</h4>${rows}</div>`;
    }
    function updateBadge() {
      const saved = snapshot();
      const counts = ReviewCards.reviewCounts(saved.reviewCards, options(saved, 'all'));
      const count = counts.relearning + counts.review + counts.newToday;
      ['#dueReviewCount', '#homeDueReviewCount', '#mobileDueCount'].forEach(selector => {
        const node = $(selector);
        if (node) node.textContent = count;
      });
      const mobile = $('#mobileDueCount');
      if (mobile) mobile.style.display = count ? 'grid' : 'none';
    }
    function renderReview() {
      stopReviewPlayback();
      updateBadge();
      clearBindings(reviewCleanups);
      const saved = snapshot();
      if (!$('#reviewSession')) return;
      const due = dueCards();
      const day = localDateKey(new Date(now()));
      const completed = saved.reviewEvents.filter(event =>
        localDateKey(event.reviewedAt) === day).length;
      const active = saved.reviewCards.filter(card => card.status === 'active').length;
      const counts = ReviewCards.reviewCounts(saved.reviewCards, options(saved));
      const all = ReviewCards.reviewCounts(saved.reviewCards, options(saved, 'all'));
      const input = $('#newCardsPerDay');
      if (input) input.value = saved.reviewSettings?.newCardsPerDay ?? 10;
      const countText = value => `${t('review.newToday')}: ${value.newToday} · `
        + `${t('review.dueReviews')}: ${value.review + value.relearning} · ${t('review.queued')}: ${value.queued}`;
      const currentNode = $('#reviewCurrentCounts'), allNode = $('#reviewAllCounts');
      if (currentNode) currentNode.textContent = `${t('review.currentLanguage')}: ${countText(counts)}`;
      if (allNode) allNode.textContent = `${t('review.allLanguages')}: ${countText(all)}`;
      const summaries = [[t('review.newToday'), counts.newToday, 'reviewCountNew'],
        [t('review.dueReviews'), counts.review + counts.relearning, 'reviewCountDue'],
        [t('review.queued'), counts.queued, 'reviewCountQueued'],
        [t('review.completedToday'), completed], [t('review.totalCards'), active]];
      $('#reviewSummary').innerHTML = summaries.map(([label, value, id]) =>
        `<article class="stat-card"><b${id ? ` id="${id}"` : ''}>${finiteNumber(value)}</b>`
        + `<span>${escapeHtml(label)}</span></article>`).join('');
      const card = due[0];
      if (!card) {
        $('#reviewSession').innerHTML = `<div class="review-empty"><div style="font-size:42px">📚</div>`
          + `<h2>${t('review.doneToday')}</h2><p>${t('review.newCards')}</p></div>`;
      } else {
        const labels = presentationLabels();
        const sides = sideLabels(card);
        const literal = card.sourceType === 'note' ? ' translate="no"' : '';
        const answer = state.revealed
          ? `<div class="review-answer"><small>${card.sourceType === 'note' ? escapeHtml(sides.after) : t('review.suggested')}</small>`
            + `<p${literal}>${escapeHtml(card.after)}</p></div>`
            + Presentation.translationNoteHtml(card, labels) + reviewGrammar(card)
            + `<div class="rating-row">${['again', 'hard', 'good', 'easy'].map(rating =>
              `<button class="rating-button rating-${rating}" data-rating="${rating}">`
              + `${t(`review.${rating}`)}</button>`).join('')}</div>`
          : `<button class="primary reveal-button" id="revealAnswerButton">`
            + `${t(card.sourceType === 'note' ? 'notes.reveal' : 'review.reveal')}</button>`;
        $('#reviewSession').innerHTML = `<div class="review-card-header">`
          + `<span${card.topic ? literal : ''}>`
          + `${escapeHtml(card.topic || t(card.sourceType === 'note' ? 'notes.title' : 'review.speakingPractice'))}</span>`
          + `<span>${due.length} ${t('review.dueUnit')}</span></div>`
          + `<p${literal}>${escapeHtml(card.question || '')}</p>`
          + `${card.sourceType === 'note' ? `<small>${escapeHtml(sides.before)}</small>` : ''}`
          + `<div class="review-prompt"${literal}>${escapeHtml(card.before || '')}</div>`
          + Presentation.translationMetaHtml(card, labels)
          + `<div class="advice-actions review-playback-actions">`
          + `<button type="button" id="reviewPlayCardButton" aria-describedby="reviewPlaybackHelp">`
          + `▶ ${escapeHtml(t('review.playCard'))}</button>`
          + `<button type="button" id="reviewStopPlaybackButton" disabled>■ ${escapeHtml(t('review.stopPlayback'))}</button></div>`
          + `<p class="speech-note" id="reviewPlaybackHelp">`
          + `${escapeHtml(t(card.sourceType === 'note' ? 'notes.playbackHelp' : 'review.playbackHelp'))}</p>` + answer;
        updatePlaybackControls();
        bind($('#reviewPlayCardButton'), 'click', () => playCard(card), reviewCleanups);
        bind($('#reviewStopPlaybackButton'), 'click', stopReviewPlayback, reviewCleanups);
        const reveal = $('#reviewSession').querySelector('#revealAnswerButton');
        bind(reveal, 'click', () => { state.revealed = true; renderReview(); }, reviewCleanups);
        $('#reviewSession').querySelectorAll('[data-rating]').forEach(button => bind(button,
          'click', () => rate(card.id, button.dataset.rating), reviewCleanups));
      }
      renderLibrary();
    }
    function rate(id, rating) {
      const outcome = repository.rateCard(id, rating, { now,
        makeId: () => `review_${now()}_${Math.random().toString(36).slice(2, 8)}` });
      if (outcome.status !== 'rated') return;
      state.revealed = false;
      updateBadge();
      renderReview();
    }
    function timeline(card) {
      const events = snapshot().reviewEvents.filter(event => event.cardId === card.id)
        .sort((a, b) => new Date(b.reviewedAt) - new Date(a.reviewedAt));
      if (!events.length) return `<p class="empty">${ui('尚無複習紀錄', 'No review history yet.')}</p>`;
      return `<ol class="library-timeline">${events.map(event => `<li><time>`
        + `${escapeHtml(dateText(event.reviewedAt, true))}</time><b>`
        + `${escapeHtml(event.rating || '')}</b><span>${ui('下次', 'Next')}: `
        + `${escapeHtml(dateText(event.nextDueAt))}</span></li>`).join('')}</ol>`;
    }
    function renderCard(card) {
      const sides = sideLabels(card);
      const literal = card.sourceType === 'note' ? ' translate="no"' : '';
      const selected = state.selected.has(card.id);
      const language = Presentation.languageLabel(card.language, languageNames());
      const source = Presentation.translationSourceLabel(card, t('translation.source'));
      const label = card.sourceType === 'note' ? card.label || card.topic || t('notes.title') : card.sourceType === 'translation'
        ? t(`translation.style.${card.translationStyle}`)
        : card.label || card.topic || ui('未命名卡片', 'Untitled card');
      const note = card.translationNote ? `<div class="translation-library-note">`
        + `<h4>${escapeHtml(t('translation.note'))}</h4>`
        + `<p>${escapeHtml(card.translationNote)}</p></div>` : '';
      const action = card.status === 'trashed'
        ? `<button data-library-restore="${escapeHtml(safeDataId(card.id))}">`
          + `${ui('復原', 'Restore')}</button><button class="danger-text" `
          + `data-library-delete="${escapeHtml(safeDataId(card.id))}">`
          + `${ui('永久刪除', 'Delete permanently')}</button>`
        : `<button data-library-edit="${escapeHtml(safeDataId(card.id))}">`
          + `${ui('編輯', 'Edit')}</button><button data-library-toggle-status="`
          + `${escapeHtml(safeDataId(card.id))}">`
          + `${card.status === 'archived' ? ui('重新啟用', 'Activate') : ui('封存', 'Archive')}</button>`
          + `<button class="danger-text" data-library-trash="`
          + `${escapeHtml(safeDataId(card.id))}">${ui('移至垃圾桶', 'Move to trash')}</button>`;
      const tags = (card.tags || []).map(tag => `<span${literal}>${escapeHtml(tag)}</span>`).join('');
      return `<article class="library-card-rich ${selected ? 'selected' : ''}">`
        + `<div class="library-card-select"><input type="checkbox" data-library-select="`
        + `${escapeHtml(safeDataId(card.id))}" ${selected ? 'checked' : ''}></div>`
        + `<div class="library-card-main"><div class="library-card-head"><div>`
        + `<span class="library-status status-${safeClass(card.status, ['active', 'archived', 'trashed'], 'active')}">`
        + `${statusLabel(card.status)}</span><strong${card.label || card.topic ? literal : ''}>${escapeHtml(label)}</strong> ${source}`
        + `</div><span class="language-count">${escapeHtml(language)}</span></div>`
        + `<div class="library-sentence-pair"><p><small>${escapeHtml(sides.before)}</small>`
        + `<span${literal}>${escapeHtml(card.before || '')}</span></p><p><small>${escapeHtml(sides.after)}</small>`
        + `<span${literal}>${escapeHtml(card.after || '')}</span></p></div>${tags ? `<div class="library-tags">${tags}</div>` : ''}`
        + `<div class="library-card-meta"><span>${ui('加入', 'Added')} ${escapeHtml(dateText(card.createdAt))}</span>`
        + `<span>${ui('下次複習', 'Next review')} ${escapeHtml(dateText(card.dueAt))}</span>`
        + `<span>${ui('上次複習', 'Last reviewed')} ${escapeHtml(dateText(card.lastReviewedAt))}</span>`
        + `<span>${ui('熟練度', 'Mastery')} ${finiteNumber(ReviewCards.cardMastery(card))}%</span>`
        + `${card.sourceType === 'script' ? `<span>${card.sourceDeleted
          ? ui('講稿來源已刪除', 'Manuscript source deleted') : ui('來自講稿', 'From manuscript')}</span>` : ''}`
        + `</div><details class="library-card-details"><summary>`
        + `${ui('檢視詳細資料與複習紀錄', 'View details and review history')}</summary>`
        + `<div class="library-detail-grid"><div><h4>${ui('來源問題', 'Source question')}</h4>`
        + `<p${card.question ? literal : ''}>${escapeHtml(card.question || ui('沒有保存問題', 'No saved question'))}</p></div>${note}`
        + `<div><h4>${ui('排程', 'Schedule')}</h4><p>${ui('間隔', 'Interval')}: `
        + `${finiteNumber(card.intervalDays || 0)} ${ui('天', 'days')} · `
        + `${ui('複習次數', 'Reviews')}: ${finiteNumber(card.repetitions || 0)}</p></div>`
        + `<div class="full-detail"><h4>${ui('複習時間軸', 'Review timeline')}</h4>`
        + `${timeline(card)}</div></div></details><div class="library-card-actions">`
        + `${action}</div></div></article>`;
    }
    function renderLibrary() {
      clearBindings(libraryCleanups);
      const cards = filtered();
      const pages = Math.max(1, Math.ceil(cards.length / state.pageSize));
      state.page = Math.min(state.page, pages);
      const start = (state.page - 1) * state.pageSize;
      const pageCards = cards.slice(start, start + state.pageSize);
      const trashMode = state.status === 'trashed';
      $('#libraryResultCount').textContent = ui(`${cards.length} 張`, `${cards.length} cards`);
      $('#reviewLibrary').innerHTML = pageCards.length
        ? pageCards.map(renderCard).join('')
        : `<p class="empty library-empty">${ui('找不到符合條件的複習卡。',
          'No review cards match these filters.')}</p>`;
      $('#libraryPagination').innerHTML = pages > 1
        ? `<button data-library-page="${Math.max(1, state.page - 1)}" ${state.page === 1 ? 'disabled' : ''}>←</button>`
          + `<span>${state.page} / ${pages}</span><button data-library-page="`
          + `${Math.min(pages, state.page + 1)}" ${state.page === pages ? 'disabled' : ''}>→</button>` : '';
      document.querySelectorAll('.library-live-action').forEach(node =>
        node.classList.toggle('hidden', trashMode));
      document.querySelectorAll('.library-trash-action').forEach(node =>
        node.classList.toggle('hidden', !trashMode));
      $('#emptyTrashButton').classList.toggle('hidden', !trashMode || !cards.length);
      bindLibraryActions(pageCards);
      updateSelection(pageCards);
    }
    function updateSelection(pageCards) {
      const selected = state.selected.size;
      $('#librarySelectedCount').textContent = ui(`已選 ${selected} 張`, `${selected} selected`);
      $('#librarySelectPage').checked = pageCards.length > 0
        && pageCards.every(card => state.selected.has(card.id));
      $('#librarySelectPage').indeterminate = pageCards.some(card => state.selected.has(card.id))
        && !$('#librarySelectPage').checked;
      document.querySelectorAll('#libraryBulkbar button:not(#emptyTrashButton)')
        .forEach(button => { button.disabled = !selected; });
    }
    function changed() { updateBadge(); renderReview(); }
    function clearSelection(ids) { ids.forEach(id => state.selected.delete(id)); }
    function trash(ids) {
      const outcome = repository.trashCards(ids, now);
      if (!outcome.ids.length) return;
      clearSelection(outcome.ids); state.revealed = false; changed();
      toast(ui('已移至垃圾桶', 'Moved to trash'));
    }
    function restore(ids) {
      const outcome = repository.restoreCards(ids, now);
      if (!outcome.ids.length) return;
      clearSelection(outcome.ids); changed();
      toast(ui('複習卡已復原', 'Review cards restored'));
    }
    function remove(ids) {
      if (!ids.length || !confirm(ui(`確定永久刪除 ${ids.length} 張卡片與紀錄？`,
        `Permanently delete ${ids.length} cards and their review history? This cannot be undone.`))) return;
      const outcome = repository.deleteCards(ids);
      if (!outcome.ids.length) return;
      clearSelection(outcome.ids); state.revealed = false; changed();
      toast(ui('已永久刪除', 'Permanently deleted'));
    }
    function emptyTrash() {
      const ids = filtered().map(card => card.id);
      if (!ids.length || !confirm(ui(`確定永久刪除 ${ids.length} 張卡片與紀錄？`,
        `Permanently delete ${ids.length} cards and their review history? This cannot be undone.`))) return;
      const outcome = repository.emptyTrash(ids);
      if (!outcome.ids.length) return;
      clearSelection(outcome.ids); state.revealed = false; changed();
      toast(ui('已永久刪除', 'Permanently deleted'));
    }
    function openEditor(id) {
      const card = snapshot().reviewCards.find(item => item.id === id);
      if (!card || card.status === 'trashed') return;
      $('#libraryEditLanguage').innerHTML = Presentation.languageOptions(card.language, languageNames());
      $('#libraryEditId').value = card.id;
      $('#libraryEditLabel').value = card.label || '';
      $('#libraryEditLanguage').value = card.language || 'zh-TW';
      $('#libraryEditTopic').value = card.topic || '';
      $('#libraryEditTags').value = (card.tags || []).join(', ');
      $('#libraryEditBefore').value = card.before || '';
      $('#libraryEditAfter').value = card.after || '';
      const sides = sideLabels(card);
      $('#libraryEditBeforeLabel').textContent = sides.before;
      $('#libraryEditAfterLabel').textContent = sides.after;
      $('#libraryEditGrammarIssue').value = card.grammarIssue || '';
      $('#libraryEditGrammarExplanation').value = card.grammarExplanation || '';
      $('#libraryEditGrammarRule').value = card.grammarRule || '';
      $('#libraryEditGrammarExample').value = card.grammarExample || '';
      $('#libraryEditStatus').value = card.status === 'archived' ? 'archived' : 'active';
      const due = new Date(card.dueAt || now());
      $('#libraryEditDueAt').value = card.introducedAt === null ? ''
        : new Date(due.getTime() - due.getTimezoneOffset() * 60000)
        .toISOString().slice(0, 16);
      $('#libraryEditDialog').showModal();
    }
    function saveEditor() {
      const id = $('#libraryEditId').value;
      const card = snapshot().reviewCards.find(card => card.id === id);
      if (!card) return;
      const isNote = card.sourceType === 'note';
      const before = isNote ? $('#libraryEditBefore').value : $('#libraryEditBefore').value.trim();
      const after = isNote ? $('#libraryEditAfter').value : $('#libraryEditAfter').value.trim();
      if (isNote) {
        const issue = Data.noteCardIssue({ before, after, language: $('#libraryEditLanguage').value });
        if (issue) { toast(t(issue)); return; }
      }
      const queued = card.introducedAt === null;
      const dueValue = $('#libraryEditDueAt').value;
      const due = new Date(dueValue);
      if (!before || !after || (!queued || dueValue) && Number.isNaN(due.getTime())) {
        toast(ui('請填寫原句、改善後句子與複習日期',
          'Complete the original sentence, improved sentence, and review date'));
        return;
      }
      let outcome;
      try { outcome = repository.updateCard(id, {
        label: $('#libraryEditLabel').value.trim(), language: $('#libraryEditLanguage').value,
        topic: $('#libraryEditTopic').value.trim(),
        tags: [...new Set($('#libraryEditTags').value.split(/[\u002c\uFF0C]/)
          .map(tag => tag.trim()).filter(Boolean))], before, after,
        grammarIssue: $('#libraryEditGrammarIssue').value.trim(),
        grammarExplanation: $('#libraryEditGrammarExplanation').value.trim(),
        grammarRule: $('#libraryEditGrammarRule').value.trim(),
        grammarExample: $('#libraryEditGrammarExample').value.trim(),
        status: $('#libraryEditStatus').value, dueAt: dueValue ? due.toISOString() : null,
      }, { now }); } catch { toast(t('review.saveFailed')); return; }
      if (outcome.status !== 'updated') return;
      $('#libraryEditDialog').close(); changed();
      toast(ui('複習卡已更新', 'Review card updated'));
    }
    function bulkStatus(status) {
      const ids = [...state.selected];
      repository.bulkSetStatus(ids, status, now);
      state.selected.clear(); changed();
    }
    function bulkDueDate() {
      const value = $('#bulkDueDateInput').value;
      if (!value) return toast(ui('請選擇日期', 'Choose a date first'));
      repository.bulkSetDueDate([...state.selected], value, now);
      state.selected.clear(); changed();
      toast(ui('下次複習日期已更新', 'Next review date updated'));
    }
    function bindLibraryActions(pageCards) {
      const root = $('#reviewLibrary');
      root.querySelectorAll('[data-library-select]').forEach(input => bind(input, 'change', () => {
        input.checked ? state.selected.add(input.dataset.librarySelect)
          : state.selected.delete(input.dataset.librarySelect);
        renderLibrary();
      }, libraryCleanups));
      root.querySelectorAll('[data-library-edit]').forEach(button => bind(button, 'click', () =>
        openEditor(button.dataset.libraryEdit), libraryCleanups));
      root.querySelectorAll('[data-library-trash]').forEach(button => bind(button, 'click', () =>
        trash([button.dataset.libraryTrash]), libraryCleanups));
      root.querySelectorAll('[data-library-restore]').forEach(button => bind(button, 'click', () =>
        restore([button.dataset.libraryRestore]), libraryCleanups));
      root.querySelectorAll('[data-library-delete]').forEach(button => bind(button, 'click', () =>
        remove([button.dataset.libraryDelete]), libraryCleanups));
      root.querySelectorAll('[data-library-toggle-status]').forEach(button => bind(button, 'click', () => {
        const card = snapshot().reviewCards.find(item => item.id === button.dataset.libraryToggleStatus);
        if (!card) return;
        repository.bulkSetStatus([card.id], card.status === 'archived' ? 'active' : 'archived', now);
        renderReview();
      }, libraryCleanups));
      $('#libraryPagination').querySelectorAll('[data-library-page]').forEach(button => bind(button,
        'click', () => { state.page = Number(button.dataset.libraryPage); renderLibrary(); },
        libraryCleanups));
    }
    function setFilter(field, value) {
      state[field] = value; state.page = 1; state.selected.clear(); renderLibrary();
    }
    function initialize() {
      if (initialized) return;
      initialized = true;
      const controls = [
        ['#addNoteButton', 'click', () => openNoteCard()],
        ['#noteSaveButton', 'click', saveNoteCard],
        ['#noteCancelButton', 'click', () => $('#noteCardDialog').close()],
        ['#newCardsPerDay', 'change', event => {
          const value = Number(event.target.value);
          if (!event.target.value.trim() || !Number.isInteger(value) || value < 0 || value > 200) {
            event.target.value = snapshot().reviewSettings.newCardsPerDay;
            return;
          }
          try { repository.setNewCardsPerDay(value); state.revealed = false; updateBadge(); renderReview(); }
          catch { event.target.value = snapshot().reviewSettings.newCardsPerDay; toast(t('review.saveFailed')); }
        }],
        ['#librarySearchInput', 'input', event => setFilter('search', event.target.value)],
        ['#libraryStatusFilter', 'change', event => setFilter('status', event.target.value)],
        ['#libraryDateType', 'change', event => setFilter('dateType', event.target.value)],
        ['#libraryDateFrom', 'change', event => setFilter('dateFrom', event.target.value)],
        ['#libraryDateTo', 'change', event => setFilter('dateTo', event.target.value)],
        ['#librarySortSelect', 'change', event => setFilter('sort', event.target.value)],
        ['#librarySelectPage', 'change', event => {
          const start = (state.page - 1) * state.pageSize;
          filtered().slice(start, start + state.pageSize).forEach(card => event.target.checked
            ? state.selected.add(card.id) : state.selected.delete(card.id));
          renderLibrary();
        }],
        ['#bulkActivateButton', 'click', () => bulkStatus('active')],
        ['#bulkArchiveButton', 'click', () => bulkStatus('archived')],
        ['#bulkTrashButton', 'click', () => trash([...state.selected])],
        ['#bulkDueButton', 'click', bulkDueDate],
        ['#bulkRestoreButton', 'click', () => restore([...state.selected])],
        ['#bulkDeleteButton', 'click', () => remove([...state.selected])],
        ['#emptyTrashButton', 'click', emptyTrash],
        ['#libraryEditSaveButton', 'click', saveEditor],
      ];
      controls.forEach(([selector, event, listener]) => bind($(selector), event, listener));
      bind($('#libraryResetButton'), 'click', () => {
        $('#librarySearchInput').value = '';
        $('#libraryStatusFilter').value = 'active';
        $('#libraryDateType').value = 'createdAt';
        $('#libraryDateFrom').value = '';
        $('#libraryDateTo').value = '';
        $('#librarySortSelect').value = 'dueAsc';
        Object.assign(state, { search: '', status: 'active', dateType: 'createdAt',
          dateFrom: '', dateTo: '', sort: 'dueAsc' });
        setFilter('page', 1);
      });
      $('#reviewLanguageFilter').querySelectorAll('[data-language]').forEach(button => {
        button.classList.toggle('active', button.dataset.language === state.language);
        bind(button, 'click', () => {
          state.language = button.dataset.language; state.revealed = false;
          $('#reviewLanguageFilter').querySelectorAll('button').forEach(item =>
            item.classList.toggle('active', item === button));
          renderReview();
        });
      });
      updateBadge(); updatePlaybackControls();
    }
    function dispose() {
      stopReviewPlayback();
      $('#noteCardDialog')?.close();
      cleanups.splice(0).forEach(cleanup => cleanup());
      clearBindings(reviewCleanups);
      clearBindings(libraryCleanups);
      initialized = false;
    }
    return { initialize, dispose, render: renderReview, refreshBadge: updateBadge,
      trashCards: trash, restoreCards: restore, openNoteCard };
  }
  return { createReviewController };
});
