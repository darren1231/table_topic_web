(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./practice-stats.js'));
  else root.ReviewCards=factory(root.PracticeStats);
})(typeof globalThis!=='undefined'?globalThis:this,function(PracticeStats){
  const { localDateKey } = PracticeStats;
  function createCardDraft({ id, sourceType, language, topic, question, label, before, after,
    extra = {} }) {
    return { id, sourceType, language, topic, question, label, before, after, ...extra };
  }
  function dueCards(reviewCards,reviewLanguage,getNow){const now=getNow();return reviewCards.filter(c=>c.status==='active'&&new Date(c.dueAt).getTime()<=now&&(reviewLanguage==='all'||c.language===reviewLanguage)).sort((a,b)=>new Date(a.dueAt)-new Date(b.dueAt));}
  const copy = value => JSON.parse(JSON.stringify(value));
  const validLimit = value => Number.isInteger(value) && value >= 0 && value <= 200 ? value : 10;
  const inLanguage = (card, language) => !language || language === 'all' || card.language === language;
  function todaysNewCards(cards, { now = Date.now(), newCardsPerDay = 10, language = 'all', reviewEvents = [] } = {}) {
    const today = localDateKey(new Date(now)), first = new Map();
    for (const event of reviewEvents) {
      const time = Date.parse(event.reviewedAt);
      const previous = first.get(event.cardId);
      if (!previous || time < previous.time || time === previous.time && event.introducedNewCard === true) {
        first.set(event.cardId, { time, introducedNewCard: event.introducedNewCard });
      }
    }
    const used = cards.filter(card => card.status !== 'trashed' && card.introducedAt
      && localDateKey(card.introducedAt) === today && first.has(card.id)
      && first.get(card.id).introducedNewCard !== false
      && localDateKey(new Date(first.get(card.id).time)) === today).length;
    return copy(cards.filter(card => card.status === 'active' && card.introducedAt === null && inLanguage(card, language))
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || String(a.id).localeCompare(String(b.id)))
      .slice(0, Math.max(0, validLimit(newCardsPerDay) - used)));
  }
  function buildReviewQueue(cards, options = {}) {
    const { now = Date.now(), language = 'all' } = options;
    const due = cards.filter(card => card.status === 'active' && card.introducedAt !== null
      && card.dueAt && Date.parse(card.dueAt) <= now && inLanguage(card, language))
      .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || String(a.id).localeCompare(String(b.id)));
    const again = due.filter(card => card.lastRating === 'again');
    const reviews = due.filter(card => card.lastRating !== 'again');
    const fresh = todaysNewCards(cards, options), result = [...again];
    let index = 0;
    fresh.forEach((card, i) => {
      const end = Math.floor((i + 1) * reviews.length / fresh.length);
      result.push(...reviews.slice(index, end), card); index = end;
    });
    result.push(...reviews.slice(index));
    return copy(result);
  }
  function reviewCounts(cards, options = {}) {
    const queue = buildReviewQueue(cards, options);
    return { relearning: queue.filter(card => card.introducedAt !== null && card.lastRating === 'again').length,
      review: queue.filter(card => card.introducedAt !== null && card.lastRating !== 'again').length,
      newToday: queue.filter(card => card.introducedAt === null).length,
      queued: cards.filter(card => card.status === 'active' && card.introducedAt === null
        && inLanguage(card, options.language)).length };
  }
  function markIntroduced(card, now) {
    return { ...copy(card), introducedAt: card.introducedAt === null ? new Date(now).toISOString() : card.introducedAt };
  }
  function analysisPairs(result) {
    return [...(result.comparisons || []).map((pair, index) => ({ ...pair, reviewIndex: String(index) })),
      ...(result.grammarCorrections || []).flatMap((pair, index) => pair.isCorrect === true ? [] : [{
        before: pair.original, after: pair.corrected, label: pair.label || '', reviewIndex: `grammar:${index}`,
        grammarIssue: pair.issue || '', grammarExplanation: pair.explanation || '',
        grammarRule: pair.rule || '', grammarExample: pair.example || '', isGrammarCorrect: false }])];
  }
  function cardsFromAnalysis(result, history, now, existing = []) {
    const createdAt = new Date(now).toISOString();
    return analysisPairs(result).filter(pair => pair.before?.trim() && pair.after?.trim())
      .filter(pair => !existing.some(card => card.id === `${history.id}:${pair.reviewIndex}`))
      .map(pair => createCardDraft({ id: `${history.id}:${pair.reviewIndex}`, sourceType: 'practice',
        language: history.language, topic: history.topic || '', question: history.question || '',
        label: pair.label || '', before: pair.before, after: pair.after,
        extra: { sourceHistoryId: history.id,
          ...(pair.reviewIndex.startsWith('grammar:') ? { grammarIndex: Number(pair.reviewIndex.slice(8)) }
            : { comparisonIndex: Number(pair.reviewIndex) }), tags: [], createdAt, updatedAt: createdAt,
          introducedAt: null, dueAt: null, intervalDays: 0, easeFactor: 2.3, repetitions: 0, lapses: 0,
          lastRating: null, lastReviewedAt: null, status: 'active',
          isGrammarCorrect: pair.isGrammarCorrect, grammarIssue: pair.grammarIssue || '',
          grammarExplanation: pair.grammarExplanation || '', grammarRule: pair.grammarRule || '',
          grammarExample: pair.grammarExample || '' } }));
  }
  function cardMastery(card){return Math.max(0,Math.min(100,Math.round(Math.min(1,(card.repetitions||0)/6)*70+Math.min(1,(card.intervalDays||0)/30)*30)));}
  function filteredLibraryCards(reviewCards, filters) {
    const { reviewLanguage, libraryStatus, librarySearch, libraryDateFrom,
      libraryDateTo, libraryDateType, librarySort } = filters;
    const query = librarySearch.trim().toLowerCase();
    const cards = reviewCards.filter(card => {
      if (reviewLanguage !== 'all' && card.language !== reviewLanguage) return false;
      if (libraryStatus !== 'all' && card.status !== libraryStatus) return false;
      if (query) {
        const fields = [card.label, card.topic, card.question, card.before, card.after,
          card.translationNote, card.grammarIssue, card.grammarExplanation, card.grammarRule,
          card.grammarExample, ...(card.tags || [])];
        if (!fields.join(' ').toLowerCase().includes(query)) return false;
      }
      if (libraryDateFrom || libraryDateTo) {
        const value = card[libraryDateType];
        if (!value) return false;
        const key = localDateKey(value);
        if (libraryDateFrom && key < libraryDateFrom) return false;
        if (libraryDateTo && key > libraryDateTo) return false;
      }
      return true;
    });
    const time = value => {
      const number = new Date(value || 0).getTime();
      return Number.isFinite(number) ? number : 0;
    };
    const comparators = {
      dueDesc: (a, b) => time(b.dueAt) - time(a.dueAt),
      createdDesc: (a, b) => time(b.createdAt) - time(a.createdAt),
      createdAsc: (a, b) => time(a.createdAt) - time(b.createdAt),
      reviewedDesc: (a, b) => time(b.lastReviewedAt) - time(a.lastReviewedAt),
      masteryDesc: (a, b) => cardMastery(b) - cardMastery(a),
    };
    cards.sort(comparators[librarySort] || ((a, b) => time(a.dueAt) - time(b.dueAt)));
    return cards;
  }
  function reviewStatusLabel(status,ui){return status==='archived'?ui('已封存','Archived'):status==='trashed'?ui('垃圾桶','Trash'):ui('啟用中','Active');}
  function rateReview(input, rating, getNow) {
    if (!['again', 'hard', 'good', 'easy'].includes(rating)) throw new TypeError('Invalid rating');
    const card = copy(input), before = card.intervalDays || 0;
    let days = 0;
    if (rating === 'again') {
      card.intervalDays = 0; card.repetitions = 0;
      card.lapses = (card.lapses || 0) + 1;
      card.easeFactor = Math.max(1.3, (card.easeFactor || 2.3) - .2);
      card.dueAt = new Date(getNow() + 10 * 60000).toISOString();
    } else {
      card.repetitions = (card.repetitions || 0) + 1;
      if (rating === 'hard') {
        days = Math.max(1, Math.round(Math.max(1, before) * 1.2));
        card.easeFactor = Math.max(1.3, (card.easeFactor || 2.3) - .1);
      }
      if (rating === 'good') days = card.repetitions === 1 ? 1 : card.repetitions === 2 ? 3 : Math.max(4, Math.round(before * 2.3));
      if (rating === 'easy') {
        days = card.repetitions === 1 ? 4 : Math.max(7, Math.round(Math.max(1, before) * 3.2));
        card.easeFactor = Math.min(3, (card.easeFactor || 2.3) + .15);
      }
      card.intervalDays = days;
      card.dueAt = new Date(getNow() + days * 86400000).toISOString();
    }
    card.lastRating = rating;
    card.lastReviewedAt = new Date(getNow()).toISOString();
    card.updatedAt = card.lastReviewedAt;
    return { card, previousIntervalDays: before };
  }
  function bulkSetStatus(reviewCards,ids,status,getNow){const cards=reviewCards.filter(card=>ids.includes(card.id));cards.forEach(card=>{card.status=status;delete card.deletedAt;delete card.previousStatus;card.updatedAt=new Date(getNow()).toISOString();});}
  function bulkSetDueDate(reviewCards, selectedIds, value, getNow) {
    const dueAt = new Date(`${value}T09:00:00`).toISOString();
    return reviewCards.map(input => {
      const card = copy(input);
      if (!selectedIds.has(card.id) || card.status === 'trashed') return card;
      const updatedAt = new Date(getNow()).toISOString();
      if (card.introducedAt === null) card.introducedAt = updatedAt;
      return { ...card, dueAt, updatedAt };
    });
  }
  return { cardsFromAnalysis, analysisPairs, todaysNewCards, buildReviewQueue, reviewCounts,
    markIntroduced, validLimit, createCardDraft, dueCards, cardMastery, filteredLibraryCards, reviewStatusLabel,
    rateReview, bulkSetStatus, bulkSetDueDate };
});
