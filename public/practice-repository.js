(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./practice-data.js'), require('./review-cards.js'));
  else root.PracticeRepository = factory(root.PracticeData, root.ReviewCards);
})(globalThis, function (data, reviewCards) {
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  function freeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
    return value;
  }
  function create({ load, write, readRaw, restoreRaw, canWrite = () => true,
    normalize = data.ensureDataSchema, scheduleSync = () => {} }) {
    let root = freeze(normalize(clone(load()))), generation = 0, editing = false;
    let serializedRoot = JSON.stringify(root);
    function idle() { if (editing) throw new Error('Legacy callback must be synchronous and non-reentrant'); }
    function publish(next, sync = true, force = false) {
      idle();
      const raw = next === root ? serializedRoot : JSON.stringify(next);
      if (!force && raw === serializedRoot) return;
      freeze(next); write(raw); root = next; serializedRoot = raw;
      if (sync) { try { scheduleSync(root); } catch {} }
    }
    function changeMany(collections, action) {
      idle();
      const next = { ...root };
      collections.forEach(name => { next[name] = clone(root[name]); });
      const result = action(next);
      publish(next);
      return clone(result);
    }
    function change(collection, action) {
      return changeMany([collection], action);
    }
    function withDraft(callback) {
      idle();
      if (callback.constructor.name === 'AsyncFunction') throw new Error('Legacy callback must be synchronous');
      const next = clone(root); let result;
      editing = true;
      try {
        result = callback(next);
        if (result && typeof result.then === 'function') throw new Error('Legacy callback must be synchronous');
      } finally { editing = false; }
      publish(next);
      return clone(result);
    }
    function checkEntry(collection, value) {
      if (typeof value?.id !== 'string' || !value.id.trim() || !data.validatePractice({ history: [], [collection]: [value] })) {
        throw new Error(`Invalid ${collection} entry`);
      }
    }
    function replacement(value) {
      if (!data.validatePractice(value)) throw new Error('Invalid practice replacement');
      return normalize(clone(value));
    }
    return {
      getSnapshot: () => JSON.parse(serializedRoot),
      getReadOnlySnapshot: () => root,
      getGeneration: () => generation,
      legacy: Object.freeze({ withDraft }),
      initialize() {
        if (!canWrite()) return false;
        try { publish(root, true, true); return true; } catch { return false; }
      },
      replaceFromImport(value, commitOtherKeys) {
        idle();
        const next = freeze(replacement(value)), before = readRaw();
        let written = false;
        try {
          write(JSON.stringify(next)); written = true;
          const result = commitOtherKeys();
          if (result && typeof result.then === 'function') throw new Error('Import callback must be synchronous');
        } catch (error) {
          if (written) {
            try { restoreRaw(before); } catch { error.messageKey = 'backup.import.rollbackFailed'; }
          }
          throw error;
        }
        root = next; serializedRoot = JSON.stringify(root); generation++;
        return clone(root);
      },
      restoreRemote(value) { publish(replacement(value), false); generation++; },
      addHistory(entry) {
        const value = clone(entry); checkEntry('history', value);
        change('history', next => { next.history.unshift(value); });
      },
      addAnalysisHistory(entry, now = Date.now()) {
        const value = clone(entry); checkEntry('history', value);
        const drafts = reviewCards.cardsFromAnalysis(value.metrics || {}, value, now, root.reviewCards);
        drafts.forEach(card => checkEntry('reviewCards', card));
        return changeMany(['history', 'reviewCards'], next => {
          next.history.unshift(value); next.reviewCards.push(...drafts);
          return { status: 'added', history: value, cards: drafts };
        });
      },
      queueAnalysisCards(result, history, now = Date.now()) {
        const drafts = reviewCards.cardsFromAnalysis(result, history, now, root.reviewCards);
        drafts.forEach(card => checkEntry('reviewCards', card));
        return change('reviewCards', next => {
          next.reviewCards.push(...drafts);
          return { status: drafts.length ? 'added' : 'unchanged', cards: drafts };
        });
      },
      setNewCardsPerDay(value) {
        if (!Number.isInteger(value) || value < 0 || value > 200) throw new TypeError('Invalid daily card limit');
        return change('reviewSettings', next => {
          next.reviewSettings.newCardsPerDay = value;
          return { status: 'updated', newCardsPerDay: value };
        });
      },
      clearHistory() { change('history', next => { next.history = []; }); },
      trashCards(ids, now = Date.now) {
        return change('reviewCards', next => {
          const changed = [];
          next.reviewCards.forEach(card => {
            if (!ids.includes(card.id) || card.status === 'trashed') return;
            card.previousStatus = card.status;
            card.status = 'trashed';
            card.deletedAt = new Date(now()).toISOString();
            card.updatedAt = card.deletedAt;
            changed.push(card);
          });
          return { status: changed.length ? 'trashed' : 'unchanged', ids: changed.map(card => card.id), cards: changed };
        });
      },
      restoreCards(ids, now = Date.now) {
        return change('reviewCards', next => {
          const changed = [];
          next.reviewCards.forEach(card => {
            if (!ids.includes(card.id) || card.status !== 'trashed') return;
            card.status = ['active', 'archived'].includes(card.previousStatus)
              ? card.previousStatus : 'active';
            delete card.deletedAt;
            delete card.previousStatus;
            card.updatedAt = new Date(now()).toISOString();
            changed.push(card);
          });
          return { status: changed.length ? 'restored' : 'unchanged',
            ids: changed.map(card => card.id), cards: changed };
        });
      },
      emptyTrash(ids = root.reviewCards.filter(card => card.status === 'trashed')
        .map(card => card.id)) {
        return changeMany(['reviewCards', 'reviewEvents'], next => {
          const selected = new Set(ids);
          const deleted = next.reviewCards.filter(card => card.status === 'trashed'
            && selected.has(card.id));
          const deletedIds = new Set(deleted.map(card => card.id));
          next.reviewCards = next.reviewCards.filter(card => !deletedIds.has(card.id));
          next.reviewEvents = next.reviewEvents.filter(event => !deletedIds.has(event.cardId));
          return { status: deleted.length ? 'deleted' : 'unchanged',
            ids: [...deletedIds] };
        });
      },
      deleteCards(ids) {
        return changeMany(['reviewCards', 'reviewEvents'], next => {
          const selected = new Set(ids);
          const deleted = next.reviewCards.filter(card => selected.has(card.id));
          next.reviewCards = next.reviewCards.filter(card => !selected.has(card.id));
          next.reviewEvents = next.reviewEvents.filter(event => !selected.has(event.cardId));
          return { status: deleted.length ? 'deleted' : 'unchanged',
            ids: deleted.map(card => card.id) };
        });
      },
      bulkSetStatus(ids, status, now = Date.now) {
        if (!['active', 'archived'].includes(status)) throw new TypeError('Invalid card status');
        return change('reviewCards', next => {
          const selected = new Set(ids);
          const changed = next.reviewCards.filter(card => selected.has(card.id));
          reviewCards.bulkSetStatus(next.reviewCards, ids, status, now);
          return { status: changed.length ? 'updated' : 'unchanged',
            ids: changed.map(card => card.id) };
        });
      },
      bulkSetDueDate(ids, value, now = Date.now) {
        const localDate = new Date(String(value) + 'T09:00:00');
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)
          || Number.isNaN(localDate.getTime())) throw new TypeError('Invalid review date');
        return change('reviewCards', next => {
          const selected = new Set(ids);
          const changed = next.reviewCards.filter(card => selected.has(card.id)
            && card.status !== 'trashed');
          next.reviewCards = reviewCards.bulkSetDueDate(next.reviewCards, selected, value, now);
          return { status: changed.length ? 'updated' : 'unchanged',
            ids: changed.map(card => card.id) };
        });
      },
      updateCard(id, changes, { now = Date.now } = {}) {
        const fields = new Set(['label', 'language', 'topic', 'tags', 'before', 'after',
          'grammarIssue', 'grammarExplanation', 'grammarRule', 'grammarExample', 'status', 'dueAt']);
        if (!changes || typeof changes !== 'object'
          || Object.keys(changes).some(key => !fields.has(key))) throw new TypeError('Invalid card changes');
        return change('reviewCards', next => {
          const card = next.reviewCards.find(item => item.id === id && item.status !== 'trashed');
          if (!card) return { status: 'unchanged' };
          const updatedAt = new Date(now()).toISOString();
          if (card.introducedAt === null && changes.dueAt != null) card.introducedAt = updatedAt;
          Object.assign(card, clone(changes), { updatedAt });
          checkEntry('reviewCards', card);
          return { status: 'updated', card };
        });
      },
      rateCard(id, rating, { now = Date.now, makeId = () => `review_${Date.now()}` } = {}) {
        return changeMany(['reviewCards', 'reviewEvents'], next => {
          const card = next.reviewCards.find(item => item.id === id && item.status === 'active');
          if (!card) return { status: 'unchanged' };
          if (!['again', 'hard', 'good', 'easy'].includes(rating)) throw new TypeError('Invalid rating');
          const introducedNewCard = card.introducedAt === null;
          Object.assign(card, reviewCards.markIntroduced(card, now()));
          const rated = reviewCards.rateReview(card, rating, now);
          Object.assign(card, rated.card);
          const previousIntervalDays = rated.previousIntervalDays;
          const event = { id: makeId(), cardId: card.id, rating, reviewedAt: card.lastReviewedAt,
            previousIntervalDays, nextDueAt: card.dueAt, introducedNewCard };
          next.reviewEvents.push(event);
          return { status: 'rated', card, event };
        });
      },
      addReviewCard(entry) {
        const value = clone(entry); checkEntry('reviewCards', value);
        const text = value => typeof value === 'string' ? value.trim().normalize('NFC') : '';
        const match = root.reviewCards.find(card => card.id === value.id || value.sourceType === 'translation'
          && card.sourceType === 'translation' && card.language === value.language && card.translationStyle === value.translationStyle
          && text(card.before) === text(value.before) && text(card.after) === text(value.after));
        if (match) {
          return { status: match.status === 'trashed' ? 'trashed' : 'duplicate', card: clone(match) };
        }
        change('reviewCards', next => { next.reviewCards.push(value); });
        return { status: 'added', card: clone(value) };
      },
      restoreReviewCard(id) {
        const result = this.restoreCards([id]);
        const card = result.cards?.[0] || root.reviewCards.find(item => item.id === id);
        return { status: result.status, card };
      },
      appendUsage(entry) {
        const value = clone(entry); checkEntry('apiUsage', value);
        for (const key of ['inputTokens', 'outputTokens', 'audioSeconds', 'inputRate', 'outputRate', 'estimatedCost', 'durationMs']) {
          if (value[key] !== undefined && (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < 0)) {
            throw new Error('Invalid apiUsage entry');
          }
        }
        change('apiUsage', next => { next.apiUsage.unshift(value); next.apiUsage = next.apiUsage.slice(0, 2000); });
      }
    };
  }
  return { create };
});
