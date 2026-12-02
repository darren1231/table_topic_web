const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../public/practice-repository.js');

function fixture(initial = { history: [], scripts: [{ id: 's', paragraphs: [] }], custom: { kept: true } }) {
  let raw = JSON.stringify(initial), fail = false, repository;
  const syncs = [], seenDuringWrite = [];
  repository = create({ load: () => JSON.parse(raw), readRaw: () => raw,
    write(value) {
      seenDuringWrite.push(repository.getSnapshot());
      if (fail) throw new Error('quota');
      raw = value;
    },
    restoreRaw: value => { raw = value; }, scheduleSync: value => syncs.push(value) });
  return { repository, syncs, seenDuringWrite, raw: () => raw, fail: value => { fail = value; } };
}

test('history actions commit before publishing and preserve unrelated collections and extensions', () => {
  const f = fixture();
  const entry = { id: 'h', answer: 'Original' };
  f.repository.addHistory(entry); entry.answer = 'Changed externally';
  assert.equal(f.seenDuringWrite[0].history.length, 0);
  assert.equal(f.repository.getSnapshot().history[0].answer, 'Original');
  assert.equal(JSON.parse(f.raw()).history[0].id, 'h');
  f.repository.clearHistory();
  const snapshot = f.repository.getSnapshot();
  assert.deepEqual(snapshot.history, []);
  assert.equal(snapshot.scripts[0].id, 's');
  assert.deepEqual(snapshot.custom, { kept: true });
  assert.equal(f.syncs.length, 2);
});

test('write failure retains the published root and never schedules synchronization', () => {
  const f = fixture({ history: [{ id: 'existing' }] }), before = f.repository.getSnapshot();
  f.fail(true);
  assert.throws(() => f.repository.addHistory({ id: 'h' }), /quota/);
  assert.throws(() => f.repository.clearHistory(), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  assert.deepEqual(f.syncs, []);
});

test('snapshots and synchronization arguments cannot mutate the repository', () => {
  const f = fixture(); f.repository.addHistory({ id: 'h' });
  f.repository.getSnapshot().history[0].id = 'outside';
  assert.equal(Reflect.set(f.syncs[0].history, 'length', 0), false);
  assert.equal(f.repository.getSnapshot().history[0].id, 'h');
});







const card = overrides => ({ id: 'translation', sourceType: 'translation', language: 'en-US', before: 'café', after: 'Coffee',
  translationStyle: 'formal', dueAt: '2026-11-29T00:00:00Z', status: 'active', ...overrides });

test('card action deduplicates trimmed NFC text, target, style and translation; returns isolated matches', () => {
  const f = fixture();
  const first = f.repository.addReviewCard(card());
  assert.equal(first.status, 'added'); first.card.after = 'Outside';
  const duplicate = f.repository.addReviewCard(card({ id: 'other', before: ' cafe\u0301 ', after: ' Coffee ' }));
  assert.equal(duplicate.status, 'duplicate');
  assert.equal(duplicate.card.id, 'translation');
  assert.equal(f.repository.getSnapshot().reviewCards.length, 1);
  assert.equal(f.syncs.length, 1);
  f.repository.addReviewCard(card({ id: 'different-style', translationStyle: 'concise' }));
  f.repository.addReviewCard(card({ id: 'different-target', language: 'ja-JP' }));
  assert.equal(f.repository.getSnapshot().reviewCards.length, 3);
});

test('trashed duplicate is returned without adding or silently restoring it', () => {
  const f = fixture(); f.repository.addReviewCard(card({ status: 'trashed' }));
  const result = f.repository.addReviewCard(card({ id: 'new-id' }));
  assert.equal(result.status, 'trashed');
  assert.equal(result.card.id, 'translation');
  assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'trashed');

  assert.equal(f.syncs.length, 1);
});

test('restoreReviewCard restores a trashed duplicate and clears deletion metadata', () => {
  const f = fixture();
  f.repository.addReviewCard(card({ status: 'trashed', previousStatus: 'archived', deletedAt: '2026-11-01T00:00:00Z' }));
  const restored = f.repository.restoreReviewCard('translation');
  assert.equal(restored.status, 'restored');
  assert.equal(restored.card.status, 'archived');
  assert.equal(restored.card.deletedAt, undefined);
  assert.equal(restored.card.previousStatus, undefined);
  assert.equal(f.repository.getSnapshot().reviewCards.length, 1);
});





test('usage appends newest first, isolates arguments and preserves other collections', () => {
  const f = fixture(), usage = { id: 'u', kind: 'agent', status: 'success', inputTokens: 5 };
  f.repository.appendUsage(usage); usage.inputTokens = 99;
  f.repository.appendUsage({ id: 'u2', kind: 'transcription' });
  assert.deepEqual(f.repository.getSnapshot().apiUsage.map(item => item.id), ['u2', 'u']);
  assert.equal(f.repository.getSnapshot().apiUsage[1].inputTokens, 5);
  assert.equal(f.repository.getSnapshot().scripts[0].id, 's');
});

