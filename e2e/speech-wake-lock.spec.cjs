const { test, expect } = require('./fixtures.cjs');
const { prepare, complete } = require('./flows.cjs');

test('listening keeps the screen awake until playback pauses or stops', async ({ guestPage: page }, testInfo) => {
  await page.addInitScript(() => {
    const utterances = [];
    window.__speechCalls = 0;
    class FakeUtterance {
      constructor(text) { this.text = text; utterances.push(this); }
    }
    const synthesis = {
      paused: false,
      getVoices: () => [],
      speak: utterance => { synthesis.current = utterance; window.__speechCalls++; },
      pause: () => { synthesis.paused = true; },
      resume: () => { synthesis.paused = false; },
      cancel: () => { synthesis.current = null; },
      addEventListener() {},
      removeEventListener() {}
    };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synthesis });
    window.SpeechSynthesisUtterance = FakeUtterance;
    window.__wakeRequests = 0;
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
      request: async () => { window.__wakeRequests++; return { addEventListener() {}, release() {} }; }
    } });
    window.__speechUtterances = utterances;
  });
  await prepare(page);
  await complete(page);
  const play = page.locator('#coachReport [data-speech-play]');
  const stop = page.locator('#coachReport [data-speech-stop]');
  await expect(play).toBeVisible();
  await play.click();
  await expect.poll(() => page.evaluate(() => window.__speechCalls)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__wakeRequests)).toBe(1);
  await expect(page.locator('#wakeLockStatus')).toHaveText('The screen will stay on');
  await page.screenshot({ path: testInfo.outputPath('speech-wake-lock-active.png') });
  await play.click();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
  await play.click();
  await expect(page.locator('#wakeLockStatus')).toHaveText('The screen will stay on');
  await stop.click();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
});
