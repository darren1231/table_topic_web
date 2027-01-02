const { test, expect } = require('./fixtures.cjs');
const { prepare } = require('./flows.cjs');
const id = '10000000-0000-4000-8000-000000000001';
const initial = () => ({ id, title: 'A learning tip', before: 'Original example', after: 'An improved example',
  language: 'en-US', tags: ['opening'], topic: '', question: '', grammarIssue: '', grammarExplanation: 'Explain one detail.',
  grammarRule: '', grammarExample: '', created_at: '2026-12-26T00:00:00Z', author_name: 'Learner',
  is_owner: false, like_count: 0, save_count: 0, liked: false, saved: false });
function mocks(sandbox) {
  let post = initial(), profile = null, published = null, reported = null;
  const summary = () => ({ id: post.id, title: post.title, excerpt: Array.from(post.before).slice(0, 120).join(''),
    after: Array.from(post.after).slice(0, 120).join(''), created_at: post.created_at,
    language: post.language, author_name: post.author_name, like_count: post.like_count, save_count: post.save_count });
  sandbox.handleRpc('community_profile', () => ({ body: profile }));
  sandbox.handleRpc('community_set_profile', request => {
    const p = request.postDataJSON(); profile = { nickname: p.p_nickname, anonymous: p.p_anonymous, rules_accepted: p.p_accept_rules };
    return { body: profile };
  });
  sandbox.handleRpc('community_publish', request => {
    published = request.postDataJSON().p_content; post = { ...post, ...published, is_owner: true, author_name: profile.anonymous ? null : profile.nickname };
    return { body: post };
  });
  sandbox.handleRpc('community_list', request => ({ body: request.postDataJSON().p_page === 0 ? [summary()] : [] }));
  sandbox.handleRpc('community_get', () => ({ body: post }));
  sandbox.handleRpc('community_save', () => {
    const already = post.saved; post = { ...post, saved: true, save_count: 1 };
    return { body: { post, already, reward: already || post.is_owner ? 0 : 20 } };
  });
  sandbox.handleRpc('community_like', request => {
    const liked = request.postDataJSON().p_liked; post = { ...post, liked, like_count: liked ? 1 : 0 }; return { body: post };
  });
  sandbox.handleRpc('community_report', request => { reported = request.postDataJSON(); return { body: true }; });
  sandbox.mockRpc('community_withdraw', true);
  return { published: () => published, reported: () => reported, summary, setPost(value) { post = { ...post, ...value }; } };
}
async function seedCard(page) {
  await page.evaluate(() => {
    practiceRepository.addReviewCard({ id: 'private-card', language: 'en-US', sourceType: 'practice',
      before: 'Email ada@example.com', after: 'Use one concrete example.', tags: ['opening'],
      topic: 'PRIVATE TOPIC', question: 'PRIVATE QUESTION', sourceHistoryId: 'private-history',
      introducedAt: null, dueAt: null, status: 'active', createdAt: '2026-12-20T00:00:00Z' });
  });
}
test('sharing previews personal data and excludes private source context until confirmed', async ({ signedInPage: page, sandbox }, testInfo) => {
  const server = mocks(sandbox); await prepare(page); await seedCard(page);
  await page.locator('#reviewNavButton').click();
  await expect(page.locator('#reviewLibrary [data-library-share]')).toHaveCount(1);
  await page.locator('#reviewShareButton').click();
  await expect(page.locator('#communityShareDialog')).toBeVisible();
  await expect(page.locator('#communityPrivacy mark')).toHaveText('ada@example.com');
  await expect(page.locator('#communityIncludeQuestion')).not.toBeChecked();
  await expect(page.locator('#communityField_question')).toHaveValue('');
  expect(server.published()).toBeNull();
  await page.locator('#communityIncludeQuestion').check();
  await expect(page.locator('#communityField_question')).toHaveValue('PRIVATE QUESTION');
  await page.locator('#communityIncludeQuestion').uncheck();
  await page.locator('#communityNickname').fill('Learning friend');
  await page.locator('#communityRules').check();
  await expect(page.locator('#communityPublish')).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('community-preview.png') });
  await page.locator('#communityPublish').click();
  await expect(page.locator('#communityShareDialog')).not.toBeVisible();
  await expect(page.locator('#communityView')).toBeVisible();
  expect(server.published()).toMatchObject({ before: 'Email ada@example.com', topic: '', question: '' });
  expect(JSON.stringify(server.published())).not.toContain('private-history');
  expect(JSON.stringify(server.published())).not.toContain('PRIVATE');
  expect(JSON.stringify(server.published())).not.toContain('speaker@example.invalid');
});
test('forum loads summaries first, then saves a validated new card, toggles likes and reports', async ({ signedInPage: page, sandbox }, testInfo) => {
  const server = mocks(sandbox); server.setPost({ before: '原句' }); await prepare(page);
  await page.locator('#communityEntry').click();
  await expect(page.locator('#communityList [data-community-post]')).toHaveCount(1);
  const preview = page.locator('#communityList .comparison-card');
  await expect(preview.locator('.sentence-before')).toContainText('原句');
  await expect(preview.locator('.sentence-after')).toContainText('An improved example');
  await expect(preview.locator('.sentence-tag')).toHaveText(['Original sentence', 'Improved sentence']);
  const beforeBox = await preview.locator('.sentence-before').boundingBox();
  const afterBox = await preview.locator('.sentence-after').boundingBox();
  if (testInfo.project.name === 'webkit-iphone') expect(afterBox.y).toBeGreaterThanOrEqual(beforeBox.y + beforeBox.height - 1);
  else { expect(Math.abs(afterBox.y - beforeBox.y)).toBeLessThan(1); expect(afterBox.x).toBeGreaterThan(beforeBox.x); }
  expect(sandbox.calls.filter(call => call.path.endsWith('/community_get'))).toHaveLength(0);
  await page.locator('#communityList [data-community-post]').click();
  await expect(page.locator('#communityDetailTitle')).toHaveText('A learning tip');
  const detail = page.locator('#communityDetailBody .comparison-card');
  await expect(detail.locator('.sentence-before')).toContainText('原句');
  await expect(detail.locator('.sentence-after')).toContainText('An improved example');
  await expect(detail.locator('.sentence-tag')).toHaveText(['Original sentence', 'Improved sentence']);
  await expect(page.locator('#communityDetailBody')).toContainText('Explain one detail.');
  const grammarBelow = await page.locator('#communityDetailBody').evaluate(body =>
    body.children[1].getBoundingClientRect().top >= body.children[0].getBoundingClientRect().bottom);
  expect(grammarBelow).toBe(true);
  await page.locator('#communitySave').click();
  await expect(page.locator('#communityDetailStatus')).toHaveText('Saved and added to the new-card queue.');
  await expect(page.locator('#communitySave')).toBeDisabled();
  const saved = await page.evaluate(() => practiceRepository.getSnapshot().reviewCards);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ sourceType: 'community', sourceCommunityPostId: id, introducedAt: null, dueAt: null });
  await page.locator('#communityLike').click(); await expect(page.locator('#communityLike')).toHaveText('Unlike');
  await page.locator('#communityLike').click(); await expect(page.locator('#communityLike')).toHaveText('Like');
  await page.locator('#communityReportReason').fill('Please review the personal details.');
  await page.locator('#communityReport').click();
  await expect(page.locator('#communityDetailStatus')).toHaveText('Report sent for moderator review.');
  expect(server.reported().p_post_id).toBe(id);
  await page.screenshot({ path: testInfo.outputPath('community-detail.png') });
  await page.locator('#communityCloseDetail').click();
  await page.locator('#communityView [data-nav="home"]').click(); await page.locator('#reviewNavButton').click();
  await expect(page.locator('#reviewCountNew')).toHaveText('1');
  await page.locator('#languageSelect').selectOption('ja-JP');
  await expect(page.locator('#reviewSession .review-prompt')).toHaveText('原句');
  await page.locator('#revealAnswerButton').click();
  await expect(page.locator('#reviewSession')).toContainText('An improved example');
  await expect(page.locator('#reviewLibrary')).toContainText('原句');
  await expect(page.locator('#reviewLibrary')).toContainText('An improved example');
});

