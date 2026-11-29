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
  const f = fixture(), before = f.repository.getSnapshot();
  f.fail(true);
  assert.throws(() => f.repository.addHistory({ id: 'h' }), /quota/);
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
  const f = fixture(), legacy = f.repository.legacy;
  legacy.reviewCards.push({ id: 'legacy', before: 'a', after: 'b' });
  f.repository.addHistory({ id: 'domain' });
  assert.equal(legacy.history[0].id, 'domain');
  assert.equal(f.repository.getSnapshot().reviewCards[0].id, 'legacy');
  f.fail(true);
  assert.throws(() => legacy.reviewCards[0].after = 'failed', /quota/);
  assert.equal(legacy.reviewCards[0].after, 'b');
});

test('legacy array mutation is one commit; retained record references follow moves within the same root', () => {
  const f = fixture({ history: [], scripts: [{ id: 'a' }, { id: 'b' }] });
  const scripts = f.repository.legacy.scripts, first = scripts[0];
  scripts.reverse(); first.title = 'A title';
  assert.equal(scripts[1].title, 'A title');
  assert.equal(f.syncs.length, 2);
  [scripts[0], scripts[1]] = [scripts[1], scripts[0]];
  assert.deepEqual(f.repository.getSnapshot().scripts.map(item => item.id), ['a', 'b']);
});

module.exports = { fixture };
