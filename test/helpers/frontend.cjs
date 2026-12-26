const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const publicDir = path.join(__dirname, '../../public');

class Element {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase(); this.children = []; this.value = ''; this.textContent = '';
    this.dataset = {}; this.style = {}; this.attributes = {}; this.htmlWrites = 0;
    this.listeners = new Map();
    const classes = new Set();
    this.classList = { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value),
      toggle(value, force = !classes.has(value)) { if (force) classes.add(value); else classes.delete(value); return force; } };
  }
  set innerHTML(value) { this.htmlWrites++; this._html = value; }
  get innerHTML() { return this._html ?? this.textContent.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'); }
  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  appendChild(child) { this.append(child); return child; }
  setAttribute(name, value) { this.attributes[name] = value; }
  getAttribute(name) { return this.attributes[name]; }
  closest() { return this.label ||= new Element('label'); }
  querySelector() { return this.nested ||= new Element(); }
  querySelectorAll() { return []; }
  addEventListener(name, listener) {
    this.listeners.set(name, [...(this.listeners.get(name) || []), listener]);
  }
  removeEventListener(name, listener) {
    this.listeners.set(name, (this.listeners.get(name) || []).filter(item => item !== listener));
  }
  click() {
    const event = { type: 'click', target: this, preventDefault() {}, stopPropagation() {} };
    this.onclick?.(event);
    for (const listener of this.listeners.get('click') || []) listener(event);
  }
  showModal() { this.open = true; }
  close() { this.open = false; }
  scrollIntoView(options) { this.lastScroll = options; }
  focus() { this.focused = true; }
  insertAdjacentHTML(position, html) { if (position !== 'beforeend') throw new Error('Unsupported test position'); this.innerHTML = this.innerHTML + html; }
}

function browser({ storageEntries = [], now, createElement = tag => new Element(tag) } = {}) {
  const nodes = new Map();
  const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) nodes.set(`#${match[1]}`, createElement('div'));
  const get = selector => nodes.get(selector) || (selector.startsWith('#') ? null : createElement('div'));
  const events = new Map();
  const storage = new Map(storageEntries);
  const localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
  const messages = JSON.parse(fs.readFileSync(path.join(publicDir, 'locales/en-US.json'), 'utf8')).messages;
  const navigator = {};
  const window = {
    navigator,
    location: null,
    scrollTo() {},
    addEventListener(name, listener) { events.set(name, [...(events.get(name) || []), listener]); },
    removeEventListener(name, listener) { events.set(name, (events.get(name) || []).filter(item => item !== listener)); },
    dispatchEvent(event) { for (const listener of events.get(event.type) || []) listener(event); },
  };
  const context = vm.createContext({
    window, navigator, document: { visibilityState: 'visible', querySelector: get, querySelectorAll: () => [], getElementById: id => get(`#${id}`), createElement,
      addEventListener(name, listener) { const key = `document:${name}`; events.set(key, [...(events.get(key) || []), listener]); },
      removeEventListener(name, listener) { const key = `document:${name}`; events.set(key, (events.get(key) || []).filter(item => item !== listener)); },
      dispatchEvent(event) { for (const listener of events.get(`document:${event.type}`) || []) listener(event); } },
    localStorage, sessionStorage: localStorage, console, Blob, FormData, Response, Request, URL, URLSearchParams, Intl,
    CustomEvent: class { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } },
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    requestAnimationFrame: callback => callback(),
    location: { hash: '', origin: 'https://app.example.invalid', pathname: '/' },
    I18n: { ready: new Promise(() => {}), fromSource: (source, english) => english || source,
      setLocale() {}, apply() {},
      topics: () => ['Work', 'Life', 'Travel', 'Learning', 'Friends'],
      questionTemplates: () => [topic => `Question about ${topic}`],
      translate(key, variables = {}) { return Object.entries(variables).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), messages[key] || key); } },
    SpeechUtils: require('../../public/speech-utils.js'), CoachResultUtils: require('../../public/coach-result-utils.js'),
    SpeechController: require('../../public/speech-controller.js'),
    WakeLock: require('../../public/wake-lock.js'),
    RecordingSession: require('../../public/recording-session.js'),
    RecordingController: require('../../public/recording-controller.js'),
  });
  window.location = context.location;
  if (now !== undefined) {
    const timestamp = new Date(now).getTime();
    context.Date = class extends Date {
      constructor(...args) { super(...(args.length ? args : [timestamp])); }
      static now() { return timestamp; }
    };
  }
  window.I18n = context.I18n;
  return { context, nodes, storage, get, run: (source, options) => vm.runInContext(source, context, options) };
}

