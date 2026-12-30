const { test, expect } = require('./fixtures.cjs');
const fs = require('node:fs');
const messages = JSON.parse(fs.readFileSync('public/locales/en-US.json', 'utf8')).messages;
const appendOnlyNotice = '紀錄無法修改或刪除；調錯時請新增一筆反向調整並寫明原因。';
function setup(sandbox) {
  sandbox.mockRpc('admin_list_ai_usage', []);
  sandbox.mockRpc('admin_list_tokens', []);
  sandbox.mockRpc('admin_list_feedback', []);
  let rows = [
    { user_id: 'a', email: 'alice@example.invalid', spent: '0.2', bonus_credit: '0', base_credit: '1', remaining: '0.8' },
    { user_id: 'b', email: 'bob@example.invalid', spent: '0', bonus_credit: '1', base_credit: '1', remaining: '2' },
  ];
  const history = [];
  sandbox.handleRpc('admin_list_ai_credit', () => ({ body: rows }));
  sandbox.handleRpc('admin_list_ai_credit_adjustments', () => ({ body: history }));
  sandbox.handleRpc('admin_adjust_ai_credit', request => {
    const args = JSON.parse(request.postData());
    const current = rows.find(row => row.user_id === args.p_user_id);
    const remaining = Number(current.remaining) + Number(args.p_credit_usd);
    if (remaining < 0) return { status: 400, body: { code: '22023', message: 'insufficient_ai_credit' } };
    rows = rows.map(row => row === current ? { ...row, bonus_credit: Number(row.bonus_credit) + Number(args.p_credit_usd), remaining } : row);
    history.unshift({ id: 'adjustment', created_at: '2026-12-29T00:00:00Z', admin_email: 'admin@example.invalid',
      email: current.email, credit_usd: args.p_credit_usd, reason: args.p_reason });
    return { body: { id: 'adjustment', remaining } };
  });
}
async function open(page) {
  await page.goto('/admin'); await expect(page.locator('#adminData')).toBeVisible();
  await page.locator('#adminLanguage').selectOption('en-US');
  await expect(page.locator('#adminCreditAppendOnly')).toHaveText(appendOnlyNotice);
  await expect(page.locator('#adminCreditAppendOnly')).not.toHaveAttribute('data-admin-i18n');
  await page.locator('#adminCreditLoad').click();
  await expect(page.locator('#adminCreditRows tr')).toHaveCount(2);
}
test('admin searches, sorts, confirms signed adjustments and reads audit history', async ({ signedInPage: page, sandbox }) => {
  setup(sandbox); await open(page);
  await page.locator('#adminCreditSort').selectOption('desc');
  await expect(page.locator('#adminCreditRows tr').first()).toContainText('bob@example.invalid');
  await page.locator('#adminCreditSearch').fill('ALICE');
  await expect(page.locator('#adminCreditRows tr')).toHaveCount(1);
  await page.locator('#adminCreditRows button').click();
  page.on('dialog', dialog => dialog.accept());
  for (const amount of ['+0.5', '-1.3']) {
    await page.locator('#adminCreditAmount').fill(amount);
    await page.locator('#adminCreditReason').fill('<img src=x> Service recovery');
    await page.locator('#adminCreditSubmit').click();
    await expect(page.locator('#adminCreditMessage')).toHaveText(messages['adminCredit.saved']);
  }
  await expect(page.locator('#adminCreditHistory tr')).toHaveCount(2);
  await expect(page.locator('#adminCreditHistory')).toContainText('admin@example.invalid');
  await expect(page.locator('#adminCreditHistory img')).toHaveCount(0);
  await expect(page.locator('#adminCreditRows')).toContainText('US$0.000000');
  for (const locale of ['zh-TW', 'ja-JP', 'ar']) {
    const m = JSON.parse(fs.readFileSync(`public/locales/${locale}.json`, 'utf8')).messages;
    await page.locator('#adminLanguage').selectOption(locale);
    await expect(page.locator('#adminCreditTitle')).toHaveText(m['adminCredit.title']);
    await expect(page.locator('#adminCreditAppendOnly')).toHaveText(appendOnlyNotice);
  }
  await page.locator('#adminSignOut').click();
  await expect(page.locator('#adminCreditRows tr')).toHaveCount(0);
  await expect(page.locator('#adminCreditHistory tr')).toHaveCount(0);
});
test('admin rejects invalid inputs, can cancel confirmation and sees server deduction rejection', async ({ signedInPage: page, sandbox }) => {
  setup(sandbox); await open(page); await page.locator('#adminCreditRows button').first().click();
  await page.locator('#adminCreditAmount').fill('0.00001'); await page.locator('#adminCreditReason').fill('reason');
  await page.locator('#adminCreditSubmit').click();
  await expect(page.locator('#adminCreditMessage')).toHaveText(messages['adminCredit.invalid']);
  await page.locator('#adminCreditAmount').fill('-1');
  page.once('dialog', dialog => dialog.dismiss()); await page.locator('#adminCreditSubmit').click();
  expect(sandbox.calls.filter(call => call.path.endsWith('/admin_adjust_ai_credit'))).toHaveLength(0);
  page.once('dialog', dialog => dialog.accept()); sandbox.allowConsoleError(/Failed to load resource/);
  await page.locator('#adminCreditSubmit').click();
  await expect(page.locator('#adminCreditMessage')).toHaveText(messages['adminCredit.insufficient']);
});
