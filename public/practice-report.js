(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./review-cards.js'));
  else root.PracticeReport = factory(root.ReviewCards);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (ReviewCards) {
  function finite(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }
  function labels(ui, language) {
    return {
      english: language === 'en-US',
      improvementTitle: '改善重點', comparisonLabel: '句子優化',
      addToReview: ui('加入複習', 'Add to review'), before: ui('原句', 'Before'),
      after: ui('改後', 'After'), grammarCorrect: 'Grammar correct', grammarNote: 'Grammar note',
      originalNote: '原稿說明', improvedNote: '改後說明', summary: '教練總評',
      improvements: '逐點改進', comparisons: '原句與優化句對照', rewritten: '改進後的完整 1–2 分鐘稿',
      advicePlay: ui('播放全部建議', 'Play all advice'),
      adviceNote: ui('將先朗讀標題與「原句／改善句」提示，停頓後再播放內容；完整稿另行播放。',
        'Reads headings and the labels “Original sentence” and “Improved sentence”, pausing before each passage. Play the manuscript separately.'),
      listen: ui('聆聽文章', 'Listen'), stop: ui('停止', 'Stop'), voice: ui('語音', 'Voice'),
      chooseVoice: ui('選擇朗讀語音', 'Choose reading voice'),
      defaultVoice: ui('裝置預設語音', 'Device default'), speed: ui('速度', 'Speed'),
      chooseSpeed: ui('選擇朗讀速度', 'Choose reading speed'),
      speechNote: ui('自然度取決於裝置已安裝的語音；可嘗試名稱含 Natural、Enhanced 或 Premium 的語音。全程不呼叫 AI 或 API。',
        'Naturalness depends on voices installed on your device. Try a voice named Natural, Enhanced, or Premium. No AI or API call is made.'),
      scores: '分項評分', scoreItem: '評分項目', original: '原稿', improved: '改進後',
      overall: '整體', structure: '結構', detail: '具體', fluency: '流暢',
      yourAnswer: '你的回答', missingTranscript: '舊紀錄沒有保存逐字稿',
      strength: '做得好的地方', improve: '改善方式', missingFeedback: '舊紀錄沒有保存這項回饋'
    };
  }
  function adviceTexts(result, spokenLabels = { summary: '教練總評', improvements: '逐點改進',
    comparisons: '原句與優化句對照', before: '原句', after: '改善句', grammar: '文法說明' }) {
    const clean = values => values.filter(text => typeof text === 'string' && text.trim()).map(text => text.trim());
    const texts = [];
    const section = (heading, values) => { if (values.length) texts.push(...clean([heading]), ...values); };
    section(spokenLabels.summary, clean([result.summary]));
    section(spokenLabels.improvements, clean((result.improvements || []).flatMap(item => [item.title, item.detail])));
    const comparisons = ReviewCards.analysisPairs(result).flatMap(item => {
      const body = [];
      if (clean([item.before]).length) body.push(...clean([spokenLabels.before, item.before]));
      if (clean([item.after]).length) body.push(...clean([spokenLabels.after, item.after]));
      const grammar = clean([item.grammarIssue, item.grammarExplanation, item.grammarRule, item.grammarExample]);
      if (grammar.length) body.push(...clean([spokenLabels.grammar]), ...grammar);
      return body.length ? [...clean([item.label]), ...body] : [];
    });
    section(spokenLabels.comparisons, comparisons);
    return texts;
  }
  function renderCoachReportHtml(result, options) {
    const { addedIds = [], labels, speechLabels, speechInfo, escapeHtml,
      finiteNumber = finite, parseScore = finite } = options;
    const hasAdded = id => addedIds instanceof Set ? addedIds.has(id) : addedIds.includes(id);
    const improvements = (result.improvements || []).map(item =>
      `<article class="improvement-item"><h4>${escapeHtml(item.title || labels.improvementTitle)}`+
      `</h4><p>${escapeHtml(item.detail || '')}</p></article>`).join('');
    const comparisons = ReviewCards.analysisPairs(result).map(item => {
      const index = item.reviewIndex;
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
    const speechSection = renderSpeechMetricsHtml(speechInfo?.speechMetrics,
      speechInfo?.comparison, speechLabels, escapeHtml);
    return `<section class="coach-section"><div class="advice-heading"><h3 class="coach-title"><span>👏</span> `+
      `${escapeHtml(labels.summary)}</h3><div class="advice-actions">`+
      `<button type="button" data-advice-play>▶ ${escapeHtml(labels.advicePlay)}</button>`+
      `<button type="button" data-advice-stop disabled>■ ${escapeHtml(labels.stop)}</button></div></div>`+
      `<p class="speech-note">${escapeHtml(labels.adviceNote)}</p>`+
      `<p class="coach-summary">${escapeHtml(result.summary || '')}</p></section>`+
      `${speechSection}${improvementSection}${grammarSection}<section class="coach-section rewritten-section">`+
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
    const { labels, speechLabels, escapeHtml, finiteNumber = finite } = options;
    const metrics = entry.metrics || {};
    const scores = [[labels.overall, entry.score], [labels.structure, metrics.structure],
      [labels.detail, metrics.detail], [labels.fluency, metrics.fluency]];
    return `<p class="report-question">${escapeHtml(entry.question)}</p><div class="report-scores">`+
      `${scores.map(([label, value]) => `<div class="report-score"><b>`+
      `${value == null ? '--' : finiteNumber(value, '--')}</b><span>${escapeHtml(label)}</span></div>`).join('')}`+
      `</div><h3>${escapeHtml(labels.yourAnswer)}</h3><div class="report-answer">`+
      `${escapeHtml(entry.answer || labels.missingTranscript)}</div>`+
      `${renderSpeechMetricsHtml(entry.speechMetrics, null, speechLabels, escapeHtml)}`;
  }
  function renderSpeechMetricsHtml(metrics, comparison, labels, escapeHtml) {
    if (!metrics || !labels) return '';
    const details = Object.entries(metrics.fillers || {}).filter(([, count]) => count > 0)
      .map(([word, count]) => `${escapeHtml(word)}: ${count}`).join(', ') || '—';
    const unit = metrics.rateUnit === 'characters-per-minute'
      ? labels.charactersPerMinute : labels.wordsPerMinute;
    const rate = metrics.rate == null ? '—' : `${metrics.rate} ${escapeHtml(unit)}`;
    let change = '';
    if (comparison?.fillerDifference > 0) change = labels.comparedFewer.replace('{count}', comparison.fillerDifference);
    else if (comparison?.fillerDifference < 0) change = labels.comparedMore.replace('{count}', -comparison.fillerDifference);
    else if (comparison?.fillerDifference === 0) change = labels.sameAsAverage;
    const averageRate = comparison?.rateAverage == null ? ''
      : `<p>${escapeHtml(labels.average)}: ${Math.round(comparison.rateAverage)} ${escapeHtml(unit)}</p>`;
    return `<section class="coach-section speech-metrics"><h3>${escapeHtml(labels.title)}</h3>`+
      `<p>${escapeHtml(labels.fillerTotal)}: ${metrics.fillerTotal}</p>`+
      `<p>${escapeHtml(labels.fillerDetails)}: ${details}</p>`+
      `<p>${escapeHtml(labels.rate)}: ${rate}</p>${averageRate}`+
      `${change ? `<p>${escapeHtml(change)}</p>` : ''}</section>`;
  }
  function renderLegacyFeedbackHtml(metrics, options) {
    const { labels, escapeHtml } = options;
    return `<div class="report-feedback"><article><h4>✓ ${escapeHtml(labels.strength)}</h4><p>`+
      `${escapeHtml(metrics.strength || labels.missingFeedback)}</p></article><article><h4>↗ `+
      `${escapeHtml(labels.improve)}</h4><p>${escapeHtml(metrics.improve || labels.missingFeedback)}`+
      `</p></article></div>`;
  }
  return { adviceTexts, labels, renderCoachReportHtml, renderHistoryDetailHtml, renderLegacyFeedbackHtml };
});
