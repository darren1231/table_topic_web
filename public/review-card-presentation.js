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

  return { languageLabel, languageOptions, translationMetaHtml, translationNoteHtml, translationSourceLabel };
});
