const { test } = require('node:test');
const assert = require('node:assert/strict');
const Domain = require('../public/community-domain.js');
test('privacy detection returns exact ranges for English and Chinese emails, phones, URLs and long numbers', () => {
  const text = '聯絡 ada@example.com，電話 0912-345-678；see https://example.com/a and 123456789012.';
  const found = Domain.detectPersonalData(text);
  for (const kind of ['email', 'phone', 'url', 'number']) assert.ok(found.some(item => item.kind === kind));
  for (const item of found) assert.equal(text.slice(item.start, item.end), item.value);
  assert.ok(Domain.detectPersonalData('Call +1 (415) 555-1234').some(item => item.kind === 'phone'));
  assert.deepEqual(Domain.detectPersonalData('I have 2 examples. 例子有三個。'), []);
});
const content = { title: 'A clear opening', before: 'Old sentence', after: 'Improved sentence', language: 'en-US', tags: ['opening'],
  grammarIssue: '', grammarExplanation: '', grammarRule: '', grammarExample: '', topic: '', question: '' };
test('sharing whitelists content and excludes source questions and private practice state by default', () => {
  const card = { ...content, topic: 'Private topic', question: 'Private question', sourceHistoryId: 'secret', dueAt: 'later', answer: 'private' };
  const before = structuredClone(card), post = Domain.cardToPost(card);
  assert.equal(post.topic, ''); assert.equal(post.question, '');
  assert.equal('sourceHistoryId' in post, false); assert.equal('answer' in post, false); assert.equal('dueAt' in post, false);
  assert.equal(Domain.cardToPost(card, true).question, 'Private question');
  assert.deepEqual(card, before);
});
test('post validation enforces Unicode limits, required content, tags, language and an exact publish whitelist', () => {
  assert.equal(Domain.postIssue(content), null);
  assert.equal(Domain.postIssue({ ...content, before: '😀'.repeat(1000) }), null);
  for (const extra of [{ before: ' ' }, { after: 'x'.repeat(2001) }, { language: 'unknown' }, { tags: [1] },
    { title: 'x'.repeat(101) }, { grammarRule: 'x'.repeat(1001) }, { answer: 'private' }]) {
    assert.equal(Domain.postIssue({ ...content, ...extra }), 'community.invalid');
  }
});
const post = { ...content, id: '11111111-1111-4111-8111-111111111111', created_at: '2026-12-26T00:00:00Z',
  author_name: 'Learner', like_count: 0, save_count: 0, is_owner: false, liked: false, saved: true };

test('summary validation accepts optional improved excerpts, counts Unicode characters, and rejects invalid remote data', () => {
  const summary = { id: post.id, created_at: post.created_at, title: post.title, excerpt: post.before,
    language: post.language, author_name: post.author_name, like_count: 0, save_count: 0 };
  assert.equal(Domain.validSummary(summary), true);
  assert.equal(Domain.validSummary({ ...summary, after: '😀'.repeat(120) }), true);
  for (const after of [null, 42, {}, '😀'.repeat(121)]) assert.equal(Domain.validSummary({ ...summary, after }), false);
  assert.equal(Domain.validSummary({ ...summary, after: 'Improved', privateData: 'secret' }), false);
});
test('saved community copies validate remote data, enter the new queue, deduplicate sources and survive local failure', () => {
  const { create } = require('../public/practice-repository.js');
  let raw = '{"history":[]}', fail = false, syncs = 0;
  const repo = create({ load: () => JSON.parse(raw), write: value => { if (fail) throw Error('quota'); raw = value; },
    scheduleSync: () => { syncs++; } });
  const before = repo.getSnapshot();
  assert.throws(() => repo.saveCommunityPost({ ...post, after: null }));
  assert.deepEqual(repo.getSnapshot(), before); assert.equal(syncs, 0);
  fail = true; assert.throws(() => repo.saveCommunityPost(post), /quota/);
  assert.deepEqual(repo.getSnapshot(), before); assert.equal(syncs, 0);
  fail = false; const added = repo.saveCommunityPost(post);
  assert.equal(added.status, 'added'); assert.equal(added.card.introducedAt, null); assert.equal(added.card.dueAt, null);
  added.card.tags.push('outside');
  assert.equal(repo.saveCommunityPost(post).status, 'duplicate');
  assert.equal(repo.getSnapshot().reviewCards.length, 1); assert.equal(syncs, 1);
  const Data = require('../public/practice-data.js');
  assert.equal(Data.validatePractice(repo.getSnapshot()), true);
  const invalid = repo.getSnapshot(); invalid.reviewCards[0].sourceCommunityPostId = 42;
  assert.equal(Data.validatePractice(invalid), false);
});
test('community sources survive backup round trips and invalid imported source IDs perform zero writes', () => {
  const Data = require('../public/practice-data.js'), { create } = require('../public/practice-repository.js');
  let writes = 0, otherWrites = 0;
  const repo = create({ load: () => ({ history: [] }), write: () => { writes++; }, readRaw: () => '{}', restoreRaw() {} });
  repo.saveCommunityPost(post);
  const backup = Data.buildBackup(repo.getSnapshot(), { projects: [{ id: 'p' }], activeId: 'p' }, 'en-US');
  const parsed = Data.parseBackup(JSON.stringify(backup));
  assert.equal(parsed.payload.data.practice.reviewCards[0].sourceCommunityPostId, post.id);
  const invalid = structuredClone(parsed.payload.data.practice); invalid.reviewCards[0].sourceCommunityPostId = 'not-an-id';
  const before = repo.getSnapshot(), count = writes;
  assert.throws(() => repo.replaceFromImport(invalid, () => { otherWrites++; }), /Invalid practice replacement/);
  assert.equal(writes, count); assert.equal(otherWrites, 0); assert.deepEqual(repo.getSnapshot(), before);
});
