const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('./fixtures.cjs');

const variants = [
  { style: 'formal', text: '明日までにご確認いただけますでしょうか。', note: '丁寧な依頼に適しています。' },
  { style: 'conversational', text: '明日までに確認してもらえる？', note: '自然な会話で使えます。' },
  { style: 'concise', text: '明日までに確認してください。', note: '短く伝える表現です。' },
];

function response(targetLanguage = 'ja-JP') {
  return { translation: { version: 1, targetLanguage, variants }, usage: { inputTokens: 20, outputTokens: 30 },
    cost: 0.002, balance: { spent: 0.002, credit: 1, balance: 0.998, exhausted: false }, checkIn: null };
}

async function capture(page, testInfo, name) {
  if (testInfo.project.name !== 'chromium') return;
  const directory = path.join(process.cwd(), 'test-results', 'pr6');
  fs.mkdirSync(directory, { recursive: true });
  await page.screenshot({ path: path.join(directory, `${name}.png`), fullPage: true });
}

test('home translation entry saves a Japanese card that can be reviewed and flipped', async ({ signedInPage: page, sandbox }, testInfo) => {
  await capture(page, testInfo, 'home');
  await page.locator('#translateEntry').click();
  await expect(page.locator('#translateView')).toBeVisible();
  await expect(page).toHaveURL(/#translate$/);
  await page.locator('#translateText').fill('明日までに確認してください。');
  await page.locator('#translateTarget').selectOption('ja-JP');
  let sent;
  sandbox.handleApi('respond', request => {
    sent = JSON.parse(request.postData());
    return { body: response('ja-JP') };
  });
  await page.locator('#translateButton').click();
  await expect(page.locator('.translation-result-card')).toHaveCount(3);
  expect(sent).toMatchObject({ kind: 'translation', targetLanguage: 'ja-JP', explanationLocale: 'zh-TW' });
  await expect(page.locator('#translateResults')).toContainText('正式');
  await expect(page.locator('#translateResults')).toContainText(variants[0].text);
  await capture(page, testInfo, 'translation-results');
  await page.locator('#translateResults [data-segment-style="formal"]').check();
  await expect(page.locator('#translateResults [data-segment-style="formal"]')).toBeChecked();
  const saved = await page.evaluate(() => practiceRepository.getSnapshot());
  expect(saved.reviewCards).toHaveLength(1);
  expect(saved.reviewCards[0]).toMatchObject({ sourceType: 'translation', language: 'ja-JP',
    translationStyle: 'formal', translationNote: variants[0].note });
  expect(saved.apiUsage[0]).toMatchObject({ kind: 'translation', estimatedCost: 0.002 });
  await page.locator('#reviewNavButton').click();
  await expect(page.locator('#reviewSession')).toContainText('日本語');
  await expect(page.locator('#reviewSession .review-prompt')).toHaveText('明日までに確認してください。');
  await expect(page.locator('#reviewSession .review-answer')).toHaveCount(0);
  await expect(page.locator('#reviewLibrary .translation-source-badge')).toHaveText('翻譯');
  await expect(page.locator('#reviewLibrary .language-count')).toContainText('日本語');
  await page.locator('#revealAnswerButton').click();
  await expect(page.locator('#reviewSession .review-answer')).toContainText(variants[0].text);
  await expect(page.locator('#reviewSession')).toContainText(variants[0].note);
  await expect(page.locator('#reviewSession')).toContainText('正式');
  await capture(page, testInfo, 'review-card');
});

test('direct translation route opens and unauthenticated users keep their sentence and can sign in', async ({ guestPage: page, sandbox }) => {
  await page.goto('/#translate');
  await expect(page.locator('#translateView')).toBeVisible();
  await page.locator('#translateText').fill('Keep this sentence');
  await page.locator('#translateButton').click();
  await expect(page.locator('#translateStatus')).toContainText('請登入後使用翻譯');
  await expect(page.locator('#translateText')).toHaveValue('Keep this sentence');
  await expect(page.locator('#translateSignIn')).toBeVisible();
  expect(sandbox.calls.filter(call => call.path === '/api/ai/respond')).toHaveLength(0);
  await page.locator('#translateSignIn').click();
  await expect(page.locator('#accountDialog')).toBeVisible();
});

test('translation 402 shows the token exchange action without falling back to built-in feedback', async ({ signedInPage: page, sandbox }) => {
  await page.locator('#translateEntry').click();
  await page.locator('#translateText').fill('Please translate this');
  sandbox.mockApi('respond', { error: 'credit_exhausted' }, 402);
  sandbox.allowConsoleError(/^Failed to load resource:.*(?:402|Payment Required)/);
  await page.locator('#translateButton').click();
  await expect(page.locator('#translateStatus')).toContainText('AI 額度已用完');
  await expect(page.locator('#translateCredits')).toBeVisible();
  await expect(page.locator('#feedbackPanel')).not.toBeVisible();
  await page.locator('#translateCredits').click();
  await expect(page.locator('#tokenDialog')).toBeVisible();
});

test('editing an unknown legacy card language preserves its value', async ({ signedInPage: page }) => {
  await page.evaluate(() => practiceRepository.addReviewCard({ id: 'legacy-language-card', sourceType: 'translation',
    language: 'fr-CA', topic: 'Legacy', question: 'Old card', label: 'formal', before: 'Before', after: 'After',
    translationStyle: 'formal', translationNote: 'Old note', explanationLanguage: 'en-US', status: 'active',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), dueAt: new Date().toISOString(),
    intervalDays: 0, easeFactor: 2.3, repetitions: 0, lapses: 0, lastRating: null, lastReviewedAt: null, tags: [] }));
  await page.locator('#reviewNavButton').click();
  await page.locator('[data-library-edit="legacy-language-card"]').click();
  await expect(page.locator('#libraryEditLanguage')).toHaveValue('fr-CA');
  await page.locator('#libraryEditSaveButton').click();
  const saved = await page.evaluate(() => practiceRepository.getSnapshot());
  expect(saved.reviewCards[0].language).toBe('fr-CA');
});
test('every translation can be listened to, stopped and copied independently', async ({ signedInPage: page, sandbox }) => {
  await page.addInitScript(() => {
    window.translationPlayed = []; window.translationCopied = [];
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      speak: utterance => window.translationPlayed.push([utterance.text, utterance.lang]),
      cancel() {}, getVoices: () => [], addEventListener() {}, removeEventListener() {}, resume() {},
    } });
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async text => window.translationCopied.push(text) } });
  });
  await page.reload();
  sandbox.handleApi('respond', () => ({ body: response() }));
  await page.locator('#translateEntry').click();
  await page.locator('#translateText').fill('Please check tomorrow');
  await page.locator('#translateTarget').selectOption('ja-JP');
  await page.locator('#translateButton').click();
  for (const variant of variants) {
    const card = page.locator(`[data-translation-style="${variant.style}"]`);
    await card.locator('[data-listen-style]').click();
    await expect(card.locator('[data-listen-style]')).toContainText('停止');
    await card.locator('[data-listen-style]').click();
    await card.locator('[data-copy-style]').click();
    await expect(card).toContainText('已複製');
  }
  expect(await page.evaluate(() => window.translationPlayed)).toEqual(variants.map(v => [v.text, 'ja-JP']));
  expect(await page.evaluate(() => window.translationCopied)).toEqual(variants.map(v => v.text));
});

