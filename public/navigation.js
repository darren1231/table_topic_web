(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Navigation = factory();
})(globalThis, function () {
  function createNavigation({ window, onNavigate, onLeave = () => {}, allowedViews,
    hasPendingAuthCallback = () => false }) {
    const allowed = new Set(allowedViews);
    let current = null, active = false;

    function viewFromHash() {
      if (hasPendingAuthCallback()) return 'home';
      const view = window.location.hash.replace(/^#/, '').split(/[?&]/)[0];
      return allowed.has(view) ? view : 'home';
    }

    function transition(view, updateHash) {
      const next = allowed.has(view) ? view : 'home';
      if (current !== next) {
        if (current) onLeave(current, next);
        current = next;
        onNavigate(next);
      }
      if (updateHash && !hasPendingAuthCallback()) {
        const hash = next === 'home' ? '' : `#${next}`;
        if (window.location.hash !== hash) window.location.hash = hash;
      }
      return next;
    }

    function handleHashChange() { transition(viewFromHash(), false); }

    return {
      initialize() {
        if (active) return;
        active = true;
        window.addEventListener('hashchange', handleHashChange);
        transition(viewFromHash(), false);
      },
      navigate(view) { return transition(view, true); },
      dispose() {
        if (!active) return;
        window.removeEventListener('hashchange', handleHashChange);
        active = false;
      },
    };
  }

  return { createNavigation };
});
