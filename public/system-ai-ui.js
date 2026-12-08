(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SystemAIUI = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function createSystemAiUiController({ getOwner, isSignedIn, fetchBalance, renderNotice,
    renderBalance, onOwnerChange, onUnauthorized }) {
    let identity = null, balance = null, exhausted = false, revision = 0, ready = false;
    function resetForOwner(owner = getOwner()) {
      identity = owner || null;
      balance = null;
      exhausted = false;
      revision++;
      onOwnerChange(identity);
      render();
    }
    function render() {
      if (!ready) return;
      const owner = getOwner() || null;
      if (owner !== identity) {
        resetForOwner(owner);
        if (owner && isSignedIn()) {
          void refresh();
        }
      }
      renderNotice({ signedIn: isSignedIn(), exhausted });
      renderBalance(balance);
    }
    async function refresh() {
      const owner = getOwner();
      if (!owner) return null;
      const requestRevision = ++revision;
      try {
        const next = await fetchBalance(owner);
        if (owner !== getOwner() || requestRevision !== revision) return null;
        balance = next;
        exhausted = next.exhausted;
        render();
        return next;
      } catch (error) {
        if (owner === getOwner() && requestRevision === revision && error.code === 'unauthorized') {
          onUnauthorized(error);
        }
        return null;
      }
    }
    function recordUsage(next, owner) {
      if (!setBalance(next, owner)) return;
      render();
    }
    function setBalance(next, owner) {
      if (owner !== getOwner()) return false;
      balance = next || null;
      if (next) exhausted = next.exhausted;
      revision++;
      return true;
    }
    function markExhausted(owner) {
      if (owner !== getOwner()) return;
      revision++;
      exhausted = true;
    }
    return {
      initialize() { if (ready) return; ready = true; render(); },
      dispose() { ready = false; revision++; },
      render, refresh, resetForOwner, recordUsage, setBalance, markExhausted,
      isExhausted: () => exhausted,
      getBalance: () => balance,
    };
  }
  return { createSystemAiUiController };
});
