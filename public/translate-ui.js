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

  function createTranslateController({ document, translate, addReviewCard, restoreReviewCard, trashReviewCard,
    getReviewCards = () => [], confirm, onReviewChanged,
    t, getLocale, getOwner, onSignIn, onCreditExhausted, storage, now = () => new Date().toISOString(),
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
        const segments = variant.drafts.map((draft, index) => {
          const key = `${style}:${index}`, card = findCard(draft);
          const checked = card && card.status !== 'trashed';
          const pending = saving.has(key), failed = saveStates.get(key) === 'error';
          return `<li><label class="translation-segment">
            <input type="checkbox" data-segment-style="${style}" data-segment-index="${index}"
              ${checked ? 'checked' : ''} ${pending ? 'disabled' : ''}>
            <span><span class="translation-segment-source" dir="auto">${escapeHtml(draft.before)}</span>
              <span class="translation-segment-target" dir="auto">${escapeHtml(draft.after)}</span></span>
            </label>${failed ? `<p role="alert">${escapeHtml(t('translation.error.save'))}</p>` : ''}</li>`;
        }).join('');
        return `<article class="translation-result-card" data-translation-style="${style}">
          <h2>${escapeHtml(t(`translation.style.${style}`))}</h2>
          <p class="translation-result-text">${escapeHtml(variant.text)}</p>
          <p class="translation-result-note">${escapeHtml(variant.note)}</p>
          <button type="button" data-listen-style="${style}">
            ${escapeHtml(t(playing === style ? 'translation.stop' : 'translation.listen'))}</button>
          <button type="button" data-copy-style="${style}">${escapeHtml(t('translation.copy'))}</button>
          <p role="status">${escapeHtml(copyStates.has(style) ? t(copyStates.get(style)) : '')}</p>
          <h3>${escapeHtml(t('translation.addReview'))}</h3>
          <p>${escapeHtml(t('translation.segmentHelp'))}</p>
          <ul class="translation-segments">${segments}</ul>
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
      saveStates.clear(); saving.clear(); render();
      try {
        const response = await translate({ text, targetLanguage, explanationLocale }, requestOwner);
        if (requestRevision !== revision || requestOwner !== getOwner()) return;
        const translation = TranslationCoach.validateResult(response?.translation, targetLanguage);
        result = { text, targetLanguage, explanationLocale, owner: requestOwner, variants: translation.variants.map(variant => ({
          ...variant, drafts: TranslationCoach.createSegmentDrafts({ sourceText: text, variant, targetLanguage, explanationLocale }),
        })) };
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

    function findCard(draft) {
      const text = value => String(value || '').trim().normalize('NFC');
      return getReviewCards().find(card => card.id === draft.id || card.sourceType === 'translation'
        && card.language === draft.language && card.translationStyle === draft.translationStyle
        && text(card.before) === text(draft.before) && text(card.after) === text(draft.after));
    }

    async function toggleSegment(input) {
      if (!initialized || !result || result.owner !== getOwner()) return;
      const style = input.dataset?.segmentStyle, index = Number(input.dataset?.segmentIndex);
      const draft = result.variants.find(item => item.style === style)?.drafts[index];
      const key = `${style}:${index}`;
      if (!draft || saving.has(key)) return;
      const selected = input.checked, card = findCard(draft);
      if (!selected && !card || selected && card && card.status !== 'trashed') { renderResults(); return; }
      const requestRevision = revision, requestOwner = result.owner;
      const current = () => initialized && requestRevision === revision && requestOwner === getOwner();
      saving.add(key); saveStates.delete(key); renderResults();
      try {
        if (!selected) {
          if (card.repetitions > 0 && !await confirm(t('translation.confirmTrash'))) return;
          if (!current()) return;
          await trashReviewCard(card.id);
        } else if (card?.status === 'trashed') {
          await restoreReviewCard(card.id);
        } else {
          const createdAt = now();
          const outcome = await addReviewCard({ ...draft,
            createdAt, updatedAt: createdAt, introducedAt: null, dueAt: null, status: 'active', tags: [], intervalDays: 0,
            easeFactor: 2.3, repetitions: 0, lapses: 0, lastRating: null, lastReviewedAt: null,
          });
          if (!current()) return;
          if (outcome?.status === 'trashed') await restoreReviewCard(outcome.card.id);
        }
        if (current()) onReviewChanged?.();
      } catch {
        if (current()) saveStates.set(key, 'error');
      } finally {
        if (current()) { saving.delete(key); renderResults(); }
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
      const target = event.target?.closest?.('[data-listen-style], [data-copy-style]') || event.target;
      if (target?.dataset?.listenStyle) { listenTo(target.dataset.listenStyle); return; }
      if (target?.dataset?.copyStyle) void copy(target.dataset.copyStyle);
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
        listen(elements.results, 'change', event => {
          if (event.target?.dataset?.segmentStyle) void toggleSegment(event.target);
        });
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
