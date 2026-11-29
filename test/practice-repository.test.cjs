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
  f.syncs[0].history.length = 0;
  assert.equal(f.repository.getSnapshot().history[0].id, 'h');
});

test('legacy facade and domain actions see the same current root and roll back failed legacy writes', () => {
  const f = fixture(), legacy = f.repository.legacy.data;
  legacy.reviewCards.push({ id: 'legacy', before: 'a', after: 'b' });
  f.repository.addHistory({ id: 'domain' });
  assert.equal(legacy.history[0].id, 'domain');
  assert.equal(f.repository.getSnapshot().reviewCards[0].id, 'legacy');
  f.fail(true);
  legacy.reviewCards[0].after = 'failed';
  assert.throws(() => f.repository.legacy.commit(), /quota/);
  assert.equal(legacy.reviewCards[0].after, 'b');
});

test('legacy array mutation is one commit; retained record references follow moves within the same root', () => {
  const f = fixture({ history: [], scripts: [{ id: 'a' }, { id: 'b' }] });
  const scripts = f.repository.legacy.data.scripts, first = scripts[0];
  scripts.reverse(); first.title = 'A title'; f.repository.legacy.commit();
  assert.equal(scripts[1].title, 'A title');
  assert.equal(f.syncs.length, 1);
  [scripts[0], scripts[1]] = [scripts[1], scripts[0]]; f.repository.legacy.commit();
  assert.deepEqual(f.repository.getSnapshot().scripts.map(item => item.id), ['a', 'b']);
  assert.deepEqual(scripts.slice().map(item => item.id), ['a', 'b']);
  assert.equal(scripts.filter(item => item.id === 'b').length, 1);
});

test('legacy duplicate IDs use positions, and positional handles expire after a root replacement', () => {
  const f = fixture({ history: [], scripts: [{ id: 'duplicate', title: 'One' }, { id: 'duplicate', title: 'Two' }] });
  f.repository.legacy.data.scripts[1].title = 'Second'; f.repository.legacy.commit();
  assert.equal(f.repository.getSnapshot().scripts[0].title, 'One');
  assert.equal(f.repository.getSnapshot().scripts[1].title, 'Second');
  const old = f.repository.legacy.data.scripts[1];
  f.repository.restoreRemote({ history: [], scripts: [{ id: 'new' }, { id: 'other' }] });
  assert.throws(() => old.title = 'Late', /Stale/);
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

test('a domain card action commits a staged legacy match once instead of duplicating or losing it', () => {
  const f = fixture();
  f.repository.legacy.data.reviewCards.push(card());
  assert.equal(f.repository.getSnapshot().reviewCards.length, 0);
  const result = f.repository.addReviewCard(card({ id: 'other' }));
  assert.equal(result.status, 'duplicate');
  assert.equal(f.repository.getSnapshot().reviewCards.length, 1);
  assert.equal(f.syncs.length, 1);
});

test('legacy multi-field edits remain unpublished until one commit and roll back as a unit', () => {
  const f = fixture({ history: [], scripts: [{ id: 'a', title: 'Original' }, { id: 'b', title: 'Other' }] });
  const before = f.repository.getSnapshot(), scripts = f.repository.legacy.data.scripts;
  [scripts[0], scripts[1]] = [scripts[1], scripts[0]];
  scripts[0].title = 'Staged';
  assert.deepEqual(f.repository.getSnapshot(), before);
  assert.equal(f.syncs.length, 0);
  f.fail(true);
  assert.throws(() => f.repository.legacy.commit(), /quota/);
  assert.deepEqual(f.repository.getSnapshot(), before);
  assert.equal(scripts[0].id, 'a');
  assert.equal(scripts[0].title, 'Original');
  assert.equal(f.syncs.length, 0);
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

test('import publishes only after other keys commit, restores storage on failure and invalidates old record handles', () => {
  const f = fixture(), oldRaw = f.raw(), oldHandle = f.repository.legacy.data.scripts[0];
  assert.throws(() => f.repository.replaceFromImport({ history: [{ id: 'new' }] }, () => {
    assert.equal(f.repository.getSnapshot().scripts[0].id, 's');
    throw new Error('AI settings quota');
  }), /AI settings quota/);
  assert.equal(f.raw(), oldRaw);
  assert.equal(f.repository.getSnapshot().scripts[0].id, 's');
  f.repository.replaceFromImport({ history: [{ id: 'new' }] }, () => {});
  assert.equal(f.repository.legacy.data.history[0].id, 'new');
  assert.equal(f.syncs.length, 0);
  assert.throws(() => oldHandle.title = 'late edit', /Stale/);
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
  assert.equal(f.repository.legacy.data.history[0].id, 'remote');
  assert.equal(f.syncs.length, 0);
});
