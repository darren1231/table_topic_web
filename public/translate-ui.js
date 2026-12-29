(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./translation-coach.js'));
  } else root.TranslateUI = factory(root.TranslationCoach);
})(globalThis, function (TranslationCoach) {
  const languages = ['zh-TW', 'en-US', 'ja-JP', 'ar'];
  const targetKey = 'tableTopicsTranslationTarget.v1';
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);

  function createTranslateController({ document, translate, addReviewCard, restoreReviewCard,
    t, getLocale, getOwner, onSignIn, onCreditExhausted, storage, makeId, now = () => new Date().toISOString(),
    authEvents, playTexts, stopAll, copyText,
    setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout }) {
    const elements = {
      input: document.getElementById('translateText'),
      target: document.getElementById('translateTarget'),
      count: document.getElementById('translateCount'),
      button: document.getElementById('translateButton'),
      status: document.getElementById('translateStatus'),
      results: document.getElementById('translateResults'),
      signIn: document.getElementById('translateSignIn'),
      credits: document.getElementById('translateCredits'),
    };
    let phase = 'idle', revision = 0, owner = getOwner(), result = null;
    let errorKey = '', showSignIn = false, showCredits = false, initialized = false;
    const saveStates = new Map(), saving = new Set(), handlers = [];

    let playing = null, playbackRevision = 0;
    const copyStates = new Map(), copyTimers = new Map(), copying = new Set();
    function stopPlayback() {
      playbackRevision++;
      if (playing) { playing = null; stopAll?.(); }
    }
    function clearActions() {
      stopPlayback();
      copyTimers.forEach(clearTimeout); copyTimers.clear(); copyStates.clear(); copying.clear();
    }
    function listen(element, event, handler) {
      element.addEventListener(event, handler);
      handlers.push(() => element.removeEventListener(event, handler));
    }

    function codePoints(value) { return Array.from(value).length; }

    function setStatus(key = '') {
      elements.status.textContent = key ? t(key) : '';
    }

    function renderResults() {
      if (!result) {
        elements.results.innerHTML = '';
        return;
      }
      elements.results.innerHTML = result.variants.map(variant => {
        const style = variant.style;
        const saved = saveStates.get(style);
        const pending = saving.has(style);
        const restoring = saved?.kind === 'trashed';
        const buttonLabel = pending ? 'translation.saving'
          : ['added', 'restored'].includes(saved?.kind) ? 'translation.added' : 'translation.addReview';
        const button = restoring
          ? `<button type="button" data-restore-id="${escapeHtml(saved.cardId)}"
              data-save-style="${style}" ${pending ? 'disabled' : ''}>
              ${escapeHtml(t(pending ? 'translation.saving' : 'translation.restore'))}</button>`
          : `<button type="button" data-add-style="${style}"
              ${pending || ['added', 'duplicate', 'restored'].includes(saved?.kind) ? 'disabled' : ''}>
              ${escapeHtml(t(buttonLabel))}</button>`;
        const status = saved?.kind === 'error' || saved?.error
          ? `<p class="translation-save-error">${escapeHtml(t('translation.error.save'))}</p>`
          : saved?.kind === 'duplicate' ? `<p>${escapeHtml(t('translation.duplicate'))}</p>`
            : saved?.kind === 'restored' ? `<p>${escapeHtml(t('translation.restored'))}</p>` : '';
        return `<article class="translation-result-card" data-translation-style="${style}">
          <h2>${escapeHtml(t(`translation.style.${style}`))}</h2>
          <p class="translation-result-text">${escapeHtml(variant.text)}</p>
          <p class="translation-result-note">${escapeHtml(variant.note)}</p>
          <button type="button" data-listen-style="${style}">
            ${escapeHtml(t(playing === style ? 'translation.stop' : 'translation.listen'))}</button>
          <button type="button" data-copy-style="${style}">${escapeHtml(t('translation.copy'))}</button>
          <p role="status">${escapeHtml(copyStates.has(style) ? t(copyStates.get(style)) : '')}</p>
          ${button}${status}
        </article>`;
      }).join('');
    }

    function render() {
      elements.count.textContent = t('translation.counter', { count: codePoints(elements.input.value), limit: 300 });
      elements.button.disabled = phase === 'loading' || !elements.input.value.trim()
        || codePoints(elements.input.value.trim()) > 300;
      elements.button.textContent = t(phase === 'loading' ? 'translation.loading' : 'translation.translate');
      elements.signIn.classList.toggle('hidden', !showSignIn);
      elements.credits.classList.toggle('hidden', !showCredits);
      setStatus(errorKey || (phase === 'loading' ? 'translation.loadingMessage' : ''));
      renderResults();
    }

    function invalidate() {
      clearActions();
      revision++;
      phase = 'idle';
      result = null;
      errorKey = '';
      showSignIn = false;
      showCredits = false;
      saveStates.clear();
      saving.clear();
      render();
    }

    function handleOwnerChange() {
      const next = getOwner();
      if (next === owner) return;
      owner = next;
      invalidate();
    }

    async function submit() {
      if (phase === 'loading') return;
      const text = elements.input.value.trim();
      const targetLanguage = elements.target.value;
      if (!text || codePoints(text) > 300 || !languages.includes(targetLanguage)) return;
      const requestOwner = getOwner();
      if (!requestOwner) {
        phase = 'error'; errorKey = 'translation.error.signIn'; showSignIn = true;
        render(); return;
      }
      clearActions();
      const requestRevision = ++revision;
      const explanationLocale = getLocale();
      phase = 'loading'; result = null; errorKey = ''; showSignIn = false; showCredits = false;
      saveStates.clear(); render();
      try {
        const response = await translate({ text, targetLanguage, explanationLocale }, requestOwner);
        if (requestRevision !== revision || requestOwner !== getOwner()) return;
        const translation = TranslationCoach.validateResult(response?.translation, targetLanguage);
        result = { text, targetLanguage, explanationLocale, owner: requestOwner, variants: translation.variants };
        phase = 'ready';
      } catch (error) {
        if (requestRevision !== revision || requestOwner !== getOwner()) return;
        phase = 'error';
        showSignIn = error?.code === 'unauthorized';
        showCredits = error?.code === 'credit_exhausted';
        errorKey = showSignIn ? 'translation.error.signIn'
          : showCredits ? 'translation.error.credits'
            : error?.code === 'invalid_translation_result' ? 'translation.error.format' : 'translation.error.retry';
      }
      render();
    }

    function makeCard(variant) {
      const createdAt = now();
      return {
        ...TranslationCoach.createCardDraft({ sourceText: result.text, variant,
          targetLanguage: result.targetLanguage, explanationLocale: result.explanationLocale, makeId }),
        createdAt, updatedAt: createdAt, dueAt: createdAt, status: 'active', tags: [], intervalDays: 0,
        easeFactor: 2.3, repetitions: 0, lapses: 0, lastRating: null, lastReviewedAt: null,
      };
    }

    async function save(style) {
      if (!result || result.owner !== getOwner() || saving.has(style)) return;
      const variant = result.variants.find(item => item.style === style);
      if (!variant || ['added', 'duplicate'].includes(saveStates.get(style)?.kind)) return;
      const requestRevision = revision;
      saving.add(style); render();
      try {
        const outcome = await addReviewCard(makeCard(variant));
        if (requestRevision !== revision || result?.owner !== getOwner()) return;
        if (outcome?.status === 'trashed') {
          saveStates.set(style, { kind: 'trashed', cardId: outcome.card.id });
        } else if (outcome?.status === 'duplicate') saveStates.set(style, { kind: 'duplicate' });
        else saveStates.set(style, { kind: 'added' });
      } catch {
        if (requestRevision === revision) saveStates.set(style, { kind: 'error' });
      } finally {
        saving.delete(style);
        render();
      }
    }

    async function restore(style, id) {
      if (!result || result.owner !== getOwner() || saving.has(style) || !restoreReviewCard) return;
      const requestRevision = revision;
      saving.add(style); render();
      try {
        const outcome = await restoreReviewCard(id);
        if (requestRevision !== revision || result?.owner !== getOwner()) return;
        saveStates.set(style, { kind: outcome?.status === 'restored' ? 'restored' : 'added' });
      } catch {
        if (requestRevision === revision) saveStates.set(style, { kind: 'trashed', cardId: id, error: true });
      } finally {
        saving.delete(style); render();
      }
    }

    function listenTo(style) {
      const variant = result?.owner === getOwner() && result.variants.find(item => item.style === style);
      if (!variant) return;
      if (playing === style) { stopPlayback(); renderResults(); return; }
      stopPlayback();
      const generation = ++playbackRevision;
      playing = style;
      const started = playTexts?.([variant.text], { language: result.targetLanguage, onEnd: () => {
        if (generation !== playbackRevision) return;
        playing = null; renderResults();
      } });
      if (!started) playing = null;
      renderResults();
    }
    async function copy(style) {
      const variant = result?.owner === getOwner() && result.variants.find(item => item.style === style);
      if (!variant) return;
      if (copying.has(style)) return;
      copying.add(style);
      const generation = revision;
      clearTimeout(copyTimers.get(style)); copyTimers.delete(style);
      try {
        if (copyText) await copyText(variant.text);
        else {
          const field = document.createElement('textarea'), focused = document.activeElement;
          field.value = variant.text;
          field.readOnly = true;
          field.style.position = 'fixed'; field.style.opacity = '0';
          document.body.append(field);
          try {
            field.select();
            if (!document.execCommand('copy')) throw new Error('copy unavailable');
          } finally { field.remove(); focused?.focus?.(); }
        }
        if (generation !== revision || !initialized || result?.owner !== getOwner()) return;
        copyStates.set(style, 'translation.copied');
        copyTimers.set(style, setTimeout(() => {
          copyTimers.delete(style); copyStates.delete(style); renderResults();
        }, 2000));
      } catch {
        if (generation !== revision || !initialized || result?.owner !== getOwner()) return;
        copyStates.set(style, 'translation.copyError');
      } finally {
        if (generation === revision) copying.delete(style);
      }
      renderResults();
    }
    function handleResultsClick(event) {
      const target = event.target?.closest?.('[data-add-style], [data-restore-id], [data-listen-style], [data-copy-style]') || event.target;
      if (target?.dataset?.listenStyle) { listenTo(target.dataset.listenStyle); return; }
      if (target?.dataset?.copyStyle) { void copy(target.dataset.copyStyle); return; }
      const style = target?.dataset?.addStyle || target?.dataset?.saveStyle;
      if (target?.dataset?.restoreId) void restore(style, target.dataset.restoreId);
      else if (style) void save(style);
    }

    return {
      initialize() {
        if (initialized) return;
        initialized = true;
        let remembered;
        try { remembered = storage?.getItem(targetKey); } catch {}
        elements.target.value = languages.includes(remembered) ? remembered : 'en-US';
        listen(elements.input, 'input', () => {
          const points = Array.from(elements.input.value);
          if (points.length > 300) elements.input.value = points.slice(0, 300).join('');
          invalidate();
        });
        listen(elements.target, 'change', () => {
          try { storage?.setItem(targetKey, elements.target.value); } catch {}
          invalidate();
        });
        listen(elements.button, 'click', () => { void submit(); });
        listen(elements.results, 'click', handleResultsClick);
        listen(elements.signIn, 'click', onSignIn);
        listen(elements.credits, 'click', onCreditExhausted);
        if (authEvents) listen(authEvents, 'tabletopics:auth', handleOwnerChange);
        render();
      },
      invalidate,
      refresh: render,
      getState() { return { phase, revision, hasResult: Boolean(result), saving: [...saving] }; },
      dispose() {
        if (!initialized) return;
        clearActions();
        revision++;
        handlers.splice(0).forEach(remove => remove());
        initialized = false;
        phase = 'idle'; result = null; saveStates.clear(); saving.clear();
        render();
      },
    };
  }

  return { createTranslateController };
});
