const { test } = require('node:test');
const assert = require('node:assert/strict');
const Data = require('../public/practice-data.js');
const { create } = require('../public/practice-repository.js');
const Presentation = require('../public/review-card-presentation.js');
const note = extra => ({ id: 'note', sourceType: 'note', language: 'en-US', before: 'Concept', after: 'Explanation',
  introducedAt: null, dueAt: null, ...extra });

test('note validation requires both sides and counts Unicode characters at the exact limits', () => {
  const valid = card => Data.validatePractice({ history: [], reviewCards: [card] });
  assert.equal(valid(note({ before: '😀'.repeat(300), after: '😀'.repeat(2000) })), true);
  for (const extra of [{ before: '' }, { after: ' \n ' }, { before: '😀'.repeat(301) },
    { after: '😀'.repeat(2001) }, { language: 'unknown' }]) assert.equal(valid(note(extra)), false);
});

function fixture() {
  let raw = JSON.stringify({ history: [] }), fail = false;
  const syncs = [];
  const repository = create({ load: () => JSON.parse(raw), write: value => {
    if (fail) throw Error('quota'); raw = value;
  }, scheduleSync: value => syncs.push(value) });
  return { repository, syncs, raw: () => raw, fail: () => { fail = true; } };
}
test('adding notes preserves pasted lines, queues a new card and isolates snapshots and sync payloads', () => {
  const f = fixture(), input = { before: '  Concept\nQuestion  ', after: '<b>Plain text</b>\nExplanation',
    language: 'ja-JP', topic: 'Topic', question: 'Source?', tags: ['structure'] };
  const result = f.repository.addNoteCard(input, { now: () => 1000, makeId: () => 'note' });
  assert.equal(result.status, 'added');
  assert.equal(result.card.sourceType, 'note');
  assert.equal(result.card.introducedAt, null); assert.equal(result.card.dueAt, null);
  assert.equal(result.card.before, input.before); assert.equal(result.card.after, input.after);
  input.tags.push('outside'); result.card.after = 'outside';
  f.repository.getSnapshot().reviewCards[0].tags.push('outside');
  assert.deepEqual(f.repository.getSnapshot().reviewCards[0].tags, ['structure']);
  assert.equal(JSON.parse(f.raw()).reviewCards[0].after, '<b>Plain text</b>\nExplanation');
  assert.equal(f.syncs.length, 1);
  const { buildReviewQueue } = require('../public/review-cards.js');
  assert.equal(buildReviewQueue(f.repository.getSnapshot().reviewCards, { now: 1000, newCardsPerDay: 1 }).length, 1);
  assert.equal(buildReviewQueue(f.repository.getSnapshot().reviewCards, { now: 1000, newCardsPerDay: 0 }).length, 0);
});
test('invalid notes and storage failure never publish or synchronize success', () => {
  const f = fixture(), before = f.repository.getSnapshot(), raw = f.raw();
  assert.throws(() => f.repository.addNoteCard({ before: '', after: 'Back', language: 'en-US' }));
  assert.equal(f.raw(), raw); assert.deepEqual(f.repository.getSnapshot(), before);
  f.fail();
  assert.throws(() => f.repository.addNoteCard({ before: 'Front', after: 'Back', language: 'en-US' }), /quota/);
  assert.equal(f.raw(), raw); assert.deepEqual(f.repository.getSnapshot(), before);
  assert.equal(f.syncs.length, 0);
});

test('note backup round trips preserve multiline text and old backups remain compatible', () => {
  const f = fixture();
  f.repository.addNoteCard({ before: 'One\nTwo', after: '<script>Text only</script>\nThree', language: 'ar' });
  const settings = { projects: [{ id: 'p', name: 'Local' }], activeId: 'p' };
  const backup = Data.buildBackup(f.repository.getSnapshot(), settings, 'ar');
  const parsed = Data.parseBackup(JSON.stringify(backup));
  assert.deepEqual(parsed.payload.data.practice.reviewCards, backup.data.practice.reviewCards);
  backup.data.practice.reviewCards[0].after = 'x'.repeat(2001);
  assert.equal(Data.parseBackup(JSON.stringify(backup)), null);
  const old = Data.buildBackup({ history: [] }, settings, 'en-US');
  assert.equal(Data.parseBackup(JSON.stringify(old)).count, 0);
});

