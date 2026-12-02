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
  function rateReview(card,rating,getNow){const before=card.intervalDays||0;let days=0;if(rating==='again'){card.repetitions=0;card.lapses=(card.lapses||0)+1;card.easeFactor=Math.max(1.3,(card.easeFactor||2.3)-.2);card.dueAt=new Date(getNow()+10*60000).toISOString();}else{card.repetitions=(card.repetitions||0)+1;if(rating==='hard'){days=Math.max(1,Math.round(Math.max(1,before)*1.2));card.easeFactor=Math.max(1.3,(card.easeFactor||2.3)-.1);}if(rating==='good'){days=card.repetitions===1?1:card.repetitions===2?3:Math.max(4,Math.round(before*2.3));}if(rating==='easy'){days=card.repetitions===1?4:Math.max(7,Math.round(Math.max(1,before)*3.2));card.easeFactor=Math.min(3,(card.easeFactor||2.3)+.15);}card.intervalDays=days;card.dueAt=new Date(getNow()+days*86400000).toISOString();}card.lastRating=rating;card.lastReviewedAt=new Date(getNow()).toISOString();card.updatedAt=card.lastReviewedAt;return before;}
  function bulkSetStatus(reviewCards,ids,status,getNow){const cards=reviewCards.filter(card=>ids.includes(card.id));cards.forEach(card=>{card.status=status;delete card.deletedAt;delete card.previousStatus;card.updatedAt=new Date(getNow()).toISOString();});}
  function bulkSetDueDate(reviewCards,selectedIds,value,getNow){const due=new Date(`${value}T09:00:00`);reviewCards.filter(card=>selectedIds.has(card.id)&&card.status!=='trashed').forEach(card=>{card.dueAt=due.toISOString();card.updatedAt=new Date(getNow()).toISOString();});}
  return { createCardDraft, dueCards, cardMastery, filteredLibraryCards, reviewStatusLabel,
    rateReview, bulkSetStatus, bulkSetDueDate };
});
