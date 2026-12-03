(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PracticeScriptActions = factory();
})(globalThis, function () {
  function create({ repository, getOwner, notifyStale }) {
    function capture(scriptId, paragraphId = null) {
      return Object.freeze({ scriptId, paragraphId, owner: getOwner(), generation: repository.getGeneration() });
    }
    function discardIfStale(context) {
      if (context.owner === getOwner() && context.generation === repository.getGeneration()) return false;
      notifyStale(); return true;
    }
    return { capture, discardIfStale };
  }
  return { create };
});
