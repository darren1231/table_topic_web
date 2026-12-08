const { test, expect } = require('./fixtures.cjs');
const { prepare, openMenu } = require('./flows.cjs');

test.skip(({ browserName }) => browserName !== 'chromium', 'WebKit iPhone has no fake microphone; real iPhone capture and background suspension need device testing.');

async function recordingWorkspace(page) {
  await prepare(page);
  await openMenu(page, 'openAiSettingsButton');
  await page.locator('#smartCorrectionInput').uncheck();
  await page.locator('#transcriptionModeSelect').selectOption('api');
  await page.locator('#saveProjectButton').click();
  await page.locator('[data-practice-flow="manuscript"]').click();
  await expect(page.locator('#transcriptionModeQuick')).toHaveValue('api');
}

function transcription(text, spent = 0.01) {
  return { text, usage: { audioSeconds: 2, inputTokens: 0, outputTokens: 0 }, cost: 0.01,
    balance: { spent, credit: 1, balance: 1 - spent, exhausted: false } };
}
async function apiTranscriptionWorkspace(page, correction = true) {
  await prepare(page);
  await openMenu(page, 'openAiSettingsButton');
  const setting = page.locator('#smartCorrectionInput');
  if (correction) await setting.check();
  else await setting.uncheck();
  await page.locator('#transcriptionModeSelect').selectOption('api');
  await page.locator('#saveProjectButton').click();
  await page.locator('[data-practice-flow="manuscript"]').click();
  await expect(page.locator('#transcriptionModeQuick')).toHaveValue('api');
  await expect(page.locator('#smartCorrectionQuickControl')).toBeVisible();
  if (correction) await expect(page.locator('#smartCorrectionQuick')).toBeChecked();
  else await expect(page.locator('#smartCorrectionQuick')).not.toBeChecked();
}
function aiResponse(value, spent = 0.1) {
  return { text: JSON.stringify(value), usage: { inputTokens: 100, outputTokens: 50 }, cost: 0.05,
    balance: { spent, credit: 1, balance: 1 - spent, exhausted: false } };
}

test('quick polish setting syncs with AI settings, persists and hides in browser mode', async ({
  signedInPage: page
}, testInfo) => {
  await apiTranscriptionWorkspace(page);
  const quick = page.locator('#smartCorrectionQuick');
  await expect(quick).toBeChecked();
  await page.locator('#toast').evaluate(element => element.style.setProperty('display', 'none', 'important'));
  await page.screenshot({ path: testInfo.outputPath('smart-correction-quick-toggle.png'), fullPage: true });
  await page.locator('#toast').evaluate(element => element.style.removeProperty('display'));
  await quick.uncheck();
  await openMenu(page, 'openAiSettingsButton');
  await expect(page.locator('#smartCorrectionInput')).not.toBeChecked();
  await page.locator('#saveProjectButton').click();
  await page.reload();
  await page.goto('/');
  await page.locator('[data-practice-flow="manuscript"]').click();
  await expect(page.locator('#transcriptionModeQuick')).toHaveValue('api');
  await expect(page.locator('#smartCorrectionQuickControl')).toBeVisible();
  await expect(page.locator('#smartCorrectionQuick')).not.toBeChecked();
  await page.locator('#transcriptionModeQuick').selectOption('browser');
  await expect(page.locator('#smartCorrectionQuickControl')).toBeHidden();
});

test('quick polish toggle skips or performs the existing polish request', async ({
  signedInPage: page, sandbox
}) => {
  await apiTranscriptionWorkspace(page, false);
  const transcribed = 'Um, um, our garden brings neighbors together.';
  const kinds = [];
  sandbox.handleApi('transcribe', () => ({ body: transcription(transcribed), status: 200 }));
  sandbox.handleApi('respond', request => {
    const kind = request.postDataJSON().kind;
    kinds.push(kind);
    return { body: kind === 'polish'
      ? { text: 'Our garden connects neighbors.', usage: { inputTokens: 10, outputTokens: 5 },
        cost: 0.01, balance: { spent: 0.02, credit: 1, balance: 0.98, exhausted: false } }
      : { text: JSON.stringify({ overall: 82, structure: 80, detail: 82, fluency: 84,
        strength: 'Clear', improve: 'Add detail', summary: 'Good.', rewritten: 'Good.',
        comparisons: [], improvements: [], scoreDetails: [] }), usage: { inputTokens: 10,
        outputTokens: 5 }, cost: 0.01, balance: { spent: 0.03, credit: 1,
        balance: 0.97, exhausted: false } }, status: 200 };
  });
  await page.locator('#resumeRecordButton').click();
  await expect(page.locator('#recordVisual')).toHaveClass(/recording/);
  await page.locator('#pauseRecordButton').click();
  await expect(page.locator('#transcript')).toHaveValue(transcribed);
  expect(kinds).toEqual([]);
  await page.locator('#manuscriptTitleInput').fill('Community garden');
  await page.locator('#analyzeButton').click();
  await expect(page.locator('#coachReport .speech-metrics')).toContainText('um: 2');
  expect(kinds).toEqual(['analysis']);
});

