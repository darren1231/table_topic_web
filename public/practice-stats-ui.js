(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PracticeStatsUI = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function createPracticeStatsController({ document, stats, getHistory, getLocale, ui, t = key => key,
    escapeHtml, finiteNumber, calculateStreaks, localDateKey, safeDataId, now = () => new Date(),
    openHistory, startPractice }) {
    let calendarMonth = new Date(now().getFullYear(), now().getMonth(), 1);
    let calendarLanguage = 'all', trendLanguage = 'all', trendPeriod = '10', initialized = false;
    let startButtons = [];
    function $(selector) { return document.querySelector(selector); }
    function setCalendarLanguage(language) {
      calendarLanguage = language;
      $('#dayDetailPanel')?.classList.add('hidden');
      renderCalendar();
    }
    function shiftMonth(amount) {
      calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + amount, 1);
      renderCalendar();
    }
    function getTrendEntries() { return stats.trendEntries(getHistory(), trendLanguage, trendPeriod); }
    function selectTrendLanguage(language) {
      trendLanguage = language;
      renderFilterButtons('#trendLanguageFilter', language);
      renderScoreTrends();
    }
    function setTrendPeriod(period) { trendPeriod = period; renderScoreTrends(); }
    function renderFilterButtons(selector, selected) {
      $(selector)?.querySelectorAll('[data-language]').forEach(button => {
        button.classList.toggle('active', button.dataset.language === selected);
      });
    }
    function renderStats() {
      const history = getHistory(), todayCount = history.filter(entry =>
        entry.date === stats.todayKey(now())).length;
      $('#progressText').textContent = `${Math.min(todayCount, 3)} / 3 ${ui('題', 'questions')}`;
      $('#progressBar').style.width = `${Math.min(100, todayCount / 3 * 100)}%`;
      $('#homePracticeProgress').textContent = ui(`今天 ${Math.min(todayCount, 3)} / 3 題`,
        `Today ${Math.min(todayCount, 3)} / 3`);
      $('#streakCount').textContent = calculateStreaks(history).current;
    }
    function renderCalendar() {
      if (!$('#calendarGrid')) return;
      const history = getHistory(), entries = stats.filteredHistory(history, calendarLanguage);
      const { current, longest } = calculateStreaks(history);
      const monthStart = calendarMonth;
      const monthKey = `${monthStart.getFullYear()}-${String(monthStart.getMonth()+1).padStart(2,'0')}`;
      const monthEntries = entries.filter(entry => entry.date.startsWith(monthKey));
      const activeDays = new Set(monthEntries.map(entry => entry.date)).size;
      const calendarStats = [
        [ui('本月練習','This month'), monthEntries.length], [ui('有效天數','Active days'), activeDays],
        [ui('目前連續','Current streak'), current], [ui('最長連續','Best streak'), longest]
      ];
      $('#calendarStats').innerHTML = calendarStats.map(([label,value]) =>
        `<article class="stat-card"><b>${finiteNumber(value)}</b><span>${escapeHtml(label)}</span></article>`).join('');
      $('#calendarMonthLabel').textContent = new Intl.DateTimeFormat(getLocale(),
        { year: 'numeric', month: 'long' }).format(monthStart);
      const first = new Date(monthStart), mondayOffset = (first.getDay()+6)%7;
      const gridStart = new Date(first);
      gridStart.setDate(first.getDate()-mondayOffset);
      const counts = {};
      entries.forEach(entry => { counts[entry.date] = (counts[entry.date] || 0) + 1; });
      $('#calendarGrid').innerHTML = Array.from({ length: 42 }, (_, index) => {
        const day = new Date(gridStart);
        day.setDate(gridStart.getDate()+index);
        const key = localDateKey(day), count = counts[key] || 0;
        const heat = count ? `heat-${Math.min(4,count)}` : '';
        const outside = day.getMonth() !== monthStart.getMonth() ? 'outside' : '';
        const today = key === localDateKey(now()) ? 'today' : '';
        return `<button class="calendar-day ${outside} ${today} ${heat}" data-date="${key}">`+
          `<span>${day.getDate()}</span>${count?`<span class="day-count">${count}</span>`:''}</button>`;
      }).join('');
      $('#calendarGrid').querySelectorAll('[data-date]').forEach(button => {
        button.onclick = () => openDayDetail(button.dataset.date, button);
      });
    }
    function openDayDetail(date, button) {
      const history = getHistory();
      document.querySelectorAll('.calendar-day').forEach(day => day.classList.remove('selected'));
      button.classList.add('selected');
      const entries = history.filter(entry => entry.date === date
        && (calendarLanguage === 'all' || entry.language === calendarLanguage));
      const zhCount = entries.filter(entry => entry.language === 'zh-TW').length;
      const enCount = entries.filter(entry => entry.language === 'en-US').length;
      $('#dayDetailTitle').textContent = new Intl.DateTimeFormat(getLocale(), {
        year: 'numeric', month: 'long', day: 'numeric', weekday: 'long'
      }).format(new Date(`${date}T12:00:00`));
      $('#dayDetailContent').innerHTML = `<div class="day-language-summary">`+
        `<span class="language-count">中文 ${zhCount}</span><span class="language-count">English ${enCount}</span>`+
        `</div><div class="day-practice-list">${entries.length ? entries.map(entry =>
          `<article class="day-practice" data-history-id="${escapeHtml(safeDataId(entry.id))}">`+
          `<h4>${escapeHtml(entry.topic)}</h4><p>${escapeHtml(entry.question)} · `+
          `${finiteNumber(entry.score)}/100</p></article>`).join('')
          : `<p class="empty">${ui('這天沒有練習紀錄。','No practice recorded on this day.')}</p>`}</div>`;
      $('#dayDetailPanel').classList.remove('hidden');
      $('#dayDetailContent').querySelectorAll('[data-history-id]').forEach(item => {
        item.onclick = () => openHistory(history.findIndex(entry => entry.id === item.dataset.historyId));
      });
    }
    function renderScoreTrends() {
      const entries = getTrendEntries(), chart = $('#scoreTrendChart'), metricChart = $('#metricTrendChart');
      const fillerChart = $('#fillerTrendChart'), rateChart = $('#speechRateTrendChart');
      $('#fillerTrendTitle').textContent = t('speechMetrics.fillersTrendTitle');
      $('#speechRateTrendTitle').textContent = t('speechMetrics.rateTrendTitle');
      $('#speechFillersLabel').textContent = t('speechMetrics.fillersPerMinute');
      $('#speechRateLabel').textContent = t('speechMetrics.speechRate');
      fillerChart.setAttribute('aria-label', t('speechMetrics.fillersTrendTitle'));
      rateChart.setAttribute('aria-label', t('speechMetrics.rateTrendTitle'));
      startButtons.forEach(button => { button.onclick = null; });
      startButtons = [];
      if (!entries.length) {
        $('#trendSummary').innerHTML = '';
        const empty = `<div class="trend-empty"><span>↗</span><h2>`+
          `${ui('還沒有可以繪製的成績','No scores to chart yet')}</h2><p>`+
          `${ui('完成一次練習並取得 AI 評分後，成長曲線就會從這裡開始。',
            'Complete a scored practice to start your growth chart.')}</p><button class="primary" `+
          `type="button" data-start-practice>${ui('開始第一次練習','Start practicing')}</button></div>`;
        chart.innerHTML = empty;
        metricChart.innerHTML = empty;
        const emptySpeech = `<p class="trend-empty-message">${escapeHtml(t('speechMetrics.noRecordedData'))}</p>`;
        fillerChart.innerHTML = emptySpeech;
        rateChart.innerHTML = emptySpeech;
        startButtons = [...document.querySelectorAll('[data-start-practice]')];
        startButtons.forEach(button => { button.onclick = () => startPractice('question'); });
        return;
      }
      const scores = entries.map(entry => finiteNumber(entry.score));
      const average = finiteNumber(Math.round(scores.reduce((a,b) => a+b,0)/scores.length));
      const latest = scores.at(-1), change = finiteNumber(latest-scores[0]), best = Math.max(...scores);
      const summaries = [[latest,ui('最新分數','Latest score')],
        [`${change>=0?'+':''}${change}`,ui('期間成長','Change')],
        [average,ui('平均分數','Average')],[best,ui('最佳表現','Personal best')]];
      $('#trendSummary').innerHTML = summaries.map(([value,label],index) =>
        `<article class="stat-card ${index===1?(change>=0?'positive':'negative'):''}">`+
        `<b>${typeof value === 'number' ? finiteNumber(value) : escapeHtml(value)}</b>`+
        `<span>${escapeHtml(label)}</span></article>`).join('');
      chart.innerHTML = stats.trendSvg(entries, [
        { label: ui('整體分數','Overall'), className: 'series-overall', value: entry => finiteNumber(entry.score) },
        { label: ui('平均分數','Average'), className: 'series-average', value: () => average }
      ]);
      metricChart.innerHTML = stats.trendSvg(entries, [
        { label: ui('結構清晰','Structure'), className: 'series-structure',
          value: entry => entry.metrics?.structure ?? entry.score },
        { label: ui('內容具體','Detail'), className: 'series-detail',
          value: entry => entry.metrics?.detail ?? entry.score },
        { label: ui('表達流暢','Fluency'), className: 'series-fluency',
          value: entry => entry.metrics?.fluency ?? entry.score }
      ]);
      const fillerEntries = entries.filter(entry => Number.isFinite(entry.speechMetrics?.durationSeconds)
        && entry.speechMetrics.durationSeconds > 0);
      const rateEntries = fillerEntries.filter(entry => Number.isFinite(entry.speechMetrics.rate));
      const fillerScale = stats.trendScale(fillerEntries.map(entry =>
        entry.speechMetrics.fillerTotal * 60 / entry.speechMetrics.durationSeconds));
      const rateScale = stats.trendScale(rateEntries.map(entry => entry.speechMetrics.rate));
      fillerChart.innerHTML = fillerEntries.length ? stats.trendSvg(fillerEntries, [
        { label: t('speechMetrics.fillersPerMinute'), className: 'series-fillers',
          value: entry => entry.speechMetrics.fillerTotal * 60 / entry.speechMetrics.durationSeconds }
      ], fillerScale) : `<p class="trend-empty-message">${escapeHtml(t('speechMetrics.noRecordedData'))}</p>`;
      rateChart.innerHTML = rateEntries.length ? stats.trendSvg(rateEntries, [
        { label: t('speechMetrics.speechRate'), className: 'series-speech-rate',
          value: entry => entry.speechMetrics.rate }
      ], rateScale) : `<p class="trend-empty-message">${escapeHtml(t('speechMetrics.noRecordedData'))}</p>`;
      chart.setAttribute('aria-label', ui(`最近 ${entries.length} 次練習，最新 ${latest} 分，平均 ${average} 分`,
        `Last ${entries.length} practices: latest ${latest}, average ${average}`));
    }
    function initialize() {
      if (initialized) return;
      initialized = true;
      $('#prevMonthButton').onclick = () => shiftMonth(-1);
      $('#nextMonthButton').onclick = () => shiftMonth(1);
      $('#calendarLanguageFilter').querySelectorAll('[data-language]').forEach(button => {
        button.onclick = () => {
          setCalendarLanguage(button.dataset.language);
          renderFilterButtons('#calendarLanguageFilter', calendarLanguage);
        };
      });
      $('#trendPeriod').onchange = event => setTrendPeriod(event.target.value);
      $('#trendLanguageFilter').querySelectorAll('[data-language]').forEach(button => {
        button.onclick = () => selectTrendLanguage(button.dataset.language);
      });
    }
    function dispose() {
      if (!initialized) return;
      initialized = false;
      $('#prevMonthButton').onclick = null;
      $('#nextMonthButton').onclick = null;
      $('#calendarLanguageFilter').querySelectorAll('[data-language]').forEach(button => {
        button.onclick = null;
      });
      $('#trendPeriod').onchange = null;
      $('#trendLanguageFilter').querySelectorAll('[data-language]').forEach(button => {
        button.onclick = null;
      });
      startButtons.forEach(button => { button.onclick = null; });
    }
    return { initialize, dispose, renderStats, renderCalendar, renderScoreTrends,
      shiftMonth, setCalendarLanguage, selectTrendLanguage, setTrendPeriod, getTrendEntries,
      openDayDetail };
  }
  return { createPracticeStatsController };
});
