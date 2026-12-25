const { test, expect } = require('./fixtures.cjs');
const { prepare } = require('./flows.cjs');
const card = (id, extra = {}) => ({ id, status: 'active', language: 'en-US', before: `${id} old.`, after: `${id} new.`,
  createdAt: '2026-11-05T00:00:00Z', introducedAt: null, dueAt: null, ...extra });
const cards = [
  card('New'), card('Excluded', { createdAt: '2026-11-06T00:00:00Z' }),
  card('Due', { introducedAt: '2026-11-01T00:00:00Z', dueAt: '2026-11-08T00:00:00Z' }),
  card('Again', { introducedAt: '2026-11-01T00:00:00Z', dueAt: '2026-11-10T03:00:00Z', lastRating: 'again' }),
  card('日本語', { language: 'ja-JP', before: '元の文。', after: '改善文。', createdAt: '2026-11-01T00:00:00Z' }),
];
async function setup(page, autoEnd = false, seed = cards) {
  await page.addInitScript(({ auto, seed }) => {
    localStorage.setItem('tableTopicsPractice.v1', JSON.stringify({ history: [], reviewCards: seed,
      reviewEvents: [], reviewSettings: { newCardsPerDay: 1 } }));
    const state = { spoken: [], current: null, releases: 0 };
    window.__reviewSpeech = state;
    class Utterance { constructor(text) { this.text = text; } }
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => [], addEventListener() {}, removeEventListener() {},
      speak(item) { state.current = item; state.spoken.push(item.text); if (auto) setTimeout(() => item.onend?.(), 0); },
      cancel() { state.current = null; }, pause() {}, resume() {},
    } });
    window.SpeechSynthesisUtterance = Utterance;
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
      request: async () => ({ addEventListener() {}, release() { state.releases++; } }),
    } });
  }, { auto: autoEnd, seed });
  await prepare(page);
  await page.locator('#reviewNavButton').click();
  await page.locator('#reviewLanguageFilter [data-language="en-US"]').click();
}
test('card playback reads only the displayed card without rating or consuming slots', async ({ guestPage: page }) => {
  await setup(page, true);
  const before = await page.evaluate(() => practiceRepository.getSnapshot());
  await expect(page.locator('#reviewCountNew')).toHaveText('1');
  await expect(page.locator('#reviewSession #reviewPlayCardButton')).toHaveText('▶ Play this card');
  await page.locator('#reviewPlayCardButton').click();
  const expected = [
    'Original sentence', 'Again old.', 'Improved sentence', 'Again new.',
  ];
  await expect.poll(() => page.evaluate(() => window.__reviewSpeech.spoken), { timeout: 20000 }).toEqual(expected);
  await expect(page.locator('#reviewStopPlaybackButton')).toBeDisabled();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
  expect(await page.evaluate(() => practiceRepository.getSnapshot())).toEqual(before);
  await expect(page.locator('#reviewCountNew')).toHaveText('1');
  await page.locator('#revealAnswerButton').click();
  await page.locator('#reviewPlayCardButton').click();
  await expect.poll(() => page.evaluate(() => window.__reviewSpeech.spoken), { timeout: 20000 }).toEqual([...expected, ...expected]);
  await expect(page.locator('#reviewStopPlaybackButton')).toBeDisabled();
  expect(await page.evaluate(() => practiceRepository.getSnapshot())).toEqual(before);
});

test('rating stops the current card and the next playback reads the next card', async ({ guestPage: page }) => {
  await setup(page);
  await page.locator('#revealAnswerButton').click();
  await page.locator('#reviewPlayCardButton').click();
  await page.evaluate(() => { window.__staleReviewUtterance = window.__reviewSpeech.current; });
  await page.locator('#reviewSession [data-rating="good"]').click();
  await expect(page.locator('#reviewStopPlaybackButton')).toBeDisabled();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
  await page.evaluate(() => window.__staleReviewUtterance.onend());
  expect(await page.evaluate(() => window.__reviewSpeech.spoken)).toEqual(['Original sentence']);
  await expect(page.locator('#reviewSession .review-prompt')).toHaveText('Due old.');
  await page.locator('#reviewPlayCardButton').click();
  await page.evaluate(() => window.__reviewSpeech.current.onend());
  await expect.poll(() => page.evaluate(() => window.__reviewSpeech.spoken.at(-1))).toBe('Due old.');
  await page.locator('#reviewStopPlaybackButton').click();
});
test('stop, language refresh and leaving review cancel playback and keep the data unchanged', async ({ guestPage: page }, testInfo) => {
  await setup(page);
  const before = await page.evaluate(() => practiceRepository.getSnapshot());
  const play = page.locator('#reviewPlayCardButton'), stop = page.locator('#reviewStopPlaybackButton');
  await play.click();
  await expect(page.locator('#wakeLockStatus')).toHaveText('The screen will stay on');
  await page.screenshot({ path: testInfo.outputPath('review-playback.png') });
  await page.evaluate(() => { window.__staleReviewUtterance = window.__reviewSpeech.current; });
  await stop.click();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
  await page.evaluate(() => window.__staleReviewUtterance.onend());
  expect(await page.evaluate(() => window.__reviewSpeech.spoken)).toEqual(['Original sentence']);
  await play.click();
  await page.locator('#reviewLanguageFilter [data-language="ja-JP"]').click();
  await expect(stop).toBeDisabled();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
  await play.click();
  await page.locator('#reviewView [data-nav="home"]').click();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
  expect(await page.evaluate(() => practiceRepository.getSnapshot())).toEqual(before);
  expect(await page.evaluate(() => window.__reviewSpeech.releases)).toBeGreaterThanOrEqual(3);
});
test('an empty daily queue hides playback and keeps the existing empty state', async ({ guestPage: page }) => {
  await setup(page, false, []);
  await expect(page.locator('#reviewPlayCardButton')).toHaveCount(0);
  await expect(page.locator('#reviewStopPlaybackButton')).toHaveCount(0);
  await expect(page.locator('#reviewSession .review-empty')).toBeVisible();
});