test('selecting two semantic segments adds two new cards and persists selection after reload', async ({ signedInPage: page, sandbox }) => {
  const translation = response('en-US');
  translation.translation.variants = [
    { style: 'formal', text: 'Please wait. Thank you.', note: 'Polite.', segments: [
      { source: '請稍候。', target: 'Please wait.' }, { source: '謝謝。', target: 'Thank you.' }] },
    { style: 'conversational', text: 'Hang on. Thanks.', note: 'Casual.', segments: [
      { source: '請稍候。', target: 'Hang on.' }, { source: '謝謝。', target: 'Thanks.' }] },
    { style: 'concise', text: 'Wait, thanks.', note: 'Brief.', segments: [
      { source: '請稍候。謝謝。', target: 'Wait, thanks.' }] },
  ];
  sandbox.handleApi('respond', () => ({ body: translation }));
  await page.locator('#translateEntry').click();
  await page.locator('#translateText').fill('請稍候。謝謝。');
  await page.locator('#translateTarget').selectOption('en-US');
  await page.locator('#translateButton').click();
  const boxes = page.locator('[data-segment-style="formal"]');
  await expect(boxes).toHaveCount(2);
  await expect(boxes.nth(0)).not.toBeChecked(); await expect(boxes.nth(1)).not.toBeChecked();
  await boxes.nth(0).check(); await boxes.nth(1).check();
  await page.reload();
  await page.locator('#translateText').fill('請稍候。謝謝。');
  await page.locator('#translateButton').click();
  await expect(boxes.nth(0)).toBeChecked(); await expect(boxes.nth(1)).toBeChecked();
  const saved = await page.evaluate(() => practiceRepository.getSnapshot());
  expect(saved.reviewCards).toHaveLength(2);
  expect(saved.reviewCards.map(c => [c.before, c.after, c.introducedAt, c.dueAt])).toEqual([
    ['請稍候。', 'Please wait.', null, null], ['謝謝。', 'Thank you.', null, null],
  ]);
  await page.locator('#reviewNavButton').click();
  await expect(page.locator('#reviewCountNew')).toHaveText('2');
});
