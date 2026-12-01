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
