const assert = require('node:assert/strict');
const { test } = require('node:test');
const presentation = require('../public/review-card-presentation.js');

const labels = { 'zh-TW': '中文', 'en-US': 'English', 'ja-JP': '日本語', ar: 'العربية' };

test('language labels cover all supported languages and retain unknown legacy values', () => {
  for (const [code, label] of Object.entries(labels)) assert.equal(presentation.languageLabel(code, labels), label);
  assert.equal(presentation.languageLabel('legacy-xx', labels), 'legacy-xx');
});

test('editor options include four languages and preserve unknown values safely', () => {
  const html = presentation.languageOptions('legacy-<xx>', labels);
  for (const label of Object.values(labels)) assert.ok(html.includes(label));
  assert.match(html, /value="legacy-&lt;xx&gt;" selected/);
  assert.equal(html.includes('value="" selected'), false);
});

test('translation presentation escapes source notes and marks the target and style', () => {
  const card = { sourceType: 'translation', language: 'ja-JP', translationStyle: 'formal',
    translationNote: '<img src=x onerror=alert(1)>', explanationLanguage: 'zh-TW' };
  const labelsForCard = {
    languageLabel: code => labels[code] || code,
    styleLabel: style => style === 'formal' ? '正式' : style,
    noteLabel: '翻譯說明',
  };
  const meta = presentation.translationMetaHtml(card, labelsForCard);
  const note = presentation.translationNoteHtml(card, labelsForCard);
  assert.match(meta, /日本語/);
  assert.match(meta, /正式/);
  assert.match(note, /翻譯說明/);
  assert.match(note, /&lt;img/);
  assert.equal(note.includes('<img'), false);
});
test('review speech preserves the filtered daily queue order, skips empty fields and never changes cards', () => {
  const { buildReviewQueue } = require('../public/review-cards.js');
  const now = Date.parse('2026-12-25T04:00:00Z');
  const card = (id, extra) => ({ id, status: 'active', language: 'en-US', before: `${id} old`, after: `${id} new`,
    introducedAt: '2026-12-01T00:00:00Z', dueAt: '2026-12-24T00:00:00Z', ...extra });
  const cards = [card('new', { introducedAt: null, dueAt: null, createdAt: '2026-12-20T00:00:00Z' }),
    card('due', {}), card('again', { lastRating: 'again', grammarExplanation: 'Rule.' }),
    card('ja', { language: 'ja-JP' }), card('future', { dueAt: '2026-12-26T00:00:00Z' })];
  const before = structuredClone(cards);
  const queue = buildReviewQueue(cards, { now, newCardsPerDay: 1, language: 'en-US' });
  const queueBefore = structuredClone(queue);
  const spokenLabels = { card: 'Card {number}', before: 'Original', after: 'Improved', grammar: 'Grammar' };
  assert.deepEqual(presentation.reviewSpeechTexts(queue, spokenLabels), [
    'Card 1', 'Original', 'again old', 'Improved', 'again new', 'Grammar', 'Rule.',
    'Card 2', 'Original', 'due old', 'Improved', 'due new',
    'Card 3', 'Original', 'new old', 'Improved', 'new new',
  ]);
  assert.deepEqual(presentation.reviewSpeechTexts([{ before: ' ', after: 'Only answer', grammarRule: '' }], spokenLabels),
    ['Card 1', 'Improved', 'Only answer']);
  assert.deepEqual(presentation.reviewSpeechTexts([], spokenLabels), []);
  assert.deepEqual(cards, before);
  assert.deepEqual(queue, queueBefore);
});