test('older list RPCs without improved excerpts still display the original and open full comparisons', async ({ signedInPage: page, sandbox }) => {
  const server = mocks(sandbox);
  sandbox.handleRpc('community_list', () => {
    const { after, ...legacy } = server.summary(); return { body: [legacy] };
  });
  await prepare(page); await page.locator('#communityEntry').click();
  await expect(page.locator('#communityList .sentence-before')).toContainText('Original example');
  await expect(page.locator('#communityList .sentence-after')).toHaveCount(0);
  await page.locator('#communityList [data-community-post]').click();
  await expect(page.locator('#communityDetailBody .sentence-after')).toContainText('An improved example');
});
test('guests see sign-in guidance and all four forum and guide translations', async ({ guestPage: page, sandbox }) => {
  await prepare(page); await seedCard(page); await page.locator('#reviewNavButton').click();
  await page.locator('#reviewLibrary [data-library-share]').click();
  await expect(page.locator('#communityShareDialog')).not.toBeVisible();
  await expect(page.locator('#toast')).toHaveText('Sign in to share or browse the community.');
  await page.locator('#reviewView [data-nav="home"]').click(); await page.locator('#communityEntry').click();
  for (const [locale, title, share] of [['zh-TW', '社群論壇', '分享'], ['en-US', 'Community forum', 'Share'],
    ['ja-JP', 'コミュニティ掲示板', '共有'], ['ar', 'منتدى المجتمع', 'مشاركة']]) {
    await page.locator('#languageSelect').selectOption(locale);
    await expect(page.locator('#communityView h1')).toHaveText(title);
    await expect(page.locator('#communitySignIn')).toBeVisible();
    await expect(page.locator('#guide-section-7')).toContainText(share);
  }
  expect(sandbox.calls.filter(call => call.path.includes('/community_'))).toHaveLength(0);
});
test('members page through summaries and authors can withdraw their own posts', async ({ signedInPage: page, sandbox }) => {
  const server = mocks(sandbox), ownId = '10000000-0000-4000-8000-000000000021';
  server.setPost({ id: ownId, is_owner: true, title: 'My post' });
  let withdrawn = false;
  sandbox.handleRpc('community_list', request => ({ body: request.postDataJSON().p_page === 0
    ? Array.from({ length: 20 }, (_, n) => ({ ...server.summary(),
      id: `10000000-0000-4000-8000-${String(n + 1).padStart(12, '0')}`, title: `Tip ${n}` }))
    : withdrawn ? [] : [server.summary()] }));
  sandbox.handleRpc('community_withdraw', () => { withdrawn = true; return { body: true }; });
  await prepare(page); await page.locator('#communityEntry').click();
  await expect(page.locator('#communityList [data-community-post]')).toHaveCount(20);
  await page.locator('#communityNext').click(); await expect(page.locator('#communityPage')).toHaveText('2');
  await page.locator('#communityList [data-community-post]').click();
  page.once('dialog', dialog => dialog.accept()); await page.locator('#communityWithdraw').click();
  await expect(page.locator('#communityDetailDialog')).not.toBeVisible();
  await expect(page.locator('#communityList [data-community-post]')).toHaveCount(0);
});
test('moderators load reports on demand and hide a reported post', async ({ signedInPage: page, sandbox }) => {
  sandbox.mockRpc('am_i_admin', true);
  sandbox.mockRpc('admin_list_ai_usage', []); sandbox.mockRpc('admin_list_tokens', []); sandbox.mockRpc('admin_list_feedback', []);
  sandbox.mockRpc('admin_community_reports', [{ id, post_id: id, title: 'Reported post', reason: '<b>Personal details</b>',
    created_at: '2026-12-26T00:00:00Z', status: 'open' }]);
  sandbox.mockRpc('admin_community_hide', true);
  await page.goto('/admin');
  await expect(page.locator('#adminData')).toBeVisible();
  expect(sandbox.calls.filter(call => call.path.endsWith('/admin_community_reports'))).toHaveLength(0);
  await page.locator('a[href="#community"]').click();
  await expect(page.locator('#communityAdminRows')).toContainText('<b>Personal details</b>');
  await expect(page.locator('#communityAdminRows b')).toHaveCount(0);
  await page.locator('[data-community-hide]').click();
  await expect(page.locator('#communityAdminMessage')).toHaveText(require('../public/admin/text.js')['community.hidden']);
});
