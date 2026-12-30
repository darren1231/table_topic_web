const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('admin HTML and all panel text keys exist in one immutable Chinese table', () => {
  const text = require('../public/admin/text.js');
  assert.ok(Object.isFrozen(text));
  for (const file of fs.readdirSync('public/admin').filter(file => file !== 'text.js')) {
    const source = fs.readFileSync(path.join('public/admin', file), 'utf8');
    const keys = [...source.matchAll(/['"]((?:admin|adminCredit|adminFeedback|feedbackIssue|community|feedback|shell)\.[A-Za-z]+)['"]/g)];
    for (const [, key] of keys) assert.ok(typeof text[key] === 'string' && text[key].trim(), `${file}: ${key}`);
    assert.ok(!/[\u3400-\u9fff]/u.test(source), `${file} embeds Chinese outside text.js`);
  }
  for (const suffix of ['view', 'userAgent', 'language', 'appVersion', 'submittedAt']) assert.ok(text[`adminFeedback.${suffix}`]);
  for (const id of ['usage', 'tokens', 'feedback', 'credit', 'community']) assert.ok(text[`shell.${id}Description`]);
  for (const suffix of ['invalidTitle', 'invalidBody', 'invalidLabels', 'missingDisclaimer', 'containsEmail', 'reservedMarker',
    'notConfigured', 'pending', 'alreadyCreated', 'retry', 'signInRequired', 'failed']) assert.ok(text[`feedbackIssue.${suffix}`]);
});
test('admin page uses absolute local assets and main site has no admin link', () => {
  const html = fs.readFileSync('public/admin/index.html', 'utf8');
  for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.match(url, /^(?:\/|https:\/\/|#)/);
  assert.ok(!html.includes('i18n.js')); assert.ok(!html.includes('adminLanguage'));
  assert.ok(!/href=["'][^"']*admin/.test(fs.readFileSync('public/index.html', 'utf8')));
});
