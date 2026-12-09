const test = require('node:test');
const assert = require('node:assert/strict');

async function checker() {
  return import('../scripts/locale-integrity.mjs');
}

test('locale integrity rejects replacement characters and repeated question marks', async () => {
  const { findLocaleIntegrityErrors } = await checker();
  const catalog = { messages: {
    'speechMetrics.title': '贅�字與語速',
    'speechMetrics.fillersTrendTitle': '???????'
  } };
  const errors = findLocaleIntegrityErrors('zh-TW', catalog);
  assert.ok(errors.some(error => error.includes('speechMetrics.title') && error.includes('U+FFFD')));
  assert.ok(errors.some(error => error.includes('speechMetrics.fillersTrendTitle') && error.includes('question marks')));
});

test('locale integrity requires native script outside explicit English and metadata exceptions', async () => {
  const { findLocaleIntegrityErrors } = await checker();
  const catalog = { meta: { code: 'zh-TW', htmlLang: 'zh-Hant' }, messages: {
    'speechMetrics.fillersTrendTitle': '???????',
    'admin.localeEn': 'English'
  } };
  const errors = findLocaleIntegrityErrors('zh-TW', catalog);
  assert.ok(errors.some(error => error.includes('speechMetrics.fillersTrendTitle') && error.includes('native script')));
  assert.ok(!errors.some(error => error.includes('admin.localeEn')));
});

test('locale integrity recognizes Japanese and Arabic scripts', async () => {
  const { findLocaleIntegrityErrors } = await checker();
  const japanese = findLocaleIntegrityErrors('ja-JP', { messages: { title: '????' } });
  const arabic = findLocaleIntegrityErrors('ar', { messages: { title: '?????' } });
  assert.ok(japanese.some(error => error.includes('title') && error.includes('native script')));
  assert.ok(arabic.some(error => error.includes('title') && error.includes('native script')));
});
