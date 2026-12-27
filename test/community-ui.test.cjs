const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Element } = require('./helpers/frontend.cjs');
const { createCommunityController } = require('../public/community-ui.js');
const { create } = require('../public/practice-repository.js');
const post = { id: '11111111-1111-4111-8111-111111111111', created_at: '2026-12-26T00:00:00Z', title: 'Title', before: 'Old', after: 'New',
  language: 'en-US', tags: [], grammarIssue: '', grammarExplanation: '', grammarRule: '', grammarExample: '', topic: '', question: '',
  author_name: null, like_count: 0, save_count: 0, is_owner: false, liked: false, saved: false };
function fixture(signedIn = true) {
  const nodes = new Map(), calls = [], messages = [];
  const $ = id => { if (!nodes.has(id)) nodes.set(id, new Element()); return nodes.get(id); };
  const document = { getElementById: $, createElement: tag => new Element(tag), createTextNode: text => ({ textContent: text }), querySelectorAll: () => [] };
  let session = signedIn ? { user: { id: 'owner' } } : null, auth, unsubscribed = 0;
  const adapter = { session: async () => session, watchSession: handler => { auth = handler; return () => { unsubscribed++; }; },
    profile: async () => null, setProfile: async (...args) => { calls.push(['profile', ...args]); },
    publish: async value => { calls.push(['publish', value]); return post; }, list: async page => { calls.push(['list', page]); return []; },
    get: async () => post, save: async () => ({ post, reward: 20, already: false }), like: async (_id, liked) => ({ ...post, liked }),
    report: async () => true, withdraw: async () => true };
  let writes = 0, fail = false;
  const repository = create({ load: () => ({ history: [] }), write: () => { if (fail) throw Error('quota'); writes++; } });
  const c = createCommunityController({ document, adapter, repository, t: key => key, toast: text => messages.push(text),
    onSignIn() {}, onSaved() {}, navigate() {}, confirm: () => true, schedule: fn => fn() });
  return { c, $, adapter, calls, messages, repository, writes: () => writes, fail: () => { fail = true; },
    setSession(next) { session = next; auth(next); }, unsubscribed: () => unsubscribed };
}
test('guests cannot open a publishing preview or send community requests', async () => {
  const f = fixture(false); await f.c.initialize(); await f.c.openShare(post);
  assert.equal(Boolean(f.$('communityShareDialog').open), false); assert.equal(f.calls.length, 0);
  assert.equal(f.messages.at(-1), 'community.signInRequired'); f.c.dispose();
});

