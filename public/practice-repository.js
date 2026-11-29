(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./practice-data.js'));
  else root.PracticeRepository = factory(root.PracticeData);
})(globalThis, function (data) {
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const mutators = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'reverse', 'sort', 'fill', 'copyWithin']);
  const forbidden = key => ['__proto__', 'prototype', 'constructor'].includes(key);
  function create({ load, write, readRaw, restoreRaw, canWrite = () => true,
    normalize = data.ensureDataSchema, scheduleSync = () => {} }) {
    let root = normalize(clone(load())), generation = 0, draft = null;
    const currentRoot = () => draft || root;
    function publish(next, sync = true) {
      try { write(JSON.stringify(next)); } catch (error) { draft = null; throw error; }
      root = next; draft = null;
      if (sync) {
        // A scheduling error cannot undo an already committed local write.
        try { scheduleSync(clone(root)); } catch {}
      }
    }
    function change(action) {
      const next = clone(currentRoot()), result = action(next);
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
    function resolve(value, path) {
      for (const segment of path) {
        value = typeof segment === 'object' ? value?.find(item => item?.id === segment.id) : value?.[segment];
      }
      return value;
    }
    // Temporary legacy bridge: writes stage an owned draft; legacy.commit or a
    // domain action commits it. Only root is published; snapshots never expose the draft.
    function facade(path = [], epoch = null, fallback) {
      const initial = resolve(currentRoot(), path);
      const target = Array.isArray(initial) ? [] : {};
      const retained = fallback === undefined ? undefined : JSON.stringify(fallback);
      const current = () => {
        if (epoch !== null && epoch !== generation) throw new Error('Stale practice reference after replacement');
        const value = resolve(currentRoot(), path);
        return value === undefined && retained !== undefined ? JSON.parse(retained) : value;
      };
      const edit = action => {
        current();
        if (!draft) draft = clone(root);
        const value = resolve(draft, path);
        if (!value) throw new Error('Legacy record no longer exists');
        try { return clone(action(value)); } catch (error) { draft = null; throw error; }
      };
      return new Proxy(target, {
        get(_, key) {
          const value = current();
          if (Array.isArray(value) && mutators.has(key)) return (...args) => edit(array => {
            const copied = args.map(argument => typeof argument === 'function' ? argument : clone(argument));
            const result = Array.prototype[key].apply(array, copied);
            return result === array ? undefined : result;
          });
          const child = value?.[key];
          if (child && typeof child === 'object') {
            const unique = Array.isArray(value) && typeof child.id === 'string' && value.filter(item => item?.id === child.id).length === 1;
            const segment = unique ? { id: child.id } : key;
            const childEpoch = path.length === 0 && Array.isArray(child) ? null : generation;
            return facade([...path, segment], childEpoch, child);
          }
          return child;
        },
        set(_, key, value) {
          if (forbidden(key)) throw new Error('Unsafe practice key');
          const copied = clone(value);
          edit(object => { object[key] = copied; });
          return true;
        },
        deleteProperty(_, key) {
          if (forbidden(key)) throw new Error('Unsafe practice key');
          edit(object => { delete object[key]; });
          return true;
        },
        ownKeys: () => Reflect.ownKeys(current()),
        has: (_, key) => key in current(),
        getOwnPropertyDescriptor(_, key) {
          if (key === 'length' && Array.isArray(target)) return { value: current().length, writable: true, enumerable: false, configurable: false };
          if (Object.hasOwn(current(), key)) return { value: clone(current()[key]), writable: true, enumerable: true, configurable: true };
        }
      });
    }
    return {
      getSnapshot: () => clone(root),
      legacy: Object.freeze({ data: facade(), commit() { if (draft) publish(draft); } }),
      initialize() {
        if (!canWrite()) return false;
        try { publish(clone(root)); return true; } catch { return false; }
      },
      replaceFromImport(value, commitOtherKeys) {
        const next = replacement(value), before = readRaw();
        let written = false;
        try {
          write(JSON.stringify(next)); written = true;
          commitOtherKeys();
        } catch (error) {
          if (written) {
            try { restoreRaw(before); } catch { error.messageKey = 'backup.import.rollbackFailed'; }
          }
          throw error;
        }
        root = next; draft = null; generation++;
        return clone(root);
      },
      restoreRemote(value) { publish(replacement(value), false); generation++; },
      addHistory(entry) {
        const value = clone(entry); checkEntry('history', value);
        change(next => { next.history.unshift(value); });
      },
      clearHistory() { change(next => { next.history = []; }); },
      addReviewCard(entry) {
        const value = clone(entry); checkEntry('reviewCards', value);
        const text = value => typeof value === 'string' ? value.trim().normalize('NFC') : '';
        const match = currentRoot().reviewCards.find(card => card.id === value.id || value.sourceType === 'translation'
          && card.sourceType === 'translation' && card.language === value.language && card.translationStyle === value.translationStyle
          && text(card.before) === text(value.before) && text(card.after) === text(value.after));
        if (match) {
          if (draft) publish(draft);
          return { status: match.status === 'trashed' ? 'trashed' : 'duplicate', card: clone(match) };
        }
        change(next => { next.reviewCards.push(value); });
        return { status: 'added', card: clone(value) };
      },
      appendUsage(entry) {
        const value = clone(entry); checkEntry('apiUsage', value);
        for (const key of ['inputTokens', 'outputTokens', 'audioSeconds', 'inputRate', 'outputRate', 'estimatedCost', 'durationMs']) {
          if (value[key] !== undefined && (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < 0)) {
            throw new Error('Invalid apiUsage entry');
          }
        }
        change(next => { next.apiUsage.unshift(value); next.apiUsage = next.apiUsage.slice(0, 2000); });
      }
    };
  }
  return { create };
});
