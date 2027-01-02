(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CommunityAdminUI = factory();
})(globalThis, function () {
  function createCommunityAdmin({ document, adapter, t }) {
    let loaded = false;
    const $ = id => document.getElementById(id), cleanups = [], rowCleanups = [];
    let active = false, owner = null, authorized = false, revision = 0, rows = [], page = 0, busy = false, message = '';
    function render() {
      rowCleanups.splice(0).forEach(cleanup => cleanup());
      $('communityAdminTitle').textContent = t('community.adminTitle');
      $('communityAdminLoad').textContent = t('community.loadReports');
      $('communityAdminPrevious').textContent = t('community.previous'); $('communityAdminNext').textContent = t('community.next');
      $('communityAdminLoad').disabled = !authorized || busy;
      $('communityAdminPrevious').disabled = !authorized || busy || page === 0;
      $('communityAdminNext').disabled = !authorized || busy || rows.length < 20;
      $('communityAdminMessage').textContent = message ? t(message) : '';
      const nodes = rows.map(row => {
        const article = document.createElement('article'); article.className = 'community-post';
        const title = document.createElement('h3'), reason = document.createElement('p'), hide = document.createElement('button');
        title.textContent = row.title; reason.textContent = row.reason;
        title.setAttribute('translate', 'no'); reason.setAttribute('translate', 'no');
        hide.type = 'button'; hide.className = 'secondary'; hide.textContent = t(row.status === 'resolved' ? 'community.hidden' : 'community.hide');
        hide.disabled = busy || row.status === 'resolved'; hide.dataset.communityHide = row.post_id;
        const click = () => hidePost(row.post_id); hide.addEventListener('click', click);
        rowCleanups.push(() => hide.removeEventListener('click', click)); article.append(title, reason, hide); return article;
      });
      $('communityAdminRows').replaceChildren(...nodes);
    }
    async function load(target = page) {
      if (!active || !authorized || busy) return;
      const ticket = revision; busy = true; message = 'community.loading'; render();
      try { const result = await adapter.reports(target); if (ticket === revision && active) { rows = result; loaded = true; page = target; message = ''; } }
      catch (error) { if (ticket === revision && active) message = error.messageKey || 'community.network'; }
      finally { if (ticket === revision && active) { busy = false; render(); } }
    }
    async function hidePost(id) {
      if (!active || !authorized || busy) return;
      const ticket = revision; busy = true; message = ''; render();
      try {
        await adapter.hide(id);
        if (ticket === revision && active) { rows = rows.map(row => row.post_id === id ? { ...row, status: 'resolved' } : row); message = 'community.hidden'; }
      } catch (error) { if (ticket === revision && active) message = error.messageKey || 'community.network'; }
      finally { if (ticket === revision && active) { busy = false; render(); } }
    }
    function setSession(session, allowed) {
      loaded = false; owner = session?.user?.id || null; authorized = Boolean(owner && allowed); revision++;
      rows = []; page = 0; busy = false; message = ''; render();
    }
    function initialize() {
      if (active) return;
      active = true;
      for (const [id, fn] of [['communityAdminLoad', () => load()], ['communityAdminPrevious', () => load(Math.max(0, page - 1))],
        ['communityAdminNext', () => load(page + 1)]]) {
        $(id).addEventListener('click', fn); cleanups.push(() => $(id).removeEventListener('click', fn));
      }
      render();
    }
    function dispose() {
      active = false; setSession(null, false);
      cleanups.splice(0).forEach(cleanup => cleanup()); rowCleanups.splice(0).forEach(cleanup => cleanup());
    }
    return { id: 'community', title: t('community.adminTitle'), initialize, dispose, setSession,
      open: () => loaded ? undefined : load(), render, load, hide: hidePost };
  }
  return { createCommunityAdmin };
});
