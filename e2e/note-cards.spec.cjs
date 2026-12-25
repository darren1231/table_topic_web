const { test, expect } = require('./fixtures.cjs');
const { prepare, complete } = require('./flows.cjs');

test.beforeEach(async ({ guestPage: page }) => prepare(page));

test('a pasted note enters the queue, reveals plain text, plays both sides and can be rated and edited', async ({ guestPage: page }, testInfo) => {
  // The controller captures the browser capability at initialization.
  await page.addInitScript(() => {
    window.noteSpeech = [];
    class Utterance { constructor(text) { this.text = text; } }
    window.SpeechSynthesisUtterance = Utterance;
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => [], addEventListener() {}, removeEventListener() {}, cancel() {},
      speak(item) { window.noteSpeech.push(item.text); setTimeout(() => item.onend?.(), 0); }, pause() {}, resume() {}
    } });
  });
  await page.reload();
  await page.locator('#reviewNavButton').click();
  await page.locator('#addNoteButton').click();
  await page.locator('#noteSaveButton').click();
  await expect(page.locator('#noteError')).toHaveText('Enter the front of the note.');
  const front = '正面', back = 'Point\nReason\n<img src=x onerror=alert(1)>\nExample';
  await page.locator('#noteBefore').fill(front);
  await page.locator('#noteAfter').fill(back);
  await page.locator('#noteTags').fill('structure, practice');
  await page.locator('#noteSaveButton').click();
  await expect(page.locator('#noteCardDialog')).not.toBeVisible();
  await expect(page.locator('#reviewCountNew')).toHaveText('1');
  await expect(page.locator('#reviewSession .review-prompt')).toHaveText(front);
  const before = await page.evaluate(() => practiceRepository.getSnapshot());
  expect(before.reviewCards[0]).toMatchObject({ sourceType: 'note', before: front, after: back, introducedAt: null, dueAt: null });
  await page.locator('#reviewPlayCardButton').click();
  await expect.poll(() => page.evaluate(() => window.noteSpeech.length), { timeout: 20000 }).toBeGreaterThan(3);
  await expect(page.locator('#reviewStopPlaybackButton')).toBeDisabled({ timeout: 20000 });
  const spoken = await page.evaluate(() => window.noteSpeech);
  expect(spoken[0]).toBe('Front'); expect(spoken[1]).toBe(front); expect(spoken[2]).toBe('Back');
  expect(await page.evaluate(() => practiceRepository.getSnapshot())).toEqual(before);
  await page.locator('#revealAnswerButton').click();
  await expect(page.locator('#reviewSession .review-answer p')).toHaveText(back);
  await expect(page.locator('#reviewSession .review-answer img')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('note-card.png') });
  await page.locator('#reviewSession [data-rating="good"]').click();
  await expect(page.locator('#reviewSession .review-empty')).toBeVisible();
  await page.locator('#librarySearchInput').fill('structure');
  await page.locator('#reviewLibrary [data-library-edit]').click();
  await expect(page.locator('#libraryEditBeforeLabel')).toHaveText('Front');
  await expect(page.locator('#libraryEditAfterLabel')).toHaveText('Back');
  await page.locator('#libraryEditAfter').fill('Edited\nexplanation');
  await page.locator('#libraryEditSaveButton').click();
  await expect(page.locator('#libraryEditDialog')).not.toBeVisible();
  expect(await page.evaluate(() => practiceRepository.getSnapshot().reviewCards[0].after)).toBe('Edited\nexplanation');
  await page.reload();
  expect(await page.evaluate(() => practiceRepository.getSnapshot().reviewCards[0].sourceType)).toBe('note');
});

test('analysis reflection entry prefills its saved question, topic and language', async ({ guestPage: page }) => {
  await complete(page);
  const entry = await page.evaluate(() => practiceRepository.getSnapshot().history[0]);
  await page.locator('#coachReport [data-note-card]').click();
  await expect(page.locator('#noteTopic')).toHaveValue(entry.topic);
  await expect(page.locator('#noteQuestion')).toHaveValue(entry.question);
  await expect(page.locator('#noteBefore')).toHaveValue(entry.question);
  await expect(page.locator('#noteLanguage')).toHaveValue(entry.language);
  await page.locator('#noteAfter').fill('I learned to explain one concrete example.');
  await page.locator('#noteSaveButton').click();
  expect(await page.evaluate(() => practiceRepository.getSnapshot().reviewCards[0].sourceType)).toBe('note');
});

test('note controls and guide are translated in all four languages', async ({ guestPage: page }) => {
  await page.locator('#reviewNavButton').click();
  for (const [locale, add, front, back] of [
    ['zh-TW', '＋ 新增筆記', '正面', '背面'], ['en-US', '+ Add note', 'Front', 'Back'],
    ['ja-JP', '＋ ノートを追加', '表面', '裏面'], ['ar', '＋ إضافة ملاحظة', 'الوجه الأمامي', 'الوجه الخلفي']
  ]) {
    await page.locator('#languageSelect').selectOption(locale);
    await expect(page.locator('#addNoteButton')).toHaveText(add);
    await expect(page.locator('#guide-section-7')).toContainText(add);
    await page.locator('#addNoteButton').click();
    await expect(page.locator('#noteCardDialog [data-i18n="notes.front"]')).toHaveText(front);
    await expect(page.locator('#noteCardDialog [data-i18n="notes.back"]')).toHaveText(back);
    await page.locator('#noteCancelButton').click();
  }
});
