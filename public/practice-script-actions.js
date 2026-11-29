(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PracticeScriptActions = factory();
})(globalThis, function () {
  const clone = value => JSON.parse(JSON.stringify(value));
  function create({ repository, getOwner, notifyStale, makeId, now = () => new Date().toISOString() }) {
    function capture(scriptId, paragraphId = null) {
      return Object.freeze({ scriptId, paragraphId, owner: getOwner(), generation: repository.getGeneration() });
    }
    function discardIfStale(context) {
      if (context.owner === getOwner() && context.generation === repository.getGeneration()) return false;
      notifyStale(); return true;
    }
    function apply(context, action) {
      if (discardIfStale(context)) return false;
      const saved = repository.legacy.withDraft(draft => {
        const script = draft.scripts.find(item => item.id === context.scriptId);
        const paragraph = script?.paragraphs.find(item => item.id === context.paragraphId);
        if (!script || context.paragraphId && !paragraph) return false;
        action(script, paragraph); return true;
      });
      if (!saved) notifyStale();
      return saved;
    }
    return {
      capture, discardIfStale,
      saveAnalysis(context, result, sourceText) {
        return apply(context, (script, paragraph) => {
          const createdAt = now();
          paragraph.analyses.push({ ...clone(result), id: makeId('analysis'), createdAt, sourceText });
          script.updatedAt = createdAt;
        });
      },
      saveReview(context, result) {
        return apply(context, script => {
          const createdAt = now();
          script.fullReviews.push({ ...clone(result), id: makeId('fullreview'), createdAt });
          script.updatedAt = createdAt;
        });
      },
      appendTranscription(context, text) {
        return apply(context, (script, paragraph) => {
          paragraph.text = paragraph.text.trim() ? `${paragraph.text.trim()}\n${text}` : text;
          paragraph.updatedAt = now(); script.updatedAt = paragraph.updatedAt;
        });
      }
    };
  }
  return { create };
});
