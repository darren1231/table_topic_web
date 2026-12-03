const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../public/practice-script-actions.js');
const { create: repositoryFactory } = require('../public/practice-repository.js');

function fixture() {
  let owner = 'A', notices = 0;
  const repository = repositoryFactory({ load: () => ({ history: [] }), write() {},
    readRaw: () => '{}', restoreRaw() {} });
  const actions = create({ repository, getOwner: () => owner,
    notifyStale: () => { notices++; } });
  return { repository, actions, notices: () => notices,
    owner: value => { owner = value; } };
}

test('a request remains current until the data generation or owner changes', () => {
  const f = fixture(), context = f.actions.capture(null);
  assert.equal(f.actions.discardIfStale(context), false);
  f.repository.replaceFromImport({ history: [] }, () => {});
  assert.equal(f.actions.discardIfStale(context), true);
  assert.equal(f.notices(), 1);
});

test('a request from a previous account is discarded', () => {
  const f = fixture(), context = f.actions.capture(null);
  f.owner('B');
  assert.equal(f.actions.discardIfStale(context), true);
  assert.equal(f.notices(), 1);
});
