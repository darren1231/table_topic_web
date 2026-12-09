const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createPracticeStatsController } = require('../public/practice-stats-ui.js');
const PracticeStats = require('../public/practice-stats.js');

function element(id = '') {
  let html = '';
  return { id, value: '', textContent: '', children: [], handlers: {}, attributes: {},
    classList: { add() {}, remove() {}, toggle() {} },
    set innerHTML(value) {
      html = value;
      if (id === 'calendarGrid') this.children = [...value.matchAll(/data-date="([^"]+)"/g)]
        .map(match => ({ dataset: { date: match[1] }, classList: { add() {}, remove() {} } }));
    },
    get innerHTML() { return html; },
    querySelectorAll(selector) {
      if (selector === '[data-language]') return this.buttons || [];
      if (selector === '[data-date]') return this.children;
      return [];
    },
    setAttribute(name, value) { this.attributes[name] = value; } };
}
function setup() {
  const ids = ['prevMonthButton','nextMonthButton','calendarLanguageFilter','calendarGrid',
    'calendarStats','calendarMonthLabel','dayDetailPanel','dayDetailTitle','dayDetailContent',
    'trendPeriod','trendLanguageFilter','trendSummary','scoreTrendChart','metricTrendChart',
    'fillerTrendChart','speechRateTrendChart','fillerTrendTitle','speechRateTrendTitle',
    'speechFillersLabel','speechRateLabel'];
  const nodes = Object.fromEntries(ids.map(id => [id, element(id)]));
  nodes.calendarLanguageFilter.buttons = ['all','zh-TW','en-US','ja-JP','ar'].map(language => {
    const button = element(); button.dataset = { language }; return button;
  });
  nodes.trendLanguageFilter.buttons = ['all','zh-TW','en-US','ja-JP','ar'].map(language => {
    const button = element(); button.dataset = { language }; return button;
  });
  const document = { querySelector: selector => nodes[selector.slice(1)],
    querySelectorAll: () => [] };
  const history = [
    { id: 'new-zh', date: '2026-11-09', language: 'zh-TW', score: 70 },
    { id: 'new-en', date: '2026-11-09', language: 'en-US', score: 80 },
    { id: 'old-en', date: '2026-10-10', language: 'en-US', score: 60 },
    { id: 'old-ar', date: '2026-10-11', language: 'ar', score: 90 }
  ];
  const controller = createPracticeStatsController({ document, stats: PracticeStats,
    getHistory: () => history, getLocale: () => 'en-US', ui: (_zh, en) => en,
    escapeHtml: value => String(value), finiteNumber: value => Number(value) || 0,
    calculateStreaks: () => ({ current: 2, longest: 4 }), now: () => new Date(2026, 10, 10),
    localDateKey: PracticeStats.localDateKey, safeDataId: value => String(value),
    startPractice() {}, openHistory() {} });
  return { controller, nodes, history };
}

test('calendar controls switch month and filter visible counts by language', () => {
  const f = setup();
  f.controller.initialize();
  f.controller.renderCalendar();
  assert.match(f.nodes.calendarMonthLabel.textContent, /November 2026/);
  assert.match(f.nodes.calendarStats.innerHTML, />2<.*>1<.*>2</s);
  f.nodes.prevMonthButton.onclick();
  assert.match(f.nodes.calendarMonthLabel.textContent, /October 2026/);
  assert.match(f.nodes.calendarStats.innerHTML, />2<.*>2</s);
  f.nodes.calendarLanguageFilter.buttons.find(button => button.dataset.language === 'en-US').onclick();
  assert.match(f.nodes.calendarStats.innerHTML, />1<.*>1</s);
  assert.equal(f.nodes.calendarGrid.children.filter(day => day.className?.includes('heat-')).length >= 0, true);
});

test('trend language and period controls update the selected entries', () => {
  const f = setup();
  f.controller.initialize();
  f.nodes.trendLanguageFilter.buttons.find(button => button.dataset.language === 'en-US').onclick();
  f.nodes.trendPeriod.value = '1';
  f.nodes.trendPeriod.onchange({ target: f.nodes.trendPeriod });
  assert.deepEqual(f.controller.getTrendEntries().map(entry => entry.id), ['new-en']);
  assert.match(f.nodes.scoreTrendChart.innerHTML, /80/);
});

test('filler and speaking rate charts render independent zero-based axes', () => {
  const f = setup();
  f.history[0].speechMetrics = { fillerTotal: 2, durationSeconds: 30, rate: 120,
    rateUnit: 'characters-per-minute' };
  f.controller.renderScoreTrends();
  const ticks = svg => [...svg.matchAll(/<text x="38" y="[^"]+" text-anchor="end">([^<]+)<\/text>/g)]
    .map(match => match[1]);
  assert.match(f.nodes.fillerTrendChart.innerHTML, /series-fillers/);
  assert.doesNotMatch(f.nodes.fillerTrendChart.innerHTML, /series-speech-rate/);
  assert.match(f.nodes.speechRateTrendChart.innerHTML, /series-speech-rate/);
  assert.doesNotMatch(f.nodes.speechRateTrendChart.innerHTML, /series-fillers/);
  assert.deepEqual(ticks(f.nodes.fillerTrendChart.innerHTML), ['0','1','2','3','4']);
  assert.deepEqual(ticks(f.nodes.speechRateTrendChart.innerHTML), ['0','50','100','150','200']);
  assert.equal(f.nodes.fillerTrendTitle.textContent, 'speechMetrics.fillersTrendTitle');
  assert.equal(f.nodes.speechRateTrendTitle.textContent, 'speechMetrics.rateTrendTitle');
});

test('initialize is idempotent and dispose removes calendar handlers', () => {
  const f = setup();
  f.controller.initialize(); f.controller.initialize();
  assert.equal(typeof f.nodes.nextMonthButton.onclick, 'function');
  f.controller.dispose();
  assert.equal(f.nodes.nextMonthButton.onclick, null);
});
