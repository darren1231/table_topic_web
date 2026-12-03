const assert = require('node:assert/strict');
const { test } = require('node:test');
const SystemAI = require('../public/system-ai.js');
const Gateway = require('../public/system-ai-gateway.js');

function fixture({ status = 200, changeOwnerAfterResponse = false, enabled = false, byok = null } = {}) {
  let owner = 'member-one';
  const records = [], balances = [], checkIns = [];
  let refreshes = 0, exhausted = null;
  const repository = { appendUsage: record => records.push(record) };
  const fetch = async () => {
    if (changeOwnerAfterResponse) owner = 'member-two';
    return Response.json({ text: 'Result', translation: { version: 1, variants: [] },
      usage: { inputTokens: 12, outputTokens: 4, audioSeconds: 3 }, cost: 0.25,
      balance: { exhausted: false }, checkIn: { awarded: true } }, { status });
  };
  const gateway = Gateway.createSystemAiGateway({ SystemAI, fetch, getOwner: () => owner,
    enabled, byok, isCreditExhausted: () => false,
    getAccessToken: async () => 'token', repository,
    getSystemProject: () => ({ id: 'system', name: 'System', provider: 'system' }),
    systemAiUi: { setBalance: (balance, id) => balances.push([balance, id]),
      markExhausted: id => { exhausted = id; } },
    tokenController: { setCheckIn: value => checkIns.push(value), refresh: async () => { refreshes++; } },
    normalizeUsage: usage => ({ inputTokens: usage.inputTokens, outputTokens: usage.outputTokens,
      audioSeconds: usage.audioSeconds }),
    makeId: () => 'usage-one', now: () => 1000, t: key => key });
  return { gateway, records, balances, checkIns, refreshes: () => refreshes,
    exhausted: () => exhausted, changeOwner: value => { owner = value; } };
}

test('respond records usage, refreshes system balance, and returns check-in data without rendering', async () => {
  const f = fixture();
  assert.equal(await f.gateway.respond('analysis', 'Analyze me', { id: 'system', provider: 'system' }), 'Result');
  assert.equal(f.records[0].kind, 'analysis');
  assert.equal(f.records[0].estimatedCost, 0.25);
  assert.equal(f.balances.length, 1);
  assert.deepEqual(f.checkIns, [{ awarded: true }]);
  assert.equal(f.refreshes(), 1);
});

test('transcribe and translate use the same owner-scoped usage recorder', async () => {
  const f = fixture();
  await f.gateway.transcribe(new Blob(['voice'], { type: 'audio/webm' }), { id: 'system', provider: 'system' });
  await f.gateway.translate({ text: 'Hello', targetLanguage: 'ja-JP', explanationLocale: 'en-US' });
  assert.deepEqual(f.records.map(item => item.kind), ['transcription', 'translation']);
  assert.equal(f.records.length, 2);
});

test('owner changes prevent stale responses from being recorded', async () => {
  const f = fixture({ changeOwnerAfterResponse: true });
  await assert.rejects(f.gateway.respond('questions', 'Question', { id: 'system', provider: 'system' }),
    { code: 'unauthorized' });
  assert.equal(f.records.length, 0);
  assert.equal(f.balances.length, 0);
});

test('credit exhaustion is marked without a toast or a usage record', async () => {
  const f = fixture({ status: 402 });
  await assert.rejects(f.gateway.respond('questions', 'Question', { id: 'system', provider: 'system' }),
    { code: 'credit_exhausted' });
  assert.equal(f.exhausted(), 'member-one');
  assert.equal(f.records.length, 0);
});

test('respond routes enabled non-system projects through BYOK without calling system AI', async () => {
  let providerCalls = 0;
  const f = fixture({ enabled: true, byok: { respond: async () => { providerCalls++; return 'BYOK'; } } });
  assert.equal(await f.gateway.respond('questions', 'Question',
    { id: 'custom', provider: 'openai' }), 'BYOK');
  assert.equal(providerCalls, 1);
  assert.equal(f.records.length, 0);
});

test('transcribe delegates non-system audio to BYOK only when explicitly enabled', async () => {
  let providerCalls = 0;
  const f = fixture({ enabled: true, byok: { transcribeAudioBlobV2: async () => {
    providerCalls++; return 'Provider transcript';
  } } });
  const text = await f.gateway.transcribe(new Blob(['voice']), { provider: 'openai' });
  assert.equal(text, 'Provider transcript');
  assert.equal(providerCalls, 1);
  assert.equal(f.records.length, 0);
});

test('the shared usage recorder applies configured BYOK rates without system balance effects', () => {
  const f = fixture();
  f.gateway.recordUsage({ id: 'custom', name: 'Custom', provider: 'openai', model: 'model',
    inputTokenRate: 2, outputTokenRate: 4 }, { usage: { inputTokens: 1000000, outputTokens: 500000 } },
  { kind: 'agent', startedAt: 0 });
  assert.equal(f.records[0].estimatedCost, 4);
  assert.equal(f.records[0].priced, true);
  assert.equal(f.balances.length, 0);
});
