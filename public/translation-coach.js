(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./review-cards.js'));
  } else root.TranslationCoach = factory(root.ReviewCards);
})(globalThis, function (reviewCards) {
  const languages = new Set(['zh-TW', 'en-US', 'ja-JP', 'ar']);
  const styles = new Set(['formal', 'conversational', 'concise']);
  const points = value => [...value].length;

  function validateResult(value, targetLanguage) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1
      || value.targetLanguage !== targetLanguage || !Array.isArray(value.variants) || value.variants.length !== 3) {
      throw new Error('invalid_translation_result');
    }
    const seen = new Set(), variants = value.variants.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !styles.has(item.style)
        || seen.has(item.style) || typeof item.text !== 'string' || !item.text.trim()
        || points(item.text) > 1200 || typeof item.note !== 'string' || !item.note.trim()
        || points(item.note) > 200 || Object.keys(item).some(key => !['style', 'text', 'note'].includes(key))) {
        throw new Error('invalid_translation_result');
      }
      seen.add(item.style);
      return { style: item.style, text: item.text.trim(), note: item.note.trim() };
    });
    if (seen.size !== 3 || variants.every(item => item.text === variants[0].text)) {
      throw new Error('invalid_translation_result');
    }
    return { version: 1, targetLanguage, variants };
  }

  function createCardDraft({ sourceText, variant, targetLanguage, explanationLocale, makeId,
    topic = 'Everywhere', question = 'Translation' }) {
    if (!languages.has(targetLanguage) || !languages.has(explanationLocale) || !styles.has(variant?.style)) {
      throw new TypeError('Invalid translation card');
    }
    return reviewCards.createCardDraft({ id: makeId(), sourceType: 'translation',
      language: targetLanguage, topic, question, label: variant.style,
      before: sourceText.trim(), after: variant.text.trim(),
      extra: { translationStyle: variant.style, translationNote: variant.note.trim(),
        explanationLanguage: explanationLocale } });
  }

  return { validateResult, createCardDraft };
});
