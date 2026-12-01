const { test } = require('node:test');
const assert = require('node:assert/strict');
const Byok = require('../public/byok.js');
const SystemAI = require('../public/system-ai.js');
const HtmlUtils = require('../public/html-utils.js');
const CoachParsing = require('../public/coach-parsing.js');
const { app } = require('./helpers/frontend.cjs');

function fixture({ enabled = true, saveManagedProject = () => {}, fetch = async () => Response.json({
  output_text: 'OK', text: 'Transcript', usage: { input_tokens: 12, output_tokens: 5 },
  cost: 0, balance: null
}) } = {}) {
  const browser = app({ signedIn: false, fetch });
  const projects = browser.run('aiSettings.projects');
  const repository = browser.run('practiceRepository');
  const controller = Byok.create({ enabled, document: browser.context.document,
    fetch, repository, getProjects: () => projects,
    getProject: id => projects.find(project => project.id === id),
    getActiveProjectId: () => projects[0]?.id,
    getActiveProject: () => projects[0],
    getManagedProject: provider => ({ id: `managed_${provider}`, provider }),
    updateProject: (id, changes) => Object.assign(projects.find(project => project.id === id), changes),
    createProject: project => projects.push(project), deleteProject() {}, setActiveProject() {},
    persistSettings() {}, getLocale: () => 'en-US', t: key => key,
    ui: (_, english) => english, escapeHtml: HtmlUtils.escapeHtml,
    safeUrl: HtmlUtils.safeUrl, finiteNumber: (value, fallback = 0) => {
      const number = Number(value); return Number.isFinite(number) ? number : fallback;
    }, makeId: prefix => `${prefix}_test`, callSystemText: async () => 'system reply',
    renderSystemUsageDashboard() {}, renderManagedProjectSettings() {},
    saveManagedProject,
    selectProvider: SystemAI.selectProvider, interpretResponse: SystemAI.interpretResponse,
    normalizeApiUsage: CoachParsing.normalizeApiUsage,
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
    assert.equal(await f.controller.callAgent('hello', project), 'OK');
    assert.equal(requests[0].url, expectedUrl);
    assert.equal(verify(JSON.parse(requests[0].init.body)), true);
    assert.equal(f.repository.getReadOnlySnapshot().apiUsage[0].inputTokens, 12);
    assert.equal(f.repository.getReadOnlySnapshot().apiUsage[0].status, 'success');
  }
});

test('disabled BYOK routes system projects to the system adapter and rejects provider calls', async () => {
  let systemCalls = 0;
  const f = fixture({ enabled: false });
  f.controller = Byok.create({ enabled: false, document: f.browser.context.document,
    fetch: async () => { throw new Error('Must not call provider'); }, repository: f.repository,
    getProjects: () => f.projects, getProject: id => f.projects.find(project => project.id === id),
    getActiveProjectId: () => f.projects[0]?.id, getActiveProject: () => f.projects[0],
    getManagedProject: provider => ({ id: `managed_${provider}`, provider }),
    updateProject() {}, createProject() {}, deleteProject() {}, setActiveProject() {},
    persistSettings() {}, getLocale: () => 'en-US', t: key => key,
    ui: (_, english) => english, escapeHtml: HtmlUtils.escapeHtml,
    safeUrl: HtmlUtils.safeUrl, finiteNumber: Number, makeId: () => 'unused',
    callSystemText: async () => { systemCalls++; return 'system reply'; },
    renderSystemUsageDashboard() {}, renderManagedProjectSettings() {},
    selectProvider: SystemAI.selectProvider, interpretResponse: SystemAI.interpretResponse,
    normalizeApiUsage: CoachParsing.normalizeApiUsage, defaultPrompts: { zh: '', en: '' },
    setTranscribing() {}, updateRecorderControls() {}, polishTranscript: async value => value,
    toast() {} });
  assert.equal(await f.controller.callAgent('hi', { provider: 'system' }), 'system reply');
  assert.equal(systemCalls, 1);
  await assert.rejects(f.controller.callAgent('hi', { provider: 'openai' }), error => {
    assert.equal(error.code, 'unauthorized');
    return true;
  });
});

test('BYOK transcription records usage and forwards transcript to its UI adapter', async () => {
  const f = fixture();
  const project = { ...f.projects[0], provider: 'openai', endpoint: 'https://provider.invalid/audio',
    apiKey: 'secret-placeholder', transcriptionModel: 'transcribe', smartCorrection: false };
  let text = '';
  await f.controller.transcribeAudioBlobV2(new Blob(['audio'], { type: 'audio/webm' }), project,
    async () => { throw new Error('System fallback should not run'); }, {
      appendTranscript(value) { text = value; }, clearChunks() {}
    });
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
