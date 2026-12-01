const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('./fixtures.cjs');

function localeMessages(locale) {
  const filename = path.join(__dirname, '../public/locales', `${locale}.json`);
  return JSON.parse(fs.readFileSync(filename, 'utf8')).messages;
}

function sectionNumbers(messages) {
  return [...new Set(Object.keys(messages).flatMap(key => {
    const match = key.match(/^guide\.section(\d+)\.title$/);
    return match ? [Number(match[1])] : [];
  }))].sort((a, b) => a - b);
}

async function sectionByTitle(page, title) {
  const headings = await page.locator('#guideSections > section h2').allTextContents();
  const index = headings.findIndex(text => text.slice(text.indexOf('. ') + 2) === title);
  expect(index, `Guide section exists: ${title}`).toBeGreaterThanOrEqual(0);
  return page.locator('#guideSections > section').nth(index);
}

test('home guide entry is above the heading and contents scroll to the chosen section', async ({ guestPage: page }) => {
  const entry = page.locator('#guideEntry'), heading = page.locator('#homeView h1');
  await expect(entry.locator('#guideEntryTitle')).toHaveText('使用說明書');
  await expect(entry.locator('#guideEntryHint')).toHaveText('第一次使用？3 分鐘看懂怎麼練習');
  await expect(entry).toHaveAttribute('aria-label', '使用說明書');
  const buttonBox = await entry.boundingBox(), headingBox = await heading.boundingBox();
  expect(buttonBox.y + buttonBox.height).toBeLessThanOrEqual(headingBox.y);
  const practiceBox = await page.locator('.entry-grid .entry-card').first().boundingBox();
  expect(Math.abs(buttonBox.width - practiceBox.width)).toBeLessThanOrEqual(1);
  await expect(entry.locator('[aria-hidden="true"]')).toHaveCount(2);
  await entry.click();
  await expect(page).toHaveURL(/#guide$/);
  await expect(page.locator('#guideView')).toBeVisible();
  await expect(page.locator('#guideTitle')).toHaveText('使用說明書');
  const expectedSections = sectionNumbers(localeMessages('zh-TW'));
  await expect(page.locator('#guideSections > section')).toHaveCount(expectedSections.length);
  await expect(page.locator('#guideToc button')).toHaveCount(expectedSections.length);
  await page.locator('#guideToc button').last().click();
  await expect(page.locator(`#guide-section-${expectedSections.at(-1)}`)).toBeInViewport();
  await expect(page).toHaveURL(/#guide$/);
  await expect(page.locator('#guideView')).not.toContainText('guide.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('shared guide hash opens directly and both home buttons and practice action work', async ({ guestPage: page }) => {
  // A shared URL starts a fresh document, rather than a same-document hash change.
  await page.goto('about:blank');
  await page.goto('/#guide');
  await expect(page.locator('#guideView')).toBeVisible();
  await page.locator('#guideBackTop').click();
  await expect(page.locator('#homeView')).toBeVisible();
  await page.locator('#guideEntry').click();
  await page.locator('#guideBackBottom').click();
  await expect(page.locator('#homeView')).toBeVisible();
  await page.locator('#guideEntry').click();
  await page.locator('#guideStart').click();
  await expect(page.locator('#practiceView')).toBeVisible();
  await expect(page.locator('#questionModeButton')).toHaveClass(/active/);
  await expect(page.locator('#topicInput')).toBeVisible();
});

test('guide changes all four languages immediately and uses the actual interface labels', async ({ guestPage: page }, testInfo) => {
  await page.locator('#guideEntry').click();
  const locales = [
    ['zh-TW', '使用說明書', '這個網站能做什麼', '第一次使用？3 分鐘看懂怎麼練習', '隨處翻譯', '加入複習'],
    ['en-US', 'User guide', 'What this website can do', 'New here? Learn to practice in 3 minutes', 'Translate anywhere', 'Add to review'],
    ['ja-JP', '使い方ガイド', 'このサイトでできること', '初めての方へ：3分でわかる練習の始め方', 'どこでも翻訳', '復習に追加'],
    ['ar', 'دليل الاستخدام', 'ما الذي يقدمه هذا الموقع', 'أول زيارة؟ تعلّم كيف تتدرّب في 3 دقائق', 'ترجم أينما كنت', 'أضف إلى المراجعة'],
  ];
  for (const [locale, title, firstHeading, hint, translationTitle, addReview] of locales) {
    const messages = localeMessages(locale);
    await page.locator('#languageSelect').selectOption(locale);
    await expect(page.locator('#guideTitle')).toHaveText(title);
    await expect(page.locator('#guide-section-1 h2')).toHaveText(`1. ${firstHeading}`);
    const translationSection = await sectionByTitle(page, translationTitle);
    const faqSection = await sectionByTitle(page, messages['guide.section12.title']);
    await expect(translationSection).toContainText(addReview);
    await expect(faqSection).toContainText(addReview);
    await expect(page.locator('#guideEntryTitle')).toHaveText(title);
    await expect(page.locator('#guideEntryHint')).toHaveText(hint);
    await expect(page.locator('#guideEntry')).toHaveAttribute('aria-label', title);
    await expect(page.locator('#guideView')).not.toContainText('guide.');
    const label = id => page.locator(`#${id}`).innerText().then(text => text.replace('→', '').trim());
    await expect(page.locator('#guide-section-3')).toContainText(await label('generateButton'));
    await expect(page.locator('#guide-section-3')).toContainText(await label('randomTopicButton'));
    await expect(page.locator('#guide-section-10')).toContainText(await label('exportLocalButton'));
    await expect(page.locator('#guide-section-10')).toContainText(await page.locator('#backupButton strong').innerText());
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('#guideBackTop').click();
    const entry = page.locator('#guideEntry');
    await expect(entry).toBeVisible();
    await expect(entry.locator('#guideEntryHint')).toBeVisible();
    if (testInfo.project.name === 'webkit-iphone') {
      const box = await entry.boundingBox(), viewport = page.viewportSize();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await entry.click();
    await expect(page.locator('#guideView')).toBeVisible();
  }
});

test('guide entry is a keyboard-operable button', async ({ guestPage: page }) => {
  const entry = page.locator('#guideEntry');
  await expect(entry).toHaveJSProperty('tagName', 'BUTTON');
  await entry.focus();
  await expect(entry).toBeFocused();
  await entry.press('Enter');
  await expect(page.locator('#guideView')).toBeVisible();
  await page.locator('#guideBackTop').click();
  await entry.focus();
  await entry.press('Space');
  await expect(page.locator('#guideView')).toBeVisible();
});
