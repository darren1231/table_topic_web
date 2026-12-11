const assert = require('node:assert/strict');
const { test } = require('node:test');
const { renderCoachReportHtml, renderHistoryDetailHtml } = require('../public/practice-report.js');

const escapeHtml = value => String(value ?? '').replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const labels = {
  english: false, improvementTitle: '改善重點', comparisonLabel: '句子優化',
  addToReview: '加入複習', before: '原句', after: '改後',
  grammarCorrect: 'Grammar correct', grammarNote: 'Grammar note',
  originalNote: '原稿說明', improvedNote: '改後說明', summary: '教練總評',
  improvements: '逐點改進', comparisons: '原句與優化句對照',
  rewritten: '改進後的完整 1–2 分鐘稿', listen: '聆聽文章', stop: '停止',
  voice: '語音', chooseVoice: '選擇朗讀語音', defaultVoice: '裝置預設語音',
  speed: '速度', chooseSpeed: '選擇朗讀速度',
  speechNote: '自然度取決於裝置已安裝的語音。', scores: '分項評分',
  scoreItem: '評分項目', original: '原稿', improved: '改進後',
  overall: '整體', structure: '結構', detail: '具體', fluency: '流暢',
  yourAnswer: '你的回答', missingTranscript: '舊紀錄沒有保存逐字稿',
  strength: '做得好的地方', improve: '改善方式', missingFeedback: '舊紀錄沒有保存這項回饋'
};

test('coach report renderer returns escaped HTML and marks already-added comparisons', () => {
  const html = renderCoachReportHtml({
    _historyId: 'h1', summary: '<script>x</script>', rewritten: 'A better answer',
    overall: 70, improvedOverall: 90,
    improvements: [{ title: '<b>Title</b>', detail: 'Safe & clear' }],
    comparisons: [{ before: '<img src=x>', after: 'Better', grammarRule: 'Rule' }],
    scoreDetails: [{ name: 'Flow', before: 70, after: 90, beforeNote: 'old', afterNote: 'new' }]
  }, { addedIds: ['h1:0'], labels, escapeHtml, finiteNumber: value => Number(value) || 0 });
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /data-review-index="0" checked/);
  assert.doesNotMatch(html, /<script>|<img src=x>/);
});

test('history detail renderer escapes saved text and keeps score fallback', () => {
  const html = renderHistoryDetailHtml({
    question: '<svg onload=x>', topic: 'Topic', date: '2026-11-10', score: 85,
    answer: 'Answer <b>', metrics: { structure: 80, detail: null, fluency: 90 }
  }, { labels, escapeHtml, finiteNumber: value => Number(value) || 0 });
  assert.match(html, /&lt;svg onload=x&gt;/);
  assert.match(html, /Answer &lt;b&gt;/);
  assert.match(html, /<b>--<\/b>/);
  assert.doesNotMatch(html, /<svg|<b>Answer/);
});

test('analysis report and history detail render safe speech metrics with a personal comparison', () => {
  const speechLabels = { title: 'Speech metrics', fillerTotal: 'Fillers', fillerDetails: 'Words',
    rate: 'Speaking rate', charactersPerMinute: 'characters/min', wordsPerMinute: 'words/min',
    comparedFewer: 'Fewer by {count}', comparedMore: 'More by {count}', sameAsAverage: 'Same as average',
    average: 'Personal average' };
  const speechInfo = { speechMetrics: { fillerTotal: 3, fillers: { um: 2, '<img>': 1 },
    rate: 120, rateUnit: 'words-per-minute' }, comparison: { fillerDifference: 2, rateAverage: 100 } };
  const report = renderCoachReportHtml({ summary: 'Summary' }, { labels, speechLabels,
    speechInfo, addedIds: [], escapeHtml });
  assert.match(report, /Fewer by 2/);
  assert.match(report, /um: 2/);
  assert.match(report, /&lt;img&gt;: 1/);
  const detail = renderHistoryDetailHtml({ question: 'Q', answer: 'A', score: 80,
    speechMetrics: speechInfo.speechMetrics }, { labels, speechLabels, escapeHtml });
  assert.match(detail, /Speech metrics/);
  assert.match(detail, /120 words\/min/);
});
test('advice text follows report order, skips empty fields and excludes the complete manuscript', () => {
  const { adviceTexts } = require('../public/practice-report.js');
  const result = { summary: '教練總評。', rewritten: 'DO NOT READ THIS',
    improvements: [{ title: '重點', detail: 'Use examples.' }, { title: ' ', detail: '' }],
    comparisons: [{ before: 'I is ready.', after: 'I am ready.', grammarIssue: '一致性',
      grammarExplanation: 'Use am.', grammarRule: '主詞搭配', grammarExample: 'I am happy.' }, {}],
    grammarCorrections: [{ original: 'He go.', corrected: 'He goes.', isCorrect: false, explanation: 'Third person.' }] };
  const before = structuredClone(result);
  assert.deepEqual(adviceTexts(result), ['教練總評', '教練總評。', '逐點改進', '重點', 'Use examples.',
    '原句與優化句對照', '原句', 'I is ready.', '改善句', 'I am ready.', '文法說明',
    '一致性', 'Use am.', '主詞搭配', 'I am happy.', '原句', 'He go.', '改善句', 'He goes.', '文法說明', 'Third person.']);
  assert.deepEqual(adviceTexts({}), []);
  assert.deepEqual(result, before);
});
test('report adds advice play and stop controls separately from the unchanged manuscript controls', () => {
  const html = renderCoachReportHtml({ summary: 'Advice.', rewritten: 'Manuscript.' }, { labels, escapeHtml });
  assert.match(html, /data-advice-play/);
  assert.match(html, /data-advice-stop disabled/);
  assert.equal((html.match(/data-speech-play/g) || []).length, 1);
});

test('spoken headings use supplied locale labels and omit headings for empty sections', () => {
  const { adviceTexts } = require('../public/practice-report.js');
  const spokenLabels = { summary: 'Overview', improvements: 'Improvements', comparisons: 'Comparison',
    before: 'Original sentence', after: 'Improved sentence', grammar: 'Grammar notes' };
  assert.deepEqual(adviceTexts({ comparisons: [{ label: 'Opening', before: 'Old.', after: 'New.' }] }, spokenLabels),
    ['Comparison', 'Opening', 'Original sentence', 'Old.', 'Improved sentence', 'New.']);
  assert.deepEqual(adviceTexts({ summary: ' ', improvements: [{}], comparisons: [{}] }, spokenLabels), []);
});