test('invalid imported notes write neither practice nor other keys', () => {
  let writes = 0, otherWrites = 0;
  const repo = create({ load: () => ({ history: [] }), write: () => { writes++; }, readRaw: () => '{}', restoreRaw() {} });
  const before = repo.getSnapshot();
  assert.throws(() => repo.replaceFromImport({ history: [], reviewCards: [note({ after: 'x'.repeat(2001) })] },
    () => { otherWrites++; }));
  assert.equal(writes, 0); assert.equal(otherWrites, 0);
  assert.deepEqual(repo.getSnapshot(), before);
});

test('note presentation uses front and back labels for the screen and complete-card speech', () => {
  const labels = { before: 'Original', after: 'Improved', front: 'Front', back: 'Back', grammar: 'Grammar' };
  assert.deepEqual(Presentation.cardLabels(note(), labels), { before: 'Front', after: 'Back' });
  assert.deepEqual(Presentation.reviewSpeechTexts(note(), labels), ['Front', 'Concept', 'Back', 'Explanation']);
});

function reviewFixture() {
  const { browser } = require('./helpers/frontend.cjs');
  const { practiceDom } = require('./helpers/practice-dom.cjs');
  const dom = practiceDom(), b = browser({ createElement: dom.createElement }), f = fixture();
  const document = b.context.document;
  document.querySelector = selector => dom.ids.get(selector) || b.get(selector);
  const { createReviewController } = require('../public/review-ui.js');
  const { escapeHtml } = require('../public/html-utils.js');
  const controller = createReviewController({ document, repository: f.repository,
    t: key => key, ui: (_zh, en) => en, toast() {}, confirm: () => true, now: () => 1000,
    getLocale: () => 'en-US', localDateKey: () => '1970-01-01', formatDate: () => '',
    escapeHtml, finiteNumber: Number, safeClass: value => value, safeDataId: value => value,
    playTexts: () => true, stopPlayback() {} });
  controller.initialize();
  return { ...f, controller, $: selector => document.querySelector(selector) };
}
test('note form prefills context, validates, saves lines and disposes event handlers', () => {
  const f = reviewFixture();
  f.controller.openNoteCard({ topic: 'Topic', question: 'Source?', language: 'ja-JP' });
  assert.equal(f.$('#noteCardDialog').open, true);
  assert.equal(f.$('#noteQuestion').value, 'Source?');
  assert.equal(f.$('#noteTopic').value, 'Topic');
  assert.equal(f.$('#noteLanguage').value, 'ja-JP');
  f.$('#noteSaveButton').click();
  assert.equal(f.$('#noteError').textContent, 'notes.backRequired');
  assert.equal(f.repository.getSnapshot().reviewCards.length, 0);
  f.$('#noteAfter').value = 'Pasted\nlines'; f.$('#noteTags').value = 'one, two, one';
  f.$('#noteSaveButton').click();
  assert.equal(f.$('#noteCardDialog').open, false);
  assert.equal(f.repository.getSnapshot().reviewCards[0].after, 'Pasted\nlines');
  assert.deepEqual(f.repository.getSnapshot().reviewCards[0].tags, ['one', 'two']);
  f.controller.initialize(); f.controller.initialize();
  f.$('#addNoteButton').click(); assert.equal(f.$('#noteCardDialog').open, true);
  f.$('#noteCancelButton').click(); assert.equal(f.$('#noteCardDialog').open, false);
  f.controller.dispose(); f.$('#addNoteButton').click();
  assert.equal(f.$('#noteCardDialog').open, false);
});