function app({ signedIn = true, fetch = async () => { throw new Error('Unexpected test fetch'); },
  balanceFetch, tokenFetch, loadByok = true, nativeWakeLock, ...browserOptions } = {}) {
  const b = browser(browserOptions);
  if (nativeWakeLock) b.context.window.navigator.wakeLock = nativeWakeLock;
  b.storage.set('tableTopicsAIProjects.v1', JSON.stringify({ activeId: 'legacy', projects: [
    { id: 'legacy', name: 'Legacy project', provider: 'openai', apiKey: 'legacy-placeholder', endpoint: 'https://legacy.example.invalid' },
  ] }));
  let user = signedIn ? 'member-one' : null;
  b.window = b.context.window;
  b.window.tableTopicsCloud = {
    ready: Promise.resolve(), isSignedIn: () => Boolean(user), getUserId: () => user,
    getAccessToken: async () => user ? 'user-placeholder' : null, isEnabled: () => false,
    scheduleSync() {},
  };
  b.context.SystemAI = require('../../public/system-ai.js');
  b.context.SystemAIGateway = require('../../public/system-ai-gateway.js');
  b.context.AiSettings = require('../../public/ai-settings.js');
  b.context.SystemAIUI = require('../../public/system-ai-ui.js');
  b.context.CoachSystem = require('../../public/coach-system.js');
  if (loadByok) b.context.Byok = require('../../public/byok.js');
  b.context.Navigation = require('../../public/navigation.js');
  b.context.TranslateUI = { createTranslateController: () => ({ initialize() {}, invalidate() {}, refresh() {} }) };
  b.context.TokenUI = require('../../public/token-ui.js');
  b.context.FeedbackUI = require('../../public/feedback-ui.js');
  b.context.BackupImport = require('../../public/backup-import.js');
  b.context.PracticeRepository = require('../../public/practice-repository.js');
  b.context.ReviewUI = require('../../public/review-ui.js');
  b.context.CommunityUI = require('../../public/community-ui.js');
  b.context.CommunityAdapter = require('../../public/community-adapter.js');
  b.context.RecordingController = require('../../public/recording-controller.js');
  b.context.PracticeScriptActions = require('../../public/practice-script-actions.js');
  b.context.StorageRecovery = require('../../public/storage-recovery.js');
  b.context.UsageStats = require('../../public/usage-stats.js');
  b.balanceCalls = [];
  b.tokenCalls = [];
  b.context.fetch = (url, init) => {
    if (url.startsWith('/api/tokens/')) {
      b.tokenCalls.push({ url, init });
      return tokenFetch ? tokenFetch(url, init) : Promise.resolve(Response.json({ balance: 0, streak: 0,
        checkedIn: false, canMakeup: false, makeupCost: 200, reward: 10, exchangeRate: 0.01 }));
    }
    if (url === '/api/ai/balance') {
      b.balanceCalls.push(init);
      return balanceFetch ? balanceFetch(url, init) : Promise.resolve(Response.json({ spent: 0, credit: 1, balance: 1, exhausted: false }));
    }
    return fetch(url, init);
  };
  b.run(fs.readFileSync(path.join(publicDir, 'html-utils.js'), 'utf8'), { filename: path.join(publicDir, 'html-utils.js') });
  b.run(fs.readFileSync(path.join(publicDir, 'practice-stats.js'), 'utf8'), { filename: path.join(publicDir, 'practice-stats.js') });
  b.run(fs.readFileSync(path.join(publicDir, 'speech-metrics.js'), 'utf8'), { filename: path.join(publicDir, 'speech-metrics.js') });
  b.run(fs.readFileSync(path.join(publicDir, 'review-cards.js'), 'utf8'), { filename: path.join(publicDir, 'review-cards.js') });
  b.context.ReviewCardPresentation = require('../../public/review-card-presentation.js');
  b.context.PracticeDisplay = require('../../public/practice-display.js');
  b.context.PracticeStatsUI = require('../../public/practice-stats-ui.js');
  b.context.PracticeReport = require('../../public/practice-report.js');
  b.context.PracticeController = require('../../public/practice-controller.js');
  b.run(fs.readFileSync(path.join(publicDir, 'practice-data.js'), 'utf8'), { filename: path.join(publicDir, 'practice-data.js') });
  b.run(fs.readFileSync(path.join(publicDir, 'coach-parsing.js'), 'utf8'), { filename: path.join(publicDir, 'coach-parsing.js') });
  b.run(fs.readFileSync(path.join(publicDir, 'builtin-coach.js'), 'utf8'), { filename: path.join(publicDir, 'builtin-coach.js') });
  const source = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8');
  b.run(source, { filename: path.join(publicDir, 'app.js') });
  b.run('ensureDataSchema(); initSystemAi();');
  const run = b.run;
  b.run = (source, options) => run(`{ const saved = practiceRepository.getReadOnlySnapshot(); ${source}\n}`, options);
  b.mutate = source => run(`practiceRepository.legacy.withDraft(saved => { ${source}\n });`);
  b.setUser = value => { user = value; b.window.dispatchEvent({ type: 'tabletopics:auth' }); };
  return b;
}

module.exports = { browser, app, publicDir, Element };
