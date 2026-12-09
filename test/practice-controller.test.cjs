const assert = require('node:assert/strict');
const { test } = require('node:test');
const { validateAnalysis, switchPracticeDraft, createHistoryEntry } =
  require('../public/practice-controller.js');
const SpeechMetrics = require('../public/speech-metrics.js');
const { createSpeechMetricsForAnswer } = require('../public/practice-controller.js');

test('analysis validation requires a manuscript title and rejects short or pending input', () => {
  assert.equal(validateAnalysis({ mode: 'manuscript', title: ' ', text: 'long enough answer',
    isTranscribing: false }), 'title-required');
  assert.equal(validateAnalysis({ mode: 'question', title: '', text: 'long enough answer',
    isTranscribing: true }), 'transcribing');
  assert.equal(validateAnalysis({ mode: 'question', title: '', text: '12345678901234',
    isTranscribing: false }), 'too-short');
  assert.equal(validateAnalysis({ mode: 'question', title: '', text: '123456789012345',
    isTranscribing: false }), null);
});

test('switching practice mode saves and restores both drafts without sharing question arrays', () => {
  const current = { mode: 'question', topic: 'Travel', questions: ['Why travel?', 'Where next?'],
    index: 1, drafts: { question: { topic: '', questions: [], index: 0, text: '' },
      manuscript: { title: 'Saved speech', text: 'Saved speech draft' } } };
  const manuscript = switchPracticeDraft(current, 'manuscript', {
    text: 'My draft', title: 'My speech', freeTopic: 'Free manuscript', freeQuestion: 'Free manuscript'
  });
  assert.equal(manuscript.mode, 'manuscript');
  assert.equal(manuscript.topic, 'Free manuscript');
  assert.equal(manuscript.transcript, 'Saved speech draft');
  assert.equal(manuscript.title, 'Saved speech');
  assert.deepEqual(manuscript.drafts.question, {
    topic: 'Travel', questions: ['Why travel?', 'Where next?'], index: 1, text: 'My draft'
  });
  const question = switchPracticeDraft(manuscript.state, 'question', {
    text: 'Manuscript edit', title: 'Updated speech', freeTopic: 'Free manuscript',
    freeQuestion: 'Free manuscript'
  });
  assert.equal(question.mode, 'question');
  assert.equal(question.topic, 'Travel');
  assert.equal(question.transcript, 'My draft');
  assert.equal(question.questions[question.index], 'Where next?');
  assert.notEqual(question.questions, current.questions);
  assert.equal(question.drafts.manuscript.title, 'Updated speech');
  assert.equal(question.drafts.manuscript.text, 'Manuscript edit');
});

test('history entry captures analysis fields without mutating its result', () => {
  const result = { overall: 82, comparisons: [{ before: 'old', after: 'new' }] };
  const entry = createHistoryEntry({ id: 'practice-1', date: '2026-11-10',
    completedAt: '2026-11-10T12:00:00.000Z', mode: 'question', language: 'en-US',
    title: '', topic: 'Travel', question: 'Why travel?', answer: 'A long answer', result });
  assert.equal(entry.id, 'practice-1');
  assert.equal(entry.topic, 'Travel');
  assert.equal(entry.question, 'Why travel?');
  assert.equal(entry.answer, 'A long answer');
  assert.equal(entry.score, 82);
  assert.equal(entry.metrics._historyId, 'practice-1');
  assert.equal(result._historyId, undefined);
});

test('history entry stores optional speech metrics beside coach analysis', () => {
  const speechMetrics = { fillerTotal: 2, fillers: { um: 2 }, rate: 120,
    rateUnit: 'words-per-minute', durationSeconds: 30, source: 'api' };
  const entry = createHistoryEntry({ id: 'speech-1', date: '2026-11-10',
    completedAt: '2026-11-10T12:00:00.000Z', mode: 'question', language: 'en-US',
    title: '', topic: 'Talk', question: 'Why?', answer: 'A longer answer here',
    result: { overall: 80 }, speechMetrics });
  assert.deepEqual(entry.speechMetrics, speechMetrics);
});

test('filler counts use the raw transcript even when polish changes the answer', () => {
  const result = createSpeechMetricsForAnswer({ recording: { seconds: 60, rawTranscript:
    'Um, um, I think we should go.', source: 'api' }, answer: 'I think we should go.',
    language: 'en-US' }, SpeechMetrics);
  assert.equal(result.speech.fillerTotal, 2);
  assert.deepEqual(result.speech.fillers, { um: 2, uh: 0, like: 0, 'you know': 0,
    so: 0, actually: 0 });
});
