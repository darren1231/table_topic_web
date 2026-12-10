const { test } = require('node:test');
const assert = require('node:assert/strict');
const api = require('../public/review-cards.js');
const now = Date.parse('2026-12-10T04:00:00Z');
const queued = Array.from({ length: 25 }, (_, i) => ({ id: String(i), status: 'active',
  language: 'en-US', createdAt: new Date(now + i).toISOString(), introducedAt: null, dueAt: null }));
test('viewing a daily queue consumes no slots and does not mutate cards', () => {
  const before = structuredClone(queued);
  assert.equal(api.todaysNewCards(queued, { now, newCardsPerDay: 2 }).length, 2);
  assert.equal(api.buildReviewQueue(queued, { now: now + 5 * 86400000, newCardsPerDay: 2 }).length, 2);
  assert.deepEqual(api.reviewCounts(queued, { now, newCardsPerDay: 2 }),
    { relearning: 0, review: 0, newToday: 2, queued: 25 });
  assert.deepEqual(queued, before);
});
test('repository introduces on rating, shares quota, persists settings and rolls back failed writes', () => {
  const { create } = require('../public/practice-repository.js');
  let raw, fail = false, syncs = 0;
  const repository = create({ load: () => ({ history: [], reviewCards: queued.map(card => ({ ...card,
    before: 'before', after: 'after' })) }), write: value => { if (fail) throw Error('quota'); raw = value; },
    scheduleSync: () => syncs++ });
  repository.setNewCardsPerDay(2);
  repository.rateCard('0', 'again', { now: () => now, makeId: () => 'event' });
  let saved = repository.getSnapshot();
  assert.equal(saved.reviewCards[0].introducedAt, new Date(now).toISOString());
  assert.equal(saved.reviewCards[0].intervalDays, 0);
  assert.equal(api.todaysNewCards(saved.reviewCards, { now, newCardsPerDay: 2, reviewEvents: saved.reviewEvents }).length, 1);
  const before = structuredClone(saved), beforeRaw = raw, beforeSyncs = syncs;
  fail = true;
  assert.throws(() => repository.setNewCardsPerDay(3), /quota/);
  assert.throws(() => repository.rateCard('1', 'good', { now: () => now }), /quota/);
  assert.deepEqual(repository.getSnapshot(), before);
  assert.equal(raw, beforeRaw); assert.equal(syncs, beforeSyncs);
});
test('legacy migration preserves due state, validates queue backup and defaults invalid limits', () => {
  const data = require('../public/practice-data.js');
  const legacy = { id: 'legacy', before: 'a', after: 'b', language: 'en-US',
    createdAt: '2026-01-01T00:00:00Z', dueAt: '2026-02-01T00:00:00Z' };
  const saved = data.ensureDataSchema({ history: [], reviewCards: [legacy, { ...queued[0], before: 'a', after: 'b' }] });
  assert.equal(legacy.introducedAt, legacy.createdAt);
  assert.equal(legacy.dueAt, '2026-02-01T00:00:00Z');
  assert.equal(saved.reviewSettings.newCardsPerDay, 10);
  assert.equal(data.validatePractice(saved), true);
  assert.equal(data.validatePractice({ ...saved, reviewSettings: { newCardsPerDay: 201 } }), false);
  assert.equal(data.validatePractice({ ...saved, reviewCards: [{ ...saved.reviewCards[1], introducedAt: 'invalid' }] }), false);
});
test('manual card addition fails without publishing and duplicate selection never restores trash implicitly', () => {
  const { create } = require('../public/practice-repository.js');
  const draft = api.createCardDraft({ id: 'h:0', sourceType: 'practice', language: 'en-US',
    before: 'old', after: 'new', extra: { status: 'active', introducedAt: null, dueAt: null } });
  let fail = true, syncs = 0;
  const repository = create({ load: () => ({ history: [] }), write() { if (fail) throw Error('quota'); },
    scheduleSync: () => syncs++ });
  assert.throws(() => repository.addReviewCard(draft), /quota/);
  assert.equal(repository.getSnapshot().reviewCards.length, 0);
  assert.equal(syncs, 0);
  fail = false;
  assert.equal(repository.addReviewCard(draft).status, 'added');
  repository.trashCards(['h:0']);
  assert.equal(repository.addReviewCard(draft).status, 'trashed');
  repository.restoreCards(['h:0']);
  assert.equal(repository.getSnapshot().reviewCards.length, 1);
  assert.equal(repository.getSnapshot().reviewCards[0].status, 'active');
});
test('rating and bulk scheduling return new values without changing caller data', () => {
  const card = { ...queued[0], repetitions: 4, intervalDays: 7 };
  const before = structuredClone(card);
  const outcome = api.rateReview(card, 'again', () => now);
  assert.deepEqual(card, before);
  assert.equal(outcome.card.intervalDays, 0);
  assert.equal(outcome.previousIntervalDays, 7);
  const scheduled = api.bulkSetDueDate([card], new Set([card.id]), '2026-12-12', () => now);
  assert.deepEqual(card, before);
  assert.equal(scheduled[0].introducedAt, new Date(now).toISOString());
});
test('a legacy card created today never consumes a new-card slot on its first rating', () => {
  const { create } = require('../public/practice-repository.js');
  const legacy = { ...queued[0], before: 'a', after: 'b', dueAt: new Date(now).toISOString() };
  delete legacy.introducedAt;
  const repository = create({ load: () => ({ history: [], reviewCards: [legacy, { ...queued[1], before: 'a', after: 'b' }] }), write() {} });
  repository.rateCard('0', 'good', { now: () => now, makeId: () => 'first' });
  const saved = repository.getSnapshot();
  assert.equal(api.todaysNewCards(saved.reviewCards, { now, newCardsPerDay: 1, reviewEvents: saved.reviewEvents }).length, 1);
});
test('queue cards and zero daily settings survive validated backup and repository restore', () => {
  const data = require('../public/practice-data.js');
  const { create } = require('../public/practice-repository.js');
  const saved = { history: [], reviewSettings: { newCardsPerDay: 0 }, reviewCards: [{ ...queued[0], before: 'a', after: 'b' }] };
  const backup = data.buildBackup(saved, { projects: [{ id: 'builtin' }], activeId: 'builtin' }, 'en-US');
  const parsed = data.parseBackup(JSON.stringify(backup));
  assert.ok(parsed);
  const repository = create({ load: () => ({ history: [] }), write() {} });
  repository.restoreRemote(parsed.payload.data.practice);
  assert.equal(repository.getSnapshot().reviewSettings.newCardsPerDay, 0);
  assert.equal(repository.getSnapshot().reviewCards[0].dueAt, null);
  for (const invalid of [{ ...saved, reviewSettings: { newCardsPerDay: '2' } },
    { ...saved, reviewCards: [{ ...saved.reviewCards[0], dueAt: '2026-12-10T00:00:00Z' }] }]) {
    assert.throws(() => repository.restoreRemote(invalid), /Invalid/);
  }
  assert.equal(repository.getSnapshot().reviewSettings.newCardsPerDay, 0);
});
test('saving analysis history creates no cards and retains failure consistency', () => {
  const { create } = require('../public/practice-repository.js');
  let fail = true, syncs = 0;
  const repository = create({ load: () => ({ history: [] }), write() { if (fail) throw Error('quota'); },
    scheduleSync: () => syncs++ });
  const entry = { id: 'analysis', language: 'en-US', metrics: { comparisons: [{ before: 'a', after: 'b' }] } };
  assert.throws(() => repository.addHistory(entry), /quota/);
  assert.equal(repository.getSnapshot().history.length, 0);
  assert.equal(repository.getSnapshot().reviewCards.length, 0);
  assert.equal(syncs, 0);
  fail = false;
  repository.addHistory(entry);
  assert.equal(repository.getSnapshot().history.length, 1);
  assert.equal(repository.getSnapshot().reviewCards.length, 0);
  assert.equal(syncs, 1);
});
test('explicit editor scheduling introduces a queued card without using a first-rating slot', () => {
  const { create } = require('../public/practice-repository.js');
  const repository = create({ load: () => ({ history: [], reviewCards: queued.slice(0, 2).map(card => ({ ...card,
    before: 'a', after: 'b' })) }), write() {} });
  repository.updateCard('0', { dueAt: '2026-12-12T00:00:00Z' }, { now: () => now });
  const saved = repository.getSnapshot();
  assert.equal(saved.reviewCards[0].introducedAt, new Date(now).toISOString());
  assert.equal(api.todaysNewCards(saved.reviewCards, { now, newCardsPerDay: 1, reviewEvents: saved.reviewEvents }).length, 1);
});
