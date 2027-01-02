(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./review-cards.js'));
  } else root.TranslationCoach = factory(root.ReviewCards);
})(globalThis, function (reviewCards) {
  const languages = new Set(['zh-TW', 'en-US', 'ja-JP', 'ar']);
  const styles = new Set(['formal', 'conversational', 'concise']);
  const points = value => [...value].length;

  function validateSegments(segments) {
    if (!Array.isArray(segments) || segments.length < 1 || segments.length > 20) {
      throw new Error('invalid_translation_result');
    }
    return segments.map(segment => {
      if (!segment || typeof segment !== 'object' || Array.isArray(segment)
        || typeof segment.source !== 'string' || !segment.source.trim() || points(segment.source) > 300
        || typeof segment.target !== 'string' || !segment.target.trim() || points(segment.target) > 1200
        || Object.keys(segment).some(key => !['source', 'target'].includes(key))) {
        throw new Error('invalid_translation_result');
      }
      return { source: segment.source.trim(), target: segment.target.trim() };
    });
  }

  function validateResult(value, targetLanguage) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1
      || value.targetLanguage !== targetLanguage || !Array.isArray(value.variants) || value.variants.length !== 3) {
      throw new Error('invalid_translation_result');
    }
    const seen = new Set(), variants = value.variants.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !styles.has(item.style)
        || seen.has(item.style) || typeof item.text !== 'string' || !item.text.trim()
        || points(item.text) > 1200 || typeof item.note !== 'string' || !item.note.trim()
        || points(item.note) > 200 || Object.keys(item).some(key => !['style', 'text', 'note', 'segments'].includes(key))) {
        throw new Error('invalid_translation_result');
      }
      seen.add(item.style);
      return { style: item.style, text: item.text.trim(), note: item.note.trim(),
        ...(Object.hasOwn(item, 'segments') ? { segments: validateSegments(item.segments) } : {}) };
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

  function createSegmentDrafts({ sourceText, variant, targetLanguage, explanationLocale }) {
    const segments = validateSegments(variant.segments === undefined
      ? [{ source: sourceText, target: variant.text }] : variant.segments);
    return segments.map((segment, segmentIndex) => {
      // Exact, reproducible identity; no random ID or collision-prone content hash.
      const id = 'translation-segment:' + encodeURIComponent(JSON.stringify([
        targetLanguage, variant.style, sourceText.trim(), variant.text.trim(), segmentIndex, segment.source, segment.target,
      ]));
      return { ...createCardDraft({ sourceText: segment.source, variant: { ...variant, text: segment.target },
        targetLanguage, explanationLocale, makeId: () => id }), segmentIndex, segmentCount: segments.length };
    });
  }

  return { validateResult, createCardDraft, createSegmentDrafts };
});
