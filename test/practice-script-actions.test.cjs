const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../public/practice-script-actions.js');
const { create: repositoryFactory } = require('../public/practice-repository.js');

const initial = () => ({ history: [], scripts: [{ id: 's', paragraphs: [{ id: 'p', text: 'Original' }] }] });
function fixture() {
  let owner = 'A', notices = 0, writes = 0, fail = false;
  const repository = repositoryFactory({ load: initial, write() { if (fail) throw new Error('quota'); writes++; },
    readRaw: () => '{}', restoreRaw() {} });
  const actions = create({ repository, getOwner: () => owner, notifyStale: () => { notices++; },
    makeId: prefix => prefix + '_new', now: () => '2026-11-29T04:00:00Z' });
  return { repository, actions, notices: () => notices, writes: () => writes, owner: value => { owner = value; }, fail: () => { fail = true; } };
}

for (const mode of ['import', 'remote', 'owner']) {
  for (const operation of ['saveAnalysis', 'saveReview', 'appendTranscription']) {
    test(`${operation} rejects a late ${mode} result without changing new data`, () => {
      const f = fixture(), context = f.actions.capture('s', 'p');
      if (mode === 'import') f.repository.replaceFromImport(initial(), () => {});
      if (mode === 'remote') f.repository.restoreRemote(initial());
      if (mode === 'owner') f.owner('B');
      const before = f.repository.getSnapshot(), writes = f.writes();
      const value = operation === 'appendTranscription' ? 'Late text' : { summary: 'Late', overview: 'Late' };
      assert.equal(f.actions[operation](context, value, 'Original'), false);
      assert.deepEqual(f.repository.getSnapshot(), before);
      assert.equal(f.writes(), writes);
      assert.equal(f.notices(), 1);
    });
  }
}

test('usage commits do not invalidate a request and a valid analysis uses a fresh draft', () => {
  const f = fixture(), context = f.actions.capture('s', 'p');
  f.repository.appendUsage({ id: 'usage', kind: 'analysis', estimatedCost: 0.01 });
  assert.equal(f.actions.saveAnalysis(context, { overview: 'Saved', suggestions: [] }, 'Original'), true);
  const root = f.repository.getSnapshot();
  assert.equal(root.scripts[0].paragraphs[0].analyses[0].overview, 'Saved');
  assert.equal(root.apiUsage[0].estimatedCost, 0.01);
  assert.equal(f.notices(), 0);
});

test('missing records are discarded while previously committed usage remains', () => {
  const f = fixture(), context = f.actions.capture('s', 'missing');
  f.repository.appendUsage({ id: 'usage', kind: 'transcription' });
  assert.equal(f.actions.appendTranscription(context, 'Late'), false);
  assert.equal(f.repository.getSnapshot().apiUsage.length, 1);
  assert.equal(f.notices(), 1);
});

test('saving failure retains actual usage and does not publish the analysis', () => {
  const f = fixture(), context = f.actions.capture('s', 'p');
  f.repository.appendUsage({ id: 'usage', kind: 'analysis', estimatedCost: 0.01 });
  f.fail();
  assert.throws(() => f.actions.saveAnalysis(context, { overview: 'Unsaved' }, 'Original'), /quota/);
  const root = f.repository.getSnapshot();
  assert.equal(root.apiUsage.length, 1);
  assert.equal(root.scripts[0].paragraphs[0].analyses.length, 0);
});
