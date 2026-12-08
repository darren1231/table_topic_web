const { test } = require('node:test');
const assert = require('node:assert/strict');
const Byok = require('../public/byok.js');
const HtmlUtils = require('../public/html-utils.js');
const { app } = require('./helpers/frontend.cjs');

function fixture({ enabled = true, saveManagedProject = () => {}, fetch = async () => Response.json({
  output_text: 'OK', text: 'Transcript', usage: { input_tokens: 12, output_tokens: 5 },
  cost: 0, balance: null
}) } = {}) {
  const browser = app({ signedIn: false, fetch });
  const settings = browser.run('aiSettingsOwner');
  const projects = settings.getSnapshot().projects;
  const repository = browser.run('practiceRepository');
  const usage = [];
  const controller = Byok.create({ enabled, document: browser.context.document,
    fetch, repository, settings,
    getActiveProject: () => projects[0],
    getLocale: () => 'en-US', t: key => key,
    ui: (_, english) => english, escapeHtml: HtmlUtils.escapeHtml,
    safeUrl: HtmlUtils.safeUrl, finiteNumber: (value, fallback = 0) => {
      const number = Number(value); return Number.isFinite(number) ? number : fallback;
    }, makeId: prefix => `${prefix}_test`, usageRecorder: (project, data, options) =>
      browser.run('systemAiGateway').recordUsage(project, data, options),
    renderSystemUsageDashboard() {}, renderManagedProjectSettings() {},
    saveManagedProject,
    defaultPrompts: { zh: 'Chinese prompt', en: 'English prompt' },
    setTranscribing() {}, updateRecorderControls() {}, polishTranscript: async text => text,
    toast() {} });
  return { browser, controller, projects, repository };
}

test('BYOK provider adapters retain their request formats and usage accounting', async () => {
  for (const [provider, expectedUrl, verify] of [
    ['openai', 'https://provider.invalid/openai', body => body.input === 'hello'],
    ['anthropic', 'https://provider.invalid/anthropic', body => body.messages[0].content === 'hello'],
    ['compatible', 'https://provider.invalid/compatible', body => body.messages[1].content === 'hello']
  ]) {
    const requests = [];
    const f = fixture({ fetch: async (url, init) => {
      requests.push({ url, init });
      return Response.json({ output_text: 'OK', content: [{ text: 'OK' }],
        choices: [{ message: { content: 'OK' } }], usage: { input_tokens: 12, output_tokens: 5 } });
    } });
    const project = { ...f.projects[0], provider, endpoint: expectedUrl,
      apiKey: 'secret-placeholder', model: 'test-model', prompt: 'coach' };
    assert.equal(await f.controller.respond('hello', project), 'OK');
    assert.equal(requests[0].url, expectedUrl);
    assert.equal(verify(JSON.parse(requests[0].init.body)), true);
    assert.equal(f.repository.getReadOnlySnapshot().apiUsage[0].inputTokens, 12);
    assert.equal(f.repository.getReadOnlySnapshot().apiUsage[0].status, 'success');
  }
});

test('BYOK refuses system projects so the gateway remains the only system route', async () => {
  const f = fixture({ enabled: false });
  f.controller = Byok.create({ enabled: false, document: f.browser.context.document,
    fetch: async () => { throw new Error('Must not call provider'); }, repository: f.repository,
    settings: f.browser.run('aiSettingsOwner'), getActiveProject: () => f.projects[0],
    getLocale: () => 'en-US', t: key => key,
    ui: (_, english) => english, escapeHtml: HtmlUtils.escapeHtml,
    safeUrl: HtmlUtils.safeUrl, finiteNumber: Number, makeId: () => 'unused',
    renderSystemUsageDashboard() {}, renderManagedProjectSettings() {},
    usageRecorder() {}, defaultPrompts: { zh: '', en: '' },
    setTranscribing() {}, updateRecorderControls() {}, polishTranscript: async value => value,
    toast() {} });
  await assert.rejects(f.controller.respond('hi', { provider: 'system' }), TypeError);
  await assert.rejects(f.controller.respond('hi', { provider: 'openai' }), { code: 'byok_disabled' });
});

test('BYOK transcription records usage and forwards transcript to its UI adapter', async () => {
  const f = fixture();
  const project = { ...f.projects[0], provider: 'openai', endpoint: 'https://provider.invalid/audio',
    apiKey: 'secret-placeholder', transcriptionModel: 'transcribe', smartCorrection: false };
  let text = '';
  const transcript = await f.controller.transcribeAudioBlobV2(
    new Blob(['audio'], { type: 'audio/webm' }), project);
  text = transcript;
  assert.equal(text, 'Transcript');
  assert.equal(f.repository.getReadOnlySnapshot().apiUsage[0].kind, 'transcription');
  assert.equal(f.repository.getReadOnlySnapshot().apiUsage[0].status, 'success');
});

test('disabled BYOK keeps managed settings save wired through its injected action', () => {
  let saves = 0;
  const f = fixture({ enabled: false, saveManagedProject: () => { saves++; } });
  const button = f.browser.context.document.querySelector('#saveProjectButton');
  f.controller.initializeSettings();
  button.click();
  assert.equal(saves, 1);
});
