const { test, expect } = require('./fixtures.cjs');
const { prepare, openMenu } = require('./flows.cjs');

test('switching to Traditional Chinese redraws the current recording status', async ({
  signedInPage: page
}, testInfo) => {
  await prepare(page);
  await openMenu(page, 'openAiSettingsButton');
  await page.locator('#smartCorrectionInput').uncheck();
  await page.locator('#transcriptionModeSelect').selectOption('api');
  await page.locator('#saveProjectButton').click();
  await page.locator('[data-practice-flow="manuscript"]').click();
  await page.locator('#languageSelect').selectOption('ar');
  await page.locator('#restartRecordButton').click();
  await expect(page.locator('#recordStatus')).toContainText('تم مسح المحتوى');
  await page.locator('#languageSelect').selectOption('zh-TW');
  await expect(page.locator('#resumeRecordLabel')).toHaveText('開始錄音');
  await page.screenshot({ path: testInfo.outputPath('recording-status-zh-TW.png'), fullPage: true });
  await expect(page.locator('#recordStatus')).toHaveText('內容已清除，按「開始錄音」重新開始');
});
