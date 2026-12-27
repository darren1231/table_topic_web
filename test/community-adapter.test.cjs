const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCommunityAdapter } = require('../public/community-adapter.js');
const post = { id: '11111111-1111-4111-8111-111111111111', created_at: '2026-12-26T00:00:00Z', title: 'Title', before: 'Old', after: 'New',
  language: 'en-US', tags: [], grammarIssue: '', grammarExplanation: '', grammarRule: '', grammarExample: '', topic: '', question: '',
  author_name: null, like_count: 0, save_count: 0, is_owner: false, liked: false, saved: false };
test('community adapter uses bounded RPCs and validates complete post results without DOM side effects', async () => {
  const calls = [];
  const adapter = createCommunityAdapter({ client: { rpc: async (name, params) => {
    calls.push([name, params]); return { data: name === 'community_list' ? [] : name === 'community_save' ? { post, reward: 20, already: false } : post };
  } } });
  await adapter.list(2); await adapter.get(post.id); await adapter.save(post.id);
  assert.deepEqual(calls, [['community_list', { p_page: 2 }], ['community_get', { p_post_id: post.id }],
    ['community_save', { p_post_id: post.id, p_saved: true }]]);
  await assert.rejects(adapter.list(-1), { messageKey: 'community.invalid' });
});
test('adapter rejects malformed remote rows and maps errors without exposing upstream details', async () => {
  const invalid = createCommunityAdapter({ client: { rpc: async () => ({ data: { ...post, after: null } }) } });
  await assert.rejects(invalid.get(post.id), { messageKey: 'community.invalidRemote' });
  for (const [code, key] of [['42501', 'community.denied'], ['22023', 'community.invalid'], ['XX000', 'community.network']]) {
    const adapter = createCommunityAdapter({ client: { rpc: async () => ({ error: { code, message: 'SECRET DATABASE DETAIL' } }) } });
    await assert.rejects(adapter.get(post.id), error => error.messageKey === key && !error.message.includes('SECRET'));
  }
});