test('a failed note save keeps the dialog and draft without publishing success', () => {
  const f = reviewFixture();
  f.controller.openNoteCard({ question: 'Front' }); f.$('#noteAfter').value = 'Back\nline';
  f.fail(); f.$('#noteSaveButton').click();
  assert.equal(f.$('#noteError').textContent, 'review.saveFailed');
  assert.equal(f.$('#noteCardDialog').open, true);
  assert.equal(f.$('#noteAfter').value, 'Back\nline');
  assert.equal(f.repository.getSnapshot().reviewCards.length, 0);
  assert.equal(f.syncs.length, 0);
  f.controller.dispose();
});

test('note edits enforce the same limits and never commit invalid content', () => {
  const f = fixture();
  const { card } = f.repository.addNoteCard({ before: 'Front', after: 'Back', language: 'en-US' });
  const before = f.repository.getSnapshot(), raw = f.raw();
  assert.throws(() => f.repository.updateCard(card.id, { after: 'x'.repeat(2001) }));
  assert.deepEqual(f.repository.getSnapshot(), before); assert.equal(f.raw(), raw);
  f.repository.updateCard(card.id, { after: 'Edited\nlines' });
  assert.equal(f.repository.getSnapshot().reviewCards[0].after, 'Edited\nlines');
});

test('notes share first-rating quota, scheduling and archive/trash lifecycle without losing content', () => {
  const f = fixture(), created = f.repository.addNoteCard({ before: 'Front\nline', after: 'Back\nline', language: 'en-US' },
    { now: () => 1000, makeId: () => 'note' });
  const rated = f.repository.rateCard(created.card.id, 'good', { now: () => 2000, makeId: () => 'event' });
  assert.equal(rated.event.introducedNewCard, true); assert.notEqual(rated.card.introducedAt, null);
  assert.equal(f.repository.getSnapshot().reviewEvents.length, 1);
  f.repository.bulkSetStatus(['note'], 'archived', () => 3000);
  f.repository.trashCards(['note'], () => 4000); f.repository.restoreCards(['note'], () => 5000);
  const card = f.repository.getSnapshot().reviewCards[0];
  assert.equal(card.status, 'archived'); assert.equal(card.sourceType, 'note');
  assert.equal(card.before, 'Front\nline'); assert.equal(card.after, 'Back\nline');
});

test('analysis note entry captures the saved practice context and releases handlers on rerender and dispose', () => {
  const { browser } = require('./helpers/frontend.cjs');
  const { practiceDom } = require('./helpers/practice-dom.cjs');
  const dom = practiceDom(), b = browser({ createElement: dom.createElement });
  b.context.document.querySelector = selector => dom.ids.get(selector) || b.get(selector);
  const opened = [], entry = { id: 'h', topic: 'Topic', question: 'Saved question?', language: 'ja-JP' };
  const { createPracticeController } = require('../public/practice-controller.js');
  const c = createPracticeController({ document: b.context.document,
    repository: { getSnapshot: () => ({ history: [entry], reviewCards: [] }) },
    normalizeResult: value => value, renderReportHtml: () => '<p>Report</p>', bindSpeech() {},
    buildAdviceTexts: () => [], applyUiLanguage() {}, t: key => key,
    openNoteCard: value => opened.push(value) });
  c.initialize();
  const container = b.get('#coachReport');
  c.presentReport({ _historyId: 'h' }, container);
  const old = container.querySelector('[data-note-card]');
  old.click(); assert.deepEqual(opened, [{ topic: 'Topic', question: 'Saved question?', language: 'ja-JP' }]);
  c.presentReport({ _historyId: 'h' }, container);
  old.click(); assert.equal(opened.length, 1);
  const current = container.querySelector('[data-note-card]');
  current.click(); assert.equal(opened.length, 2);
  c.dispose(); current.click(); assert.equal(opened.length, 2);
});
