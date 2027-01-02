(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../usage-stats.js'));
  else root.AdminUsage = factory(root.UsageStats);
})(globalThis, function (UsageStats) {
  function createUsagePanel({ client, document, t, now = () => new Date(), onDenied = () => {} }) {
    const byId = id => document.getElementById(id), getLocale = () => 'zh-TW';
    let active = false, authorized = false, revision = 0, loaded = false, busy = false, records = [];
    const money = value => `US$${Number(value).toFixed(6)}`;
    const number = value => new Intl.NumberFormat(getLocale()).format(value);
    const dateText = value => {
      const date = new Date(value);
      return Number.isFinite(date.getTime()) ? date.toLocaleString(getLocale()) : '—';
    };
    const kindKeys = { agent: 'admin.agent', analysis: 'admin.analysis', questions: 'admin.questions', polish: 'admin.polish',
      transcription: 'admin.transcription', translation: 'admin.translation' };
    const option = (value, text) => { const node = document.createElement('option'); node.value = value; node.textContent = text; return node; };
    function row(values) {
      const node = document.createElement('tr');
      for (const value of values) { const cell = document.createElement('td'); cell.textContent = String(value); node.append(cell); }
      return node;
    }
    function userOptions() {
      const select = byId('adminUserFilter'), selected = select.value;
      const groups = UsageStats.groupByUser(records);
      select.replaceChildren(option('all', t('admin.allUsers')), ...groups.map(group => option(group.userId, group.email)));
      select.value = groups.some(group => group.userId === selected) ? selected : 'all';
    }
    function render() {
      const user = byId('adminUserFilter').value || 'all';
      const filtered = UsageStats.filterRecords(records, { period: byId('adminPeriod').value || 'month',
        kind: byId('adminKind').value || 'all', userId: user, now: now() });
      const totals = UsageStats.summarize(filtered);
      byId('adminCalls').textContent = number(totals.calls);
      byId('adminInputTokens').textContent = number(totals.inputTokens);
      byId('adminOutputTokens').textContent = number(totals.outputTokens);
      byId('adminCost').textContent = money(totals.totalCost);
      byId('adminAudioSeconds').textContent = number(totals.audioSeconds);
      const groups = UsageStats.groupByUser(records).filter(group => user === 'all' || group.userId === user);
      byId('adminUserRows').replaceChildren(...groups.map(group => row([group.email, number(group.calls), money(group.spent), dateText(group.lastUsedAt)])));
      const details = filtered.map(item => {
        const total = UsageStats.summarize([item]);
        return row([dateText(item.created_at), item.email || '', t(kindKeys[item.kind] || 'admin.agent'), item.model || '',
          number(total.inputTokens), number(total.outputTokens), number(total.audioSeconds), money(total.totalCost),
          t(item.status === 'success' ? 'admin.success' : 'admin.failed')]);
      });
      if (!details.length) { const node = row([t('admin.noRecords')]); node.children[0].colSpan = 9; details.push(node); }
      byId('adminUsageRows').replaceChildren(...details);
    }
    async function load() {
      if (!active || !authorized || busy) return;
      const ticket = revision; busy = true;
      byId('adminUsageMessage').textContent = t('shell.loading');
      try {
        const result = await client.rpc('admin_list_ai_usage');
        if (ticket !== revision) return;
        if (result.error || !Array.isArray(result.data)) throw result.error || new Error('Invalid usage');
        records = result.data; loaded = true; userOptions(); render();
        byId('adminUsageMessage').textContent = '';
      } catch (error) {
        if (ticket !== revision) return;
        if (error?.code === '42501') {
          setSession(null, false); byId('adminUsageMessage').textContent = t('admin.denied'); onDenied(error);
        } else byId('adminUsageMessage').textContent = t('admin.loadFailed');
      } finally { if (ticket === revision) busy = false; }
    }
    function setSession(session, allowed) {
      revision++; authorized = Boolean(session?.user && allowed); loaded = false; busy = false; records = [];
      byId('adminUserFilter').replaceChildren(option('all', t('admin.allUsers'))); byId('adminUserFilter').value = 'all';
      byId('adminUsageMessage').textContent = ''; render();
      if (!authorized) byId('adminUsageRows').replaceChildren();
    }
    function initialize() {
      if (active) return; active = true;
      byId('adminPeriod').value ||= 'month'; byId('adminKind').value ||= 'all';
      for (const id of ['adminPeriod', 'adminKind', 'adminUserFilter']) byId(id).onchange = render;
      byId('adminRefresh').onclick = load;
    }
    function dispose() {
      active = false; setSession(null, false);
      for (const id of ['adminPeriod', 'adminKind', 'adminUserFilter']) byId(id).onchange = null;
      byId('adminRefresh').onclick = null;
    }
    return { id: 'usage', title: t('shell.usage'), initialize, open: () => loaded ? undefined : load(), setSession, dispose, render, load };
  }
  return { createUsagePanel };
});
