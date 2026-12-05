const assert = require('node:assert/strict');
const { test } = require('node:test');
const AiSettings = require('../public/ai-settings.js');

const initial = () => ({ activeId: 'one', projects: [
  { id: 'one', provider: 'system', name: 'System', prompt: 'Original' },
  { id: 'two', provider: 'openai', name: 'Custom' },
] });

function fixture({ failWrite = false } = {}) {
  let persisted = '';
  const owner = AiSettings.createAiSettingsOwner({ initial: initial(),
    write: value => { if (failWrite) throw new Error('write failed'); persisted = value; },
    validate: value => Array.isArray(value.projects) && value.projects.length > 0 });
  return { owner, persisted: () => persisted };
}

test('AI settings reads return isolated snapshots and projects', () => {
  const { owner } = fixture();
  const snapshot = owner.getSnapshot();
  snapshot.projects[0].prompt = 'Changed outside';
  owner.getProject('one').name = 'Changed outside';
  assert.equal(owner.getActiveProject().prompt, 'Original');
  assert.equal(owner.getProjectFor('openai').id, 'two');
});

test('selecting a project persists first and then publishes the active project', () => {
  const { owner, persisted } = fixture();
  owner.selectProject('two');
  assert.equal(owner.getActiveProject().id, 'two');
  assert.equal(JSON.parse(persisted()).activeId, 'two');
});

test('managed project updates publish only after persistence succeeds', () => {
  const { owner } = fixture({ failWrite: true });
  assert.throws(() => owner.saveManagedProject('one', { prompt: 'New prompt' }), /write failed/);
  assert.equal(owner.getActiveProject().prompt, 'Original');
});

test('project creation, deletion, and replacement use the same owned settings root', () => {
  const { owner } = fixture();
  owner.createProject({ id: 'three', provider: 'compatible', name: 'Third' });
  assert.equal(owner.getProject('three').name, 'Third');
  owner.deleteProject('three');
  assert.equal(owner.getProject('three'), null);
  owner.replaceAll({ activeId: 'imported', projects: [{ id: 'imported', provider: 'builtin' }] });
  assert.equal(owner.getActiveProject().id, 'imported');
});