test('invalid card and usage never write; storage failure does not publish either action', () => {
  const f = fixture(), before = f.repository.getSnapshot();
  assert.throws(() => f.repository.addReviewCard(card({ translationStyle: 'unknown' })), /Invalid/);
  assert.throws(() => f.repository.appendUsage({ id: 'bad', inputTokens: {} }), /Invalid/);
  assert.equal(f.seenDuringWrite.length, 0);
  f.fail(true);
  assert.throws(() => f.repository.addReviewCard(card()), /quota/);
  assert.throws(() => f.repository.appendUsage({ id: 'u' }), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  assert.equal(f.syncs.length, 0);
});

module.exports = { fixture };

test('ordinary readonly snapshots are deep frozen, fresh after commits, and getSnapshot stays isolated', () => {
  const f = fixture(), old = f.repository.getReadOnlySnapshot();
  assert.equal(Object.isFrozen(old), true);
  assert.equal(Object.isFrozen(old.scripts[0].paragraphs), true);
  assert.equal(Reflect.set(old.scripts[0], 'title', 'Outside'), false);
  f.repository.addHistory({ id: 'new' });
  assert.equal(old.history.length, 0);
  assert.equal(f.repository.getReadOnlySnapshot().history[0].id, 'new');
  const copy = f.repository.getSnapshot(); copy.history.length = 0;
  assert.equal(f.repository.getReadOnlySnapshot().history.length, 1);
});

test('legacy draft edits are synchronous, atomic and cannot escape into the published root', () => {
  const f = fixture(); let retained;
  f.repository.legacy.withDraft(draft => {
    retained = draft;
    draft.scripts[0].title = 'Saved'; draft.reviewCards.push({ id: 'card' });
    assert.equal(f.repository.getSnapshot().scripts[0].title, undefined);
  });
  assert.equal(f.syncs.length, 1);
  assert.equal(Reflect.set(retained.scripts[0], 'title', 'Late'), false);
  assert.equal(f.repository.getSnapshot().scripts[0].title, 'Saved');
  f.fail(true);
  assert.throws(() => f.repository.legacy.withDraft(draft => { draft.scripts.length = 0; }), /quota/);
  assert.equal(f.repository.getSnapshot().scripts.length, 1);
  assert.equal(f.syncs.length, 1);
});

test('legacy rejects async and thenable callbacks without publishing or scheduling', () => {
  const f = fixture();
  assert.throws(() => f.repository.legacy.withDraft(async draft => { draft.history.push({ id: 'bad' }); }), /synchronous/);
  assert.throws(() => f.repository.legacy.withDraft(draft => { draft.history.push({ id: 'bad' }); return Promise.resolve(); }), /synchronous/);
  assert.equal(f.repository.getSnapshot().history.length, 0);
  assert.equal(f.syncs.length, 0);
});

test('import publishes only after other keys commit, restores storage on failure and invalidates old record handles', () => {
  const f = fixture(), oldRaw = f.raw(), oldHandle = f.repository.getSnapshot().scripts[0];
  assert.throws(() => f.repository.replaceFromImport({ history: [{ id: 'new' }] }, () => {
    assert.equal(f.repository.getSnapshot().scripts[0].id, 's');
    throw new Error('AI settings quota');
  }), /AI settings quota/);
  assert.equal(f.raw(), oldRaw);
  assert.equal(f.repository.getSnapshot().scripts[0].id, 's');
  f.repository.replaceFromImport({ history: [{ id: 'new' }] }, () => {});
  assert.equal(f.repository.getSnapshot().history[0].id, 'new');
  assert.equal(f.syncs.length, 0);
  oldHandle.title = 'late edit';
  assert.equal(f.repository.getSnapshot().scripts.length, 0);
});

test('remote restore validates before writing, publishes its new root and does not upload it back', () => {
  const f = fixture();
  assert.throws(() => f.repository.restoreRemote({ history: [null] }), /Invalid/);
  assert.equal(f.seenDuringWrite.length, 0);
  const before = f.repository.getSnapshot();
  f.fail(true);
  assert.throws(() => f.repository.restoreRemote({ history: [{ id: 'new' }] }), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  f.fail(false);
  f.repository.restoreRemote({ history: [{ id: 'remote' }] });
  assert.equal(f.repository.getSnapshot().history[0].id, 'remote');
  assert.equal(f.repository.getReadOnlySnapshot().history[0].id, 'remote');
  assert.equal(f.syncs.length, 0);
});

test('history commits reuse frozen untouched collections and preserve root on write failure', () => {
  const f = fixture(), before = f.repository.getReadOnlySnapshot();
  f.repository.addHistory({ id: 'shared' });
  const after = f.repository.getReadOnlySnapshot();
  assert.equal(after.scripts, before.scripts);
  assert.equal(after.reviewCards, before.reviewCards);
  assert.notEqual(after.history, before.history);
  assert.equal(before.history.length, 0);
  f.fail(true);
  assert.throws(() => f.repository.addHistory({ id: 'failed' }), /quota/);
  assert.equal(f.repository.getReadOnlySnapshot(), after);
  assert.equal(f.syncs.length, 1);
});


test('rateCard updates schedule and appends one linked review event atomically', () => {
  const timestamp = Date.parse('2026-11-10T04:00:00Z');
  const f = fixture({ reviewCards: [{ id: 'rated', status: 'active', repetitions: 0, intervalDays: 0,
    easeFactor: 2.3, dueAt: '2026-11-09T04:00:00Z' }], reviewEvents: [] });
  const result = f.repository.rateCard('rated', 'good', { now: () => timestamp, makeId: () => 'review_1' });
  assert.equal(result.status, 'rated');
  assert.equal(result.card.intervalDays, 1);
  assert.equal(result.event.cardId, 'rated');
  assert.equal(f.repository.getSnapshot().reviewEvents.length, 1);
  const before = f.repository.getSnapshot(); f.fail(true);
  assert.throws(() => f.repository.rateCard('rated', 'good', { now: () => timestamp, makeId: () => 'review_2' }), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  assert.equal(f.syncs.length, 1);
  const snapshot = f.repository.getSnapshot(); snapshot.reviewCards[0].intervalDays = 99;
  assert.equal(f.repository.getSnapshot().reviewCards[0].intervalDays, 1);
});


test('trashCards preserves prior status and commits selected cards as one isolated action', () => {
  const timestamp = Date.parse('2026-11-10T04:00:00Z');
  const f = fixture({ reviewCards: [{ id: 'a', status: 'active' }, { id: 'b', status: 'archived' }, { id: 'c', status: 'active' }], reviewEvents: [] });
  const result = f.repository.trashCards(['a', 'b'], () => timestamp);
  assert.deepEqual(result.ids, ['a', 'b']);
  assert.deepEqual(f.repository.getSnapshot().reviewCards.map(card => [card.status, card.previousStatus]),
    [['trashed', 'active'], ['trashed', 'archived'], ['active', undefined]]);
  const before = f.repository.getSnapshot(); f.fail(true);
  assert.throws(() => f.repository.trashCards(['c'], () => timestamp), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  const snapshot = f.repository.getSnapshot(); snapshot.reviewCards[0].status = 'active';
  assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'trashed');
  assert.equal(f.syncs.length, 1);
});


test('restoreCards restores original statuses and returns isolated changed cards', () => {
  const timestamp = Date.parse('2026-11-10T04:00:00Z');
  const f = fixture({ reviewCards: [{ id: 'a', status: 'trashed', previousStatus: 'archived', deletedAt: 'old' },
    { id: 'b', status: 'trashed', previousStatus: 'unknown', deletedAt: 'old' },
    { id: 'c', status: 'trashed', previousStatus: 'active', deletedAt: 'old' }], reviewEvents: [] });
  const result = f.repository.restoreCards(['a', 'b'], () => timestamp);
  assert.deepEqual(result.ids, ['a', 'b']);
  assert.deepEqual(f.repository.getSnapshot().reviewCards.map(card => card.status), ['archived', 'active', 'trashed']);
  assert.equal(result.cards[0].deletedAt, undefined);
  const before = f.repository.getSnapshot(); f.fail(true);
  assert.throws(() => f.repository.restoreCards(['c'], () => timestamp), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  result.cards[0].status = 'active';
  assert.equal(f.repository.getSnapshot().reviewCards[0].status, 'archived');
  assert.equal(f.syncs.length, 1);
});


test('deleteCards removes selected cards and their events atomically', () => {
  const f = fixture({ reviewCards: [{ id: 'a' }, { id: 'b' }], reviewEvents: [
    { id: 'e1', cardId: 'a' }, { id: 'e2', cardId: 'a' }, { id: 'e3', cardId: 'b' }] });
  const result = f.repository.deleteCards(['a']);
  assert.deepEqual(result.ids, ['a']);
  assert.deepEqual(f.repository.getSnapshot().reviewCards.map(card => card.id), ['b']);
  assert.deepEqual(f.repository.getSnapshot().reviewEvents.map(event => event.id), ['e3']);
  const before = f.repository.getSnapshot(); f.fail(true);
  assert.throws(() => f.repository.deleteCards(['b']), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  result.ids.push('outside');
  assert.deepEqual(f.repository.getSnapshot().reviewCards.map(card => card.id), ['b']);
  assert.equal(f.syncs.length, 1);
});


test('updateCard changes editable fields without dropping translation metadata', () => {
  const f = fixture({ reviewCards: [{ id: 'translation', sourceType: 'translation', translationStyle: 'formal',
    translationNote: 'Polite', language: 'ja-JP', before: 'Before', after: 'After', status: 'active' }] });
  const updated = f.repository.updateCard('translation', { before: 'Edited', topic: 'Travel' },
    { now: () => Date.parse('2026-11-10T04:00:00Z') });
  assert.equal(updated.status, 'updated');
  assert.equal(updated.card.before, 'Edited');
  assert.equal(updated.card.translationNote, 'Polite');
  assert.equal(f.repository.getSnapshot().reviewCards[0].updatedAt, '2026-11-10T04:00:00.000Z');
  const before = f.repository.getSnapshot(); f.fail(true);
  assert.throws(() => f.repository.updateCard('translation', { topic: 'New' }), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  updated.card.topic = 'Outside';
  assert.equal(f.repository.getSnapshot().reviewCards[0].topic, 'Travel');
  assert.equal(f.syncs.length, 1);
});


test('bulkSetStatus updates only selected cards and leaves storage and snapshot intact on failure', () => {
  const timestamp = Date.parse('2026-11-10T04:00:00Z');
  const f = fixture({ reviewCards: [{ id: 'a', status: 'active' }, { id: 'b', status: 'active' }], reviewEvents: [] });
  const result = f.repository.bulkSetStatus(['a'], 'archived', () => timestamp);
  assert.deepEqual(result.ids, ['a']);
  assert.deepEqual(f.repository.getSnapshot().reviewCards.map(card => card.status), ['archived', 'active']);
  const before = f.repository.getSnapshot(); f.fail(true);
  assert.throws(() => f.repository.bulkSetStatus(['b'], 'archived', () => timestamp), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  result.ids.push('outside');
  assert.deepEqual(f.repository.getSnapshot().reviewCards.map(card => card.status), ['archived', 'active']);
  assert.equal(f.syncs.length, 1);
});


test('bulkSetDueDate updates selected active and archived cards as one commit', () => {
  const timestamp = Date.parse('2026-11-10T04:00:00Z');
  const f = fixture({ reviewCards: [{ id: 'a', status: 'active' }, { id: 'b', status: 'archived' },
    { id: 'c', status: 'trashed', dueAt: '2026-11-09T04:00:00Z' }, { id: 'd', status: 'active' }], reviewEvents: [] });
  const result = f.repository.bulkSetDueDate(['a', 'b', 'c'], '2026-11-15', () => timestamp);
  assert.deepEqual(result.ids, ['a', 'b']);
  const cards = f.repository.getSnapshot().reviewCards;
  assert.equal(cards[0].dueAt, new Date(2026, 10, 15, 9).toISOString());
  assert.equal(cards[1].updatedAt, '2026-11-10T04:00:00.000Z');
  assert.equal(cards[2].dueAt, '2026-11-09T04:00:00Z');
  const before = f.repository.getSnapshot(); f.fail(true);
  assert.throws(() => f.repository.bulkSetDueDate(['d'], '2026-11-16', () => timestamp), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  cards[0].dueAt = 'outside';
  assert.notEqual(f.repository.getSnapshot().reviewCards[0].dueAt, 'outside');
  assert.equal(f.syncs.length, 1);
});


test('emptyTrash removes only trashed cards and their history atomically', () => {
  const f = fixture({ reviewCards: [{ id: 'trash', status: 'trashed' }, { id: 'other-trash', status: 'trashed' },
    { id: 'active', status: 'active' }], reviewEvents: [
    { id: 'e1', cardId: 'trash' }, { id: 'e2', cardId: 'other-trash' },
    { id: 'e3', cardId: 'active' }] });
  const result = f.repository.emptyTrash(['trash']);
  assert.deepEqual(result.ids, ['trash']);
  assert.deepEqual(f.repository.getSnapshot().reviewCards.map(card => card.id), ['other-trash', 'active']);
  assert.deepEqual(f.repository.getSnapshot().reviewEvents.map(event => event.id), ['e2', 'e3']);
  const before = f.repository.getSnapshot(); f.fail(true);
  assert.throws(() => f.repository.emptyTrash(['other-trash']), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  result.ids.push('outside');
  assert.deepEqual(f.repository.getSnapshot().reviewCards.map(card => card.id), ['other-trash', 'active']);
  assert.equal(f.syncs.length, 1);
});
