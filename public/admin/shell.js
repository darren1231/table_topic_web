(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./text.js'));
  else {
    const api = factory(root.AdminText); root.AdminUI = api;
    const config = root.SUPABASE_CONFIG || {};
    let client = null;
    try { if (config.url && config.anonKey && root.supabase?.createClient) client = root.supabase.createClient(config.url, config.anonKey); } catch {}
    const t = key => root.AdminText[key];
    const panels = [
      root.AdminUsage.createUsagePanel({ client, document, t }),
      root.AdminTokens.createTokensPanel({ client, document, t }),
      root.AdminFeedbackUI.createFeedbackAdmin({ client, document, t }),
      root.AdminCreditUI.createCreditAdmin({ document, t, adapter: root.AdminCreditUI.createCreditAdapter({ client }) }),
      root.CommunityAdminUI.createCommunityAdmin({ document, t, adapter: root.CommunityAdapter.createCommunityAdapter({ client }) }),
    ];
    const controller = api.createAdminController({ client, document, panels, navigation: root,
      redirectTo: `${root.location.origin}/admin` });
    controller.initialize();
    root.addEventListener('pagehide', () => controller.dispose(), { once: true });
  }
})(globalThis, function (text) {
  function createAdminController({ client, document, panels, navigation = globalThis, t = key => text[key],
    schedule = fn => setTimeout(fn, 0), cancelSchedule = handle => clearTimeout(handle), redirectTo, logger = console }) {
    const $ = id => document.getElementById(id);
    let active = false, revision = 0, session = null, allowed = false, subscription, authTask = null;
    function status(key) { $('adminStatus').textContent = key ? t(key) : ''; }
    function reset(next) {
      if (authTask !== null) cancelSchedule(authTask); authTask = null;
      revision++; session = next; allowed = false;
      for (const panel of panels) panel.setSession(null, false);
      $('adminData').classList.add('hidden');
      $('adminSignIn').classList.toggle('hidden', Boolean(session?.user));
      $('adminSignOut').classList.toggle('hidden', !session?.user);
      status(session?.user ? 'shell.loading' : 'admin.signInRequired');
    }
    function logError(error) {
      const clean = value => {
        let result = typeof value === 'string' ? value : '';
        for (const token of [session?.access_token, session?.refresh_token]) if (token) result = result.split(token).join('[redacted]');
        return result.replace(/Bearer\s+\S+|eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gi, '[redacted]');
      };
      logger.error('Admin load failed', { code: clean(error?.code), message: clean(error?.message) });
    }
    async function navigate() {
      if (!active || !allowed) return;
      const id = navigation.location?.hash?.slice(1), panel = panels.find(item => item.id === id);
      $('adminHome').classList.toggle('hidden', Boolean(panel)); $('adminBack').classList.toggle('hidden', !panel);
      for (const item of panels) $(`adminPanel-${item.id}`).classList.toggle('hidden', item !== panel);
      status('');
      if (!panel) return;
      const ticket = revision;
      try { await panel.open(); }
      catch (error) {
        if (ticket === revision && active && navigation.location?.hash === `#${panel.id}`) {
          logError(error); status('admin.loadFailed');
        }
      }
    }
    async function loadSession(next) {
      if (!active) return;
      reset(next); const ticket = revision;
      if (!client || !session?.user) return;
      try {
        const result = await client.rpc('am_i_admin');
        if (!active || ticket !== revision) return;
        if (result.error) throw result.error;
        if (result.data !== true) { status(result.data === false ? 'admin.denied' : 'admin.loadFailed'); return; }
        allowed = true;
        for (const panel of panels) panel.setSession(session, true);
        $('adminData').classList.remove('hidden'); await navigate();
      } catch (error) { if (active && ticket === revision) { logError(error); status(error?.code === '42501' ? 'admin.denied' : 'admin.loadFailed'); } }
    }
    async function refresh() {
      const ticket = ++revision;
      try {
        const result = await client.auth.getSession();
        if (!active || ticket !== revision) return;
        if (result.error) throw result.error;
        await loadSession(result.data?.session || null);
      } catch (error) { if (active && ticket === revision) { logError(error); reset(null); status('admin.loadFailed'); } }
    }
    async function signIn() {
      if (!active || !client) return;
      const ticket = revision;
      try {
        const result = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, queryParams: { prompt: 'select_account' } } });
        if (result.error && active && ticket === revision) throw result.error;
      } catch (error) { if (active && ticket === revision) { logError(error); status('admin.loadFailed'); } }
    }
    async function signOut() { if (!active) return; reset(null); try { await client?.auth.signOut(); } catch {} }
    async function initialize() {
      if (active) return; active = true;
      document.title = t('admin.title');
      document.querySelectorAll('[data-admin-i18n]').forEach(node => { node.textContent = t(node.dataset.adminI18n); });
      $('adminHome').replaceChildren(...panels.map(panel => {
        const card = document.createElement('a'), title = document.createElement('h2'), description = document.createElement('p');
        card.href = `#${panel.id}`; card.className = 'community-post'; title.textContent = panel.title;
        description.textContent = t(`shell.${panel.id}Description`); card.append(title, description); return card;
      }));
      for (const panel of panels) panel.initialize();
      reset(null); $('adminSignIn').onclick = signIn; $('adminSignOut').onclick = signOut;
      navigation.addEventListener('hashchange', navigate);
      if (client) {
        subscription = client.auth.onAuthStateChange((event, next) => {
          if (!active) return;
          reset(next); const ticket = revision;
          authTask = schedule(() => {
            authTask = null; if (active && ticket === revision) return loadSession(next);
          });
        })?.data?.subscription;
        await refresh();
      }
    }
    function dispose() {
      if (!active) return;
      reset(null); active = false; subscription?.unsubscribe(); subscription = null;
      navigation.removeEventListener('hashchange', navigate);
      $('adminSignIn').onclick = null; $('adminSignOut').onclick = null;
      for (const panel of panels) panel.dispose();
    }
    return { initialize, dispose, navigate, refresh, signIn, signOut, setSession: loadSession };
  }
  return { createAdminController };
});