test('enabled quick polish continues to clean the transcript', async ({
  signedInPage: page, sandbox
}) => {
  await apiTranscriptionWorkspace(page, true);
  const kinds = [];
  sandbox.handleApi('transcribe', () => ({ body: transcription(
    'Um, um, our garden brings neighbors together.'), status: 200 }));
  sandbox.handleApi('respond', request => {
    kinds.push(request.postDataJSON().kind);
    return { body: { text: 'Our garden connects all the neighbors in our community.',
      usage: { inputTokens: 10, outputTokens: 5 }, cost: 0.01,
      balance: { spent: 0.02, credit: 1, balance: 0.98, exhausted: false } }, status: 200 };
  });
  await page.locator('#resumeRecordButton').click();
  await expect(page.locator('#recordVisual')).toHaveClass(/recording/);
  await page.locator('#pauseRecordButton').click();
  await expect(page.locator('#transcript')).toHaveValue(
    'Our garden connects all the neighbors in our community.');
  expect(kinds).toEqual(['polish']);
});

async function visibility(page, state) {
  // Browser lifecycle boundary only: real MediaRecorder, streams, app listeners
  // and transcription queue remain untouched.
  await page.evaluate(value => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

test('recording button labels match each interface language and capture state', async ({
  signedInPage: page, sandbox
}, testInfo) => {
  await recordingWorkspace(page);
  sandbox.handleApi('transcribe', () => ({ body: transcription('Test speech.'), status: 200 }));
  const labels = {
    'zh-TW': ['開始錄音', '錄音中…', '繼續錄音'],
    'en-US': ['Start recording', 'Recording…', 'Continue recording'],
    'ja-JP': ['録音を開始', '録音中…', '録音を続ける'],
    ar: ['بدء التسجيل', 'جارٍ التسجيل…', 'متابعة التسجيل']
  };
  for (const [locale, [start, active, resume]] of Object.entries(labels)) {
    await page.locator('#languageSelect').selectOption(locale);
    const label = page.locator('#resumeRecordLabel');
    await expect(label).toHaveText(start);
    await page.locator('#resumeRecordButton').click();
    await expect(label).toHaveText(active);
    await page.locator('#pauseRecordButton').click();
    await expect(label).toHaveText(resume);
    await page.locator('#restartRecordButton').click();
    await expect(label).toHaveText(start);
  }
  await page.locator('#languageSelect').selectOption('zh-TW');
  await page.screenshot({ path: testInfo.outputPath('recording-button-labels.png'), fullPage: true });
});

test('real recorded audio is uploaded on pause and its transcript appears in the answer', async ({ signedInPage: page, sandbox }) => {
  await recordingWorkspace(page);
  sandbox.handleApi('transcribe', request => {
    expect(request.method()).toBe('POST');
    expect(request.headers()['content-type']).toContain('multipart/form-data; boundary=');
    const body = request.postDataBuffer();
    expect(body.length).toBeGreaterThan(100);
    expect(body.toString()).toContain('name="file"');
    expect(body.toString()).toContain('name="kind"');
    expect(body.toString()).toContain('transcription');
    return { body: transcription('Our garden brings neighbors together.'), status: 200 };
  });
  await page.locator('#resumeRecordButton').click();
  await expect(page.locator('#recordVisual')).toHaveClass(/recording/);
  await expect(page.locator('#timer')).not.toHaveText('00:00');
  await page.locator('#pauseRecordButton').click();
  await expect(page.locator('#transcript')).toHaveValue('Our garden brings neighbors together.');
  await expect(page.locator('#resumeRecordButton')).toBeEnabled();
  expect(sandbox.calls.filter(call => call.path === '/api/ai/transcribe')).toHaveLength(1);
  expect(sandbox.calls.filter(call => call.path === '/api/ai/respond')).toHaveLength(0);
});

test('mocked transcription metrics appear in the report, history and trend chart', async ({
  signedInPage: page, sandbox
}, testInfo) => {
  await recordingWorkspace(page);
  await page.locator('#manuscriptTitleInput').fill('Community garden');
  sandbox.handleApi('transcribe', () => ({ body: transcription(
    'Um, um, our garden brings neighbors together.', 0.02), status: 200 }));
  sandbox.handleApi('respond', () => ({ status: 200, body: aiResponse({
    overall: 85, structure: 86, detail: 84, fluency: 85,
    strength: 'Clear example', improve: 'Add a closing', summary: 'A clear speech.',
    rewritten: 'Our garden connects neighbors.', improvements: [], comparisons: [],
    scoreDetails: []
  }, 0.1) }));
  await page.evaluate(() => {
    const nativeSet = window.setInterval.bind(window), nativeClear = window.clearInterval.bind(window);
    window.__speechTicks = [];
    window.setInterval = (callback, delay, ...args) => {
      if (delay === 1000) { window.__speechTicks.push(callback); return -1; }
      return nativeSet(callback, delay, ...args);
    };
    window.clearInterval = id => { if (id !== -1) nativeClear(id); };
  });
  await page.locator('#resumeRecordButton').click();
  await expect(page.locator('#recordVisual')).toHaveClass(/recording/);
  await page.evaluate(() => window.__speechTicks[0] && Array.from({ length: 11 }, window.__speechTicks[0]));
  await page.locator('#pauseRecordButton').click();
  await expect(page.locator('#transcript')).toHaveValue('Um, um, our garden brings neighbors together.');
  await page.locator('#analyzeButton').click();
  await expect(page.locator('#coachReport .speech-metrics')).toContainText('Filler count: 2');
  await expect(page.locator('#coachReport .speech-metrics')).toContainText('um: 2');
  await expect(page.locator('#coachReport .speech-metrics')).toContainText('words/min');
  expect(sandbox.calls.filter(call => call.path === '/api/ai/transcribe')).toHaveLength(1);
  expect(sandbox.calls.filter(call => call.path === '/api/ai/respond')).toHaveLength(1);
  await page.locator('#toast').evaluate(element => element.classList.remove('show'));
  await page.screenshot({ path: testInfo.outputPath('speech-metrics-report.png'), fullPage: true });
  await page.locator('#settingsButton').click();
  await page.locator('#scoreTrendsButton').click();
  await expect(page.locator('#fillerTrendChart .series-fillers')).toBeVisible();
  await expect(page.locator('#speechRateTrendChart .series-speech-rate')).toBeVisible();
  await expect(page.locator('#fillerTrendChart .chart-grid text').first()).toHaveText('0');
  await expect(page.locator('#speechRateTrendChart .chart-grid text').first()).toHaveText('0');
  await page.screenshot({ path: testInfo.outputPath('speech-metrics-trends.png'), fullPage: true });
  await page.goto('/#practice');
  await expect(page.locator('#historyList .history-item')).toHaveCount(1);
  await page.locator('#historyList .history-item').click();
  await expect(page.locator('#historyCoachReport .speech-metrics')).toContainText('um: 2');
});

test('trend chart titles are translated in the Traditional Chinese interface', async ({
  signedInPage: page
}) => {
  await prepare(page);
  await page.locator('#languageSelect').selectOption('zh-TW');
  await page.locator('#settingsButton').click();
  await page.locator('#scoreTrendsButton').click();
  await expect(page.locator('#fillerTrendTitle')).toHaveText('每分鐘贅字次數趨勢');
  await expect(page.locator('#speechRateTrendTitle')).toHaveText('語速趨勢');
});

test('background interruption retains audio until explicit resume and appends two segments in order', async ({ signedInPage: page, sandbox }) => {
  await recordingWorkspace(page);
  let releaseFirst;
  const firstResponse = new Promise(resolve => { releaseFirst = resolve; });
  let uploads = 0;
  sandbox.handleApi('transcribe', async () => {
    uploads++;
    if (uploads === 1) await firstResponse;
    return { body: transcription(uploads === 1 ? 'First retained segment.' : 'Second recorded segment.', uploads * 0.01), status: 200 };
  });
  await page.locator('#resumeRecordButton').click();
  await expect(page.locator('#recordVisual')).toHaveClass(/recording/);
  await expect(page.locator('#timer')).not.toHaveText('00:00');
  await visibility(page, 'hidden');
  await expect(page.locator('#pauseRecordButton')).toBeDisabled();
  expect(uploads).toBe(0);
  await visibility(page, 'visible');
  await expect(page.locator('#recordStatus')).toContainText('Saved');
  const retained = await page.locator('#timer').innerText();
  await expect(page.locator('#recordStatus')).toContainText(retained);
  await expect(page.locator('#resumeRecordButton')).toBeEnabled();
  await expect(page.locator('#stopRecordButton')).toBeVisible();
  expect(uploads).toBe(0);
  await page.locator('#resumeRecordButton').click();
  await expect.poll(() => uploads).toBe(1);
  await expect(page.locator('#recordVisual')).toHaveClass(/recording/);
  await expect(page.locator('#timer')).not.toHaveText(retained);
  await page.locator('#pauseRecordButton').click();
  await expect(page.locator('#pauseRecordButton')).toBeDisabled();
  expect(uploads).toBe(1);
  releaseFirst();
  await expect(page.locator('#transcript')).toHaveValue('First retained segment.\nSecond recorded segment.');
  expect(uploads).toBe(2);
  expect(sandbox.calls.filter(call => call.path === '/api/ai/transcribe')).toHaveLength(2);
});
