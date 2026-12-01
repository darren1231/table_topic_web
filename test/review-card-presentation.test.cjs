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
