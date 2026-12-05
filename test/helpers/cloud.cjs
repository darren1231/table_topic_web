const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DATA_KEY = 'tableTopicsPractice.v1';
const MODE_KEY = 'tableTopicsStorageMode';
const APPLIED_KEY = 'tableTopicsAppliedRemote';
const userSession = { user: { id: 'fixture-user', user_metadata: { full_name: 'Fixture User' } } };
const copy = value => JSON.parse(JSON.stringify(value));

function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
}

async function loadCloud({ local = {}, remote = null, session = userSession, configured = true, sessionValues = {} } = {}) {
  const localStorage = storage(local);
  const sessionStorage = storage(sessionValues);
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, {
      dataset: {}, textContent: '', className: '', attributes: {},
      classList: { toggle() {} },
      setAttribute(name, value) { this.attributes[name] = value; },
      querySelector: () => node(`${id}/logo`),
      showModal() {}, close() {},
    });
    return nodes.get(id);
  };
  let now = 0;
  let nextId = 0;
  const timers = new Map();
  const intervals = [];
  const listeners = new Map();
  const state = { remote, session, reads: [], uploads: [], upsertSelects: [], reloads: 0, signOuts: 0, readError: null,
    upsert: async row => {
      state.remote = { payload: copy(row.payload), updated_at: row.updated_at };
      return { data: { updated_at: row.updated_at }, error: null };
    } };
  const client = {
    auth: {
      getSession: async () => ({ data: { session: state.session }, error: null }),
      onAuthStateChange(callback) { state.authChanged = callback; },
      signOut: async () => { state.signOuts++; },
      signInWithOAuth: async () => ({ error: null }),
    },
    from(table) {
      if (table !== 'user_data') throw new Error(`Unexpected table: ${table}`);
      return {
        select(columns) {
          return { eq(column, value) {
            state.reads.push({ columns, column, value });
            return { maybeSingle: async () => {
              const result = state.readRemote ? await state.readRemote()
                : { data: copy(state.remote), error: state.readError };
              if (result.error || !result.data) return result;
              const data = {};
              if (columns.includes('updated_at')) data.updated_at = result.data.updated_at;
              if (columns.includes('payload')) data.payload = result.data.payload;
              return { ...result, data };
            } };
          } };
        },
        upsert(row, options) {
          state.uploads.push({ row: copy(row), options: copy(options) });
          return { select(columns) {
            state.upsertSelects.push(columns);
            return { maybeSingle: async () => state.upsert(row, columns) };
          } };
        },
      };
    },
  };
  const document = { visibilityState: 'visible', getElementById: node, addEventListener: (name, callback) => listeners.set(name, callback) };
  const window = {
    SUPABASE_CONFIG: configured ? { url: 'https://fixture.invalid', anonKey: 'fixture-anon-key' } : {},
    supabase: { createClient: () => client },
    I18n: { ready: Promise.resolve(), translate: key => key }, dispatchEvent() {},
  };
  const context = vm.createContext({
    window, document, localStorage, sessionStorage, URLSearchParams,
    PracticeData: require('../../public/practice-data.js'),
    CustomEvent: class { constructor(type) { this.type = type; } },
    location: { origin: 'https://fixture.invalid', pathname: '/', hash: '', reload: () => { state.reloads++; } },
    setTimeout(callback, delay) { const id = ++nextId; timers.set(id, { at: now + delay, callback }); return id; },
    clearTimeout: id => timers.delete(id),
    setInterval(callback, delay) { intervals.push({ callback, delay }); return intervals.length; },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../public/cloud.js'), 'utf8'), context);
  const api = window.tableTopicsCloud;
  const repository = require('../../public/practice-repository.js').create({
    load: () => { try { return JSON.parse(localStorage.getItem(DATA_KEY) || '{"history":[]}'); } catch { return { history: [] }; } },
    normalize: value => value, write: raw => localStorage.setItem(DATA_KEY, raw)
  });
  api.attachRepository(repository);
  await api.ready;
  return {
    api, state, node, document, localStorage, sessionStorage, repository,
    click: id => node(id).onclick(),
    async advance(milliseconds) {
      const end = now + milliseconds;
      while (true) {
        const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        const [id, timer] = next;
        timers.delete(id);
        now = timer.at;
        await timer.callback();
      }
      now = end;
    },
    poll() {
      if (intervals.length !== 1 || intervals[0].delay !== 60000) throw new Error('Expected one 60-second poll');
      intervals[0].callback();
    },
    intervalDelay: () => intervals[0]?.delay,
    visibility: () => listeners.get('visibilitychange')(),
  };
}

module.exports = { loadCloud, DATA_KEY, MODE_KEY, APPLIED_KEY, userSession };
