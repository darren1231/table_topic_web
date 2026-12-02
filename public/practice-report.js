(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PracticeReport = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function finite(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }
  function renderCoachReportHtml(result, options) {
    const { addedIds = [], labels, escapeHtml, finiteNumber = finite, parseScore = finite } = options;
    const hasAdded = id => addedIds instanceof Set ? addedIds.has(id) : addedIds.includes(id);
    const improvements = (result.improvements || []).map(item =>
      `<article class="improvement-item"><h4>${escapeHtml(item.title || labels.improvementTitle)}`+
      `</h4><p>${escapeHtml(item.detail || '')}</p></article>`).join('');
    const comparisons = (result.comparisons || []).map((item, index) => {
      const id = `${result._historyId || 'pending'}:${index}`;
      const grammar = item.grammarIssue || item.grammarExplanation || item.grammarRule || item.grammarExample;
      const grammarClass = grammar ? item.isGrammarCorrect ? 'grammar-correct' : 'grammar-fix' : '';
      const grammarLabel = grammar ? ` · ${item.isGrammarCorrect ? labels.grammarCorrect : labels.grammarNote}` : '';
      const checked = hasAdded(id) ? 'checked' : '';
      const grammarHtml = grammar ? `<dl class="grammar-explanation integrated-grammar">`+
        `${item.grammarIssue ? `<div><dt>Grammar status</dt><dd>${escapeHtml(item.grammarIssue)}</dd></div>` : ''}`+
        `${item.grammarExplanation ? `<div><dt>Why</dt><dd>${escapeHtml(item.grammarExplanation)}</dd></div>` : ''}`+
        `${item.grammarRule ? `<div><dt>Grammar rule</dt><dd>${escapeHtml(item.grammarRule)}</dd></div>` : ''}`+
        `${item.grammarExample ? `<div><dt>Another example</dt><dd>${escapeHtml(item.grammarExample)}</dd></div>` : ''}</dl>` : '';
      return `<article class="comparison-card ${grammarClass}"><div class="comparison-label">`+
        `<span>${escapeHtml(item.label || labels.comparisonLabel)}${grammarLabel}</span>`+
        `<label class="review-toggle"><input type="checkbox" data-review-index="${index}" ${checked}>`+
        ` <span>${escapeHtml(labels.addToReview)}</span></label></div>`+
        `<div class="sentence-before"><span class="sentence-tag">${escapeHtml(labels.before)}`+
        `</span><span>${escapeHtml(item.before || '')}</span></div>`+
        `<div class="sentence-after"><span class="sentence-tag">${escapeHtml(labels.after)}`+
        `</span><span>${escapeHtml(item.after || '')}</span></div>${grammarHtml}</article>`;
    }).join('');
    const scores = (result.scoreDetails || []).map(item =>
      `<tr><td>${escapeHtml(item.name || labels.scoreItem)}</td><td class="score-old">`+
      `${finiteNumber(parseScore(item.before, result.overall))}`+
      `${item.beforeNote ? `<span class="score-note" title="${escapeHtml(item.beforeNote)}">`+
      `${escapeHtml(labels.originalNote)}</span>` : ''}</td><td class="score-arrow">→</td>`+
      `<td class="score-new">${finiteNumber(parseScore(item.after, result.improvedOverall))}`+
      `${item.afterNote ? `<span class="score-note" title="${escapeHtml(item.afterNote)}">`+
      `${escapeHtml(labels.improvedNote)}</span>` : ''}</td></tr>`).join('');
    const comparisonTitle = labels.english ? 'Sentence Improvement & Grammar' : '原句與優化句對照';
    const rewrittenTitle = labels.rewritten;
    const grammarSection = comparisons ? `<section class="coach-section"><h3 class="coach-title">`+
      `<span>🔁</span> ${escapeHtml(comparisonTitle)}</h3><div class="comparison-list">`+
      `${comparisons}</div></section>` : '';
    const improvementSection = improvements ? `<section class="coach-section"><h3 class="coach-title">`+
      `<span>🛠</span> ${escapeHtml(labels.improvements)}</h3><div class="improvement-list">`+
      `${improvements}</div></section>` : '';
    const scoresSection = scores ? `<section class="coach-section"><h3 class="coach-title">`+
      `<span>🧮</span> ${escapeHtml(labels.scores)}</h3><div class="score-comparison">`+
      `<table class="score-table"><thead><tr><th>${escapeHtml(labels.scoreItem)}</th>`+
      `<th>${escapeHtml(labels.original)}</th><th></th><th>${escapeHtml(labels.improved)}</th></tr>`+
      `</thead><tbody>${scores}</tbody></table></div><div class="overall-upgrade">`+
      `<div><span>${escapeHtml(labels.overall)}</span> <b class="score-old">`+
      `${finiteNumber(result.overall)}</b></div><span>→</span><div><span>${escapeHtml(labels.improved)}`+
      `</span> <b class="score-new">${finiteNumber(result.improvedOverall)}</b></div></div></section>` : '';
    return `<section class="coach-section"><h3 class="coach-title"><span>👏</span> `+
      `${escapeHtml(labels.summary)}</h3><p class="coach-summary">${escapeHtml(result.summary || '')}</p></section>`+
      `${improvementSection}${grammarSection}<section class="coach-section rewritten-section">`+
      `<div class="rewritten-heading"><h3 class="coach-title"><span>🧩</span> `+
      `${escapeHtml(rewrittenTitle)}</h3><div class="speech-actions">`+
      `<button type="button" data-speech-play>▶ ${escapeHtml(labels.listen)}</button>`+
      `<button type="button" data-speech-stop disabled>■ ${escapeHtml(labels.stop)}</button></div></div>`+
      `<div class="speech-options"><label>${escapeHtml(labels.voice)}<select data-speech-voice `+
      `aria-label="${escapeHtml(labels.chooseVoice)}"><option value="">`+
      `${escapeHtml(labels.defaultVoice)}</option></select></label><label>${escapeHtml(labels.speed)}`+
      `<select data-speech-rate aria-label="${escapeHtml(labels.chooseSpeed)}">`+
      `<option value="0.8">0.8×</option><option value="0.9">0.9×</option>`+
      `<option value="1">1.0×</option><option value="1.1">1.1×</option></select></label></div>`+
      `<p class="speech-note">${escapeHtml(labels.speechNote)}</p><div class="rewritten-speech">`+
      `${escapeHtml(result.rewritten || '')}</div></section>${scoresSection}`;
  }
  function renderHistoryDetailHtml(entry, options) {
    const { labels, escapeHtml, finiteNumber = finite } = options;
    const metrics = entry.metrics || {};
    const scores = [[labels.overall, entry.score], [labels.structure, metrics.structure],
      [labels.detail, metrics.detail], [labels.fluency, metrics.fluency]];
    return `<p class="report-question">${escapeHtml(entry.question)}</p><div class="report-scores">`+
      `${scores.map(([label, value]) => `<div class="report-score"><b>`+
      `${value == null ? '--' : finiteNumber(value, '--')}</b><span>${escapeHtml(label)}</span></div>`).join('')}`+
      `</div><h3>${escapeHtml(labels.yourAnswer)}</h3><div class="report-answer">`+
      `${escapeHtml(entry.answer || labels.missingTranscript)}</div>`;
  }
  function renderLegacyFeedbackHtml(metrics, options) {
    const { labels, escapeHtml } = options;
    return `<div class="report-feedback"><article><h4>✓ ${escapeHtml(labels.strength)}</h4><p>`+
      `${escapeHtml(metrics.strength || labels.missingFeedback)}</p></article><article><h4>↗ `+
      `${escapeHtml(labels.improve)}</h4><p>${escapeHtml(metrics.improve || labels.missingFeedback)}`+
      `</p></article></div>`;
  }
  return { renderCoachReportHtml, renderHistoryDetailHtml, renderLegacyFeedbackHtml };
});
