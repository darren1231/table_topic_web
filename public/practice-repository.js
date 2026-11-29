(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./practice-data.js'));
  else root.PracticeRepository = factory(root.PracticeData);
})(globalThis, function (data) {
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const mutators = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'reverse', 'sort', 'fill', 'copyWithin']);
  const forbidden = key => ['__proto__', 'prototype', 'constructor'].includes(key);
  function create({ load, write, scheduleSync = () => {} }) {
    let root = data.ensureDataSchema(clone(load())), generation = 0;
    function publish(next, sync = true) {
      write(JSON.stringify(next));
      root = next;
      if (sync) {
        // A scheduling error cannot undo an already committed local write.
        try { scheduleSync(clone(root)); } catch {}
      }
    }
    function change(action) {
      const next = clone(root), result = action(next);
      publish(next);
      return clone(result);
    }
    function checkEntry(collection, value) {
      if (!data.validatePractice({ history: [], [collection]: [value] })) throw new Error(`Invalid ${collection} entry`);
    }
    function resolve(value, path) {
      for (const segment of path) {
        value = typeof segment === 'object' ? value?.find(item => item?.id === segment.id) : value?.[segment];
      }
      return value;
    }
    // Temporary legacy bridge: every property write/array mutation is a local
    // commit. No caller ever receives the mutable root; see the migration inventory.
    function facade(path = [], epoch = null, fallback) {
      const initial = resolve(root, path);
      const target = Array.isArray(initial) ? [] : {};
      const retained = fallback === undefined ? undefined : JSON.stringify(fallback);
      const current = () => {
        if (epoch !== null && epoch !== generation) throw new Error('Stale practice reference after replacement');
        const value = resolve(root, path);
        return value === undefined && retained !== undefined ? JSON.parse(retained) : value;
      };
      const edit = action => change(next => {
        current();
        const value = resolve(next, path);
        if (!value) throw new Error('Legacy record no longer exists');
        return action(value);
      });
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
            const segment = Array.isArray(value) && typeof child.id === 'string' ? { id: child.id } : key;
            return facade([...path, segment], typeof segment === 'object' ? generation : epoch, child);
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
        getOwnPropertyDescriptor(_, key) {
          if (key === 'length' && Array.isArray(target)) return { value: current().length, writable: true, enumerable: false, configurable: false };
          if (Object.hasOwn(current(), key)) return { value: clone(current()[key]), writable: true, enumerable: true, configurable: true };
        }
      });
    }
    return {
      getSnapshot: () => clone(root),
      legacy: facade(),
      initialize() { publish(clone(root)); },
      addHistory(entry) {
        const value = clone(entry); checkEntry('history', value);
        change(next => { next.history.unshift(value); });
      },
      clearHistory() { change(next => { next.history = []; }); },
      addReviewCard(entry) {
        const value = clone(entry); checkEntry('reviewCards', value);
        const text = value => value.trim().normalize('NFC');
        const match = root.reviewCards.find(card => card.id === value.id || value.sourceType === 'translation'
          && card.sourceType === 'translation' && card.language === value.language && card.translationStyle === value.translationStyle
          && text(card.before) === text(value.before) && text(card.after) === text(value.after));
        if (match) return { status: match.status === 'trashed' ? 'trashed' : 'duplicate', card: clone(match) };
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
