const asciiOnlyExceptions = new Set([
  'meta.code', 'meta.htmlLang', 'messages.systemAi.tokens',
  'messages.admin.localeEn', 'messages.adminFeedback.issue',
  'messages.translation.language.enUS', 'messages.cloud.googleCloud'
]);

function isAscii(value) {
  return Array.from(value).every(character => character.codePointAt(0) <= 0x7f);
}

export function findLocaleIntegrityErrors(locale, catalog) {
  const errors = [];
  function visit(value, path = '') {
    if (typeof value === 'string') {
      if (value.includes('\uFFFD')) errors.push(`${path}: contains U+FFFD replacement character`);
      if (/\?{2,}/u.test(value)) errors.push(`${path}: contains repeated question marks`);
      if (['zh-TW', 'ja-JP', 'ar'].includes(locale) && isAscii(value)
        && !asciiOnlyExceptions.has(path)) {
        errors.push(`${path}: contains no ${locale} native script`);
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`));
      return;
    }
    if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) visit(item, path ? `${path}.${key}` : key);
    }
  }
  visit(catalog);
  return errors;
}
