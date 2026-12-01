(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./practice-data.js'));
  else root.PracticeRepository = factory(root.PracticeData);
})(globalThis, function (data) {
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
    function change(collection, action) {
      idle();
      const next = { ...root, [collection]: root[collection].slice() }, result = action(next);
      publish(next);
      return clone(result);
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
      clearHistory() { change('history', next => { next.history = []; }); },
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
        return change('reviewCards', next => {
          const index = next.reviewCards.findIndex(item => item.id === id);
          if (index < 0) return { status: 'unchanged' };
          const card = { ...next.reviewCards[index] };
          if (!card || card.status !== 'trashed') return { status: 'unchanged', card };
          next.reviewCards[index] = card;
          card.status = ['active', 'archived'].includes(card.previousStatus) ? card.previousStatus : 'active';
          delete card.deletedAt;
          delete card.previousStatus;
          card.updatedAt = new Date().toISOString();
          return { status: 'restored', card };
        });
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
