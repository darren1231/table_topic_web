const { test, expect } = require('./fixtures.cjs');
const { answer, prepare, generate, complete } = require('./flows.cjs');

async function stubSpeech(page, autoEnd = false) {
  await page.addInitScript(auto => {
    const state = { spoken: [], current: null, releases: 0 };
    window.__adviceSpeech = state;
    class Utterance { constructor(text) { this.text = text; } }
    const synthesis = {
      paused: false, getVoices: () => [], addEventListener() {}, removeEventListener() {},
      speak(utterance) {
        state.current = utterance;
        state.spoken.push({ text: utterance.text, language: utterance.lang, rate: utterance.rate, startedAt: performance.now() });
        if (auto) setTimeout(() => utterance.onend?.(), 0);
      },
      cancel() { state.current = null; }, pause() { this.paused = true; }, resume() { this.paused = false; },
    };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synthesis });
    window.SpeechSynthesisUtterance = Utterance;
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
      request: async () => ({ addEventListener() {}, release() { state.releases++; } }),
    } });
  }, autoEnd);
}
const report = { overall: 85, structure: 80, detail: 80, fluency: 80,
  strength: 'Clear.', improve: 'Examples.', summary: '總評 Summary.',
  improvements: [{ title: '重點', detail: 'Try examples.' }],
  comparisons: [{ before: 'I is ready.', after: 'I am ready.', grammarIssue: '一致性',
    grammarExplanation: 'Use am.', grammarRule: '主詞搭配', grammarExample: 'I am happy.' }],
  rewritten: 'Manuscript stays separate.' };
const response = value => ({ text: JSON.stringify(value), usage: { inputTokens: 10, outputTokens: 10 },
  cost: .01, balance: { spent: .01, credit: 1, balance: .99, exhausted: false } });

test('all advice speaks in report order with actual mixed languages, excluding the manuscript', async ({ signedInPage: page, sandbox }) => {
  await stubSpeech(page, true);
  await prepare(page);
  sandbox.handleApi('respond', request => ({ body: response(JSON.parse(request.postData()).kind === 'questions'
    ? ['Why practice?', 'How to improve?'] : report) }));
  await generate(page);
  await page.locator('#transcript').fill(answer);
  await page.locator('#analyzeButton').click();
  await expect(page.locator('#coachReport [data-advice-play]')).toHaveText('▶ Play all advice');
  await page.locator('#coachReport [data-advice-play]').click();
  const expected = [
    ['Coach overview', 'en-US'], ['總評', 'zh-TW'], ['Summary.', 'en-US'],
    ['Step-by-step improvements', 'en-US'], ['重點', 'zh-TW'], ['Try examples.', 'en-US'],
    ['Before and after', 'en-US'], ['Original sentence', 'en-US'], ['I is ready.', 'en-US'],
    ['Improved sentence', 'en-US'], ['I am ready.', 'en-US'], ['Grammar notes', 'en-US'],
    ['一致性', 'zh-TW'], ['Use am.', 'en-US'],
    ['主詞搭配', 'zh-TW'], ['I am happy.', 'en-US'],
  ];
  await expect.poll(() => page.evaluate(() => window.__adviceSpeech.spoken.map(item => [item.text, item.language])),
    { timeout: 20000 }).toEqual(expected);
  const times = await page.evaluate(() => window.__adviceSpeech.spoken.map(item => item.startedAt));
  expect(times[1] - times[0]).toBeGreaterThanOrEqual(500);
  expect(times[8] - times[7]).toBeGreaterThanOrEqual(500);
  expect(times[10] - times[9]).toBeGreaterThanOrEqual(500);
  await expect(page.locator('#coachReport [data-advice-stop]')).toBeDisabled();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
});

test('advice stop, manuscript replacement and navigation release the shared lease', async ({ guestPage: page }, testInfo) => {
  await stubSpeech(page);
  await prepare(page);
  await complete(page);
  const play = page.locator('#coachReport [data-advice-play]');
  const stop = page.locator('#coachReport [data-advice-stop]');
  await play.click();
  await expect(page.locator('#wakeLockStatus')).toHaveText('The screen will stay on');
  await page.screenshot({ path: testInfo.outputPath('advice-playback.png') });
  await stop.click();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
  await play.click();
  await page.locator('#coachReport [data-speech-play]').click();
  await expect(stop).toBeDisabled();
  await expect(page.locator('#coachReport [data-speech-stop]')).toBeEnabled();
  await play.click();
  await expect(page.locator('#coachReport [data-speech-stop]')).toBeDisabled();
  await page.locator('#reviewNavButton').click();
  await expect(page.locator('#wakeLockStatus')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__adviceSpeech.releases)).toBeGreaterThanOrEqual(4);
});
