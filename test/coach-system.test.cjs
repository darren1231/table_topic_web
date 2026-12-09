const assert = require('node:assert/strict');
const { test } = require('node:test');
const CoachSystem = require('../public/coach-system.js');

test('pure prompt builders select response language and include the practice content', () => {
  assert.match(CoachSystem.buildQuestionPrompt('travel', 'ja-JP', 2, 'ja-JP'), /日本語/);
  assert.match(CoachSystem.buildQuestionPrompt('travel', 'ja-JP', 2, 'ja-JP'), /travel/);
  assert.match(CoachSystem.buildAnalysisPrompt({ text: 'Answer', locale: 'en-US',
    practiceMode: 'manuscript' }), /standalone manuscript/);
  assert.match(CoachSystem.buildPolishPrompt('原始 transcript'), /原始 transcript/);
});

test('transcript polishing prompt matches the established cleanup instructions', () => {
  const prompt = CoachSystem.buildPolishPrompt('um, I think so');
  assert.equal(prompt.split('\n\nRAW TRANSCRIPT:')[0], [
    'This is a raw multilingual speech-to-text transcript. Return only the cleaned transcript.',
    'Add natural punctuation and paragraph breaks and correct only obvious recognition errors or repeated fragments.',
    'Preserve the language of every phrase exactly: never translate Chinese into English or English into Chinese.',
    'If the speaker switches languages within a sentence, keep that mixed-language structure.',
    'Do not add ideas, remove meaning, summarize, or change the speaker\'s style.'
  ].join('\n'));
});

test('language drift detects dropped Chinese or English while allowing balanced output', () => {
  assert.equal(CoachSystem.detectLanguageDrift('中文測試語句 Chinese words', 'Only English wording'), true);
  assert.equal(CoachSystem.detectLanguageDrift('A sufficiently long English transcript', '短句'), true);
  assert.equal(CoachSystem.detectLanguageDrift('Mixed 中文 and English', 'Mixed 中文 and English!'), false);
});

test('coach routes built-in and managed providers and falls back only on credit exhaustion', async () => {
  const calls = [];
  let project = { provider: 'builtin' };
  const coach = CoachSystem.createCoachSystem({ getProject: () => project,
    builtinCoach: { generateQuestions: async () => ['local'], analyze: async () => ({ overall: 10 }) },
    callAgent: async (prompt, selected, kind) => {
      calls.push({ prompt, selected, kind });
      if (kind === 'questions') throw Object.assign(new Error('exhausted'), { fallbackToBuiltin: true });
      return kind === 'analysis' ? '{"overall":80}' : 'clean transcript';
    }, getLocale: () => 'en-US', getPracticeMode: () => 'question', waitUntilReady: async () => {},
    extractJson: JSON.parse, normalizeCoachResult: value => value, toast() {}, ui: (zh, en) => en });
  assert.deepEqual(await coach.generateQuestions('topic', 'en-US', 1), ['local']);
  project = { provider: 'system' };
  assert.deepEqual(await coach.generateQuestions('topic', 'en-US', 1), ['local']);
  assert.equal((await coach.analyze('Answer')).overall, 80);
  assert.equal(await coach.polishTranscript('Transcript', project), 'clean transcript');
  assert.deepEqual(calls.map(call => call.kind), ['questions', 'analysis', 'polish']);
});