test('list and detail show labeled sentence comparisons; older summaries keep the original visible', async () => {
  const f = fixture();
  f.adapter.list = async () => [{ ...post, excerpt: post.before }];
  f.adapter.get = async () => ({ ...post, grammarExplanation: 'A grammar note' });
  await f.c.initialize(); await f.c.load();
  const article = f.$('communityList').children[0];
  const comparison = article.children.find(node => node.className?.includes('comparison-card'));
  assert.ok(comparison);
  assert.equal(comparison.children[0].children[0].textContent, 'community.field.before');
  assert.equal(comparison.children[0].children[1].textContent, 'Old');
  assert.equal(comparison.children[1].children[1].textContent, 'New');
  await f.c.openPost(post.id);
  const detail = f.$('communityDetailBody').children;
  assert.ok(detail[0].className.includes('comparison-card'));
  assert.equal(detail[0].children[1].children[1].textContent, 'New');
  assert.equal(detail[1].children[1].textContent, 'A grammar note');
  f.adapter.list = async () => [{ id: post.id, title: post.title, excerpt: 'Older original', language: post.language }];
  await f.c.load();
  const legacy = f.$('communityList').children[0].children.find(node => node.className?.includes('comparison-card'));
  assert.equal(legacy.children[0].children[1].textContent, 'Older original');
  assert.equal(legacy.children.length, 1);
  f.c.dispose();
});
test('a preview defaults private questions off, detects personal data and sends only after explicit confirmation', async () => {
  const f = fixture(); await f.c.initialize();
  await f.c.openShare({ ...post, before: 'Contact ada@example.com', topic: 'Private', question: 'Private?', answer: 'Do not share' });
  assert.equal(f.$('communityShareDialog').open, true);
  assert.equal(f.$('communityField_question').value, ''); assert.equal(f.calls.length, 0);
  assert.ok(f.$('communityPrivacy').children.length > 0);
  await f.c.publish(); assert.equal(f.calls.length, 0);
  f.$('communityNickname').value = 'Learner'; f.$('communityRules').checked = true;
  await f.c.publish();
  assert.equal(f.calls[1][0], 'publish'); assert.equal(f.calls[1][1].topic, '');
  assert.equal('answer' in f.calls[1][1], false); assert.equal(f.$('communityShareDialog').open, false);
  f.c.dispose();
});
test('forum pagination, detail likes and saved copies keep local data authoritative and reject duplicate saves', async () => {
  const f = fixture(); await f.c.initialize();
  await f.c.load(1); assert.deepEqual(f.calls[0], ['list', 1]);
  await f.c.openPost(post.id); await f.c.like();
  assert.equal(f.$('communityLike').textContent, 'community.unlike');
  await f.c.like(); assert.equal(f.$('communityLike').textContent, 'community.like');
  await f.c.save(); await f.c.save();
  assert.equal(f.repository.getSnapshot().reviewCards.length, 1); assert.equal(f.writes(), 1);
  assert.equal(f.$('communitySave').disabled, true); f.c.dispose();
});
test('local save failure is retryable without reporting success', async () => {
  const f = fixture(); await f.c.initialize(); await f.c.openPost(post.id); f.fail(); await f.c.save();
  assert.equal(f.repository.getSnapshot().reviewCards.length, 0);
  assert.equal(f.$('communityDetailStatus').textContent, 'community.saveFailed'); f.c.dispose();
});
test('account changes and dispose reject pending results and unsubscribe without duplicate handlers', async () => {
  const f = fixture(); await f.c.initialize(); await f.c.initialize();
  let resolve; f.adapter.list = () => new Promise(done => { resolve = done; });
  const running = f.c.load(); for (let n = 0; n < 6; n++) await Promise.resolve();
  f.setSession({ user: { id: 'next-owner' } }); resolve([]); await running;
  assert.equal(f.$('communityList').children.length, 0);
  let finish; f.adapter.profile = () => new Promise(done => { finish = done; });
  const opening = f.c.openShare(post); for (let n = 0; n < 6; n++) await Promise.resolve();
  f.c.dispose(); finish({ nickname: 'Old', anonymous: false, rules_accepted: true }); await opening;
  assert.equal(f.$('communityShareDialog').open, false); assert.equal(f.unsubscribed(), 1);
  f.$('communityPublish').click(); assert.equal(f.writes(), 0);
});
test('repeated loads share one request and account switches discard a pending save before local persistence', async () => {
  const f = fixture(); await f.c.initialize();
  await Promise.all([f.c.load(), f.c.load()]); assert.equal(f.calls.filter(([name]) => name === 'list').length, 1);
  await f.c.openPost(post.id);
  let finish; f.adapter.save = () => new Promise(done => { finish = done; });
  const saving = f.c.save(); f.setSession(null); finish({ post, reward: 20, already: false }); await saving;
  assert.equal(f.writes(), 0); assert.equal(f.$('communityDetailDialog').open, false);
  f.c.dispose();
});
test('an account switch after profile submission prevents publishing the previous preview', async () => {
  const f = fixture(); await f.c.initialize(); await f.c.openShare(post);
  f.$('communityNickname').value = 'Name'; f.$('communityRules').checked = true;
  let finish; f.adapter.setProfile = () => new Promise(done => { finish = done; });
  const publishing = f.c.publish(); f.setSession({ user: { id: 'new-owner' } }); finish(); await publishing;
  assert.equal(f.calls.filter(([name]) => name === 'publish').length, 0);
  assert.equal(f.$('communityField_before').value, ''); f.c.dispose();
});
test('data replacement during a save discards its old local commit, while reports and owner withdrawal remain available', async () => {
  const f = fixture(); f.adapter.get = async () => ({ ...post, is_owner: true }); await f.c.initialize(); await f.c.openPost(post.id);
  let finish; f.adapter.save = () => new Promise(done => { finish = done; });
  const saving = f.c.save(); f.repository.restoreRemote({ history: [] });
  finish({ post, reward: 20, already: false }); await saving;
  assert.equal(f.repository.getSnapshot().reviewCards.length, 0);
  f.$('communityReportReason').value = 'Please moderate'; await f.c.report();
  assert.equal(f.$('communityDetailStatus').textContent, 'community.reported');
  await f.c.withdraw(); assert.equal(f.$('communityDetailDialog').open, false); f.c.dispose();
});
test('an already queued auth notification cannot revive a disposed controller', async () => {
  const f = fixture(); await f.c.initialize(); f.c.dispose();
  f.setSession({ user: { id: 'late-owner' } });
  assert.equal(f.$('communitySignIn').classList.contains('hidden'), false);
  assert.equal(f.$('communityPublish').disabled, true);
});
