(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReviewCardPresentation = factory();
})(globalThis, function () {
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);

  function languageLabel(language, labels) {
    return labels[language] || language || '';
  }

  function languageOptions(selected, labels) {
    const options = Object.entries(labels);
    if (selected && !Object.hasOwn(labels, selected)) options.push([selected, selected]);
    return options.map(([value, label]) => `<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('');
  }

  function translationMetaHtml(card, labels) {
    if (card.sourceType !== 'translation') return '';
    const language = labels.languageLabel(card.language);
    const style = labels.styleLabel(card.translationStyle);
    return `<p class="translation-review-meta"><span>${escapeHtml(language)} · ${escapeHtml(style)}</span></p>`;
  }

  function translationNoteHtml(card, labels) {
    if (card.sourceType !== 'translation' || !card.translationNote) return '';
    const note = card.translationNote
      ? `<div class="translation-note"><small>${escapeHtml(labels.noteLabel)}</small><p>${escapeHtml(card.translationNote)}</p></div>`
      : '';
    return note;
  }

  function translationSourceLabel(card, label) {
    return card.sourceType === 'translation'
      ? `<span class="translation-source-badge">${escapeHtml(label)}</span>` : '';
  }

  function reviewSpeechTexts(queue, labels) {
    const clean = values => values.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim());
    return queue.flatMap((card, index) => {
      const body = [];
      if (clean([card.before]).length) body.push(...clean([labels.before, card.before]));
      if (clean([card.after]).length) body.push(...clean([labels.after, card.after]));
      const grammar = clean([card.grammarIssue, card.grammarExplanation, card.grammarRule, card.grammarExample]);
      if (grammar.length) body.push(...clean([labels.grammar]), ...grammar);
      return body.length ? [labels.card.replace('{number}', String(index + 1)), ...body] : [];
    });
  }

  return { reviewSpeechTexts, languageLabel, languageOptions, translationMetaHtml, translationNoteHtml, translationSourceLabel };
});
