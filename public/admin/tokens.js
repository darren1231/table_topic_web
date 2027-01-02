(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AdminTokens = factory();
})(globalThis, function () {
  function createTokensPanel({ client, document, t, onDenied = () => {} }) {
    const $ = id => document.getElementById(id);
    let active = false, allowed = false, revision = 0, loaded = false, busy = false, rows = [];
    const option = (value, text) => { const node = document.createElement('option'); node.value = value; node.textContent = text; return node; };
    function render() {
      const user = $('adminTokenUserFilter').value || 'all';
      const number = value => Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value).toLocaleString('zh-TW') : '—';
      const nodes = rows.filter(item => user === 'all' || item.user_id === user).map(item => {
        const row = document.createElement('tr');
        for (const value of [item.email || '', number(item.balance), number(item.streak),
          typeof item.last_check_in === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.last_check_in) ? item.last_check_in : '—']) {
          const cell = document.createElement('td'); cell.textContent = value; row.append(cell);
        }
        return row;
      });
      if (allowed && !nodes.length) {
        const row = document.createElement('tr'), cell = document.createElement('td');
        cell.textContent = t('admin.noTokenRecords'); cell.colSpan = 4; row.append(cell); nodes.push(row);
      }
      $('adminTokenRows').replaceChildren(...nodes);
    }
    async function load() {
      if (!active || !allowed || busy) return;
      const ticket = revision; busy = true; $('adminTokensMessage').textContent = t('shell.loading');
      try {
        const result = await client.rpc('admin_list_tokens');
        if (ticket !== revision) return;
        if (result.error || !Array.isArray(result.data)) throw result.error || new Error('Invalid tokens');
        rows = result.data; loaded = true;
        const selected = $('adminTokenUserFilter').value;
        $('adminTokenUserFilter').replaceChildren(option('all', t('admin.allUsers')), ...rows.map(row => option(row.user_id, row.email || '')));
        $('adminTokenUserFilter').value = rows.some(row => row.user_id === selected) ? selected : 'all';
        $('adminTokensMessage').textContent = ''; render();
      } catch (error) {
        if (ticket !== revision) return;
        if (error?.code === '42501') {
          setSession(null, false); $('adminTokensMessage').textContent = t('admin.denied'); onDenied(error);
        } else $('adminTokensMessage').textContent = t('admin.loadFailed');
      } finally { if (ticket === revision) busy = false; }
    }
    function setSession(session, authorized) {
      revision++; allowed = Boolean(session?.user && authorized); rows = []; loaded = false; busy = false;
      $('adminTokenUserFilter').replaceChildren(option('all', t('admin.allUsers'))); $('adminTokenUserFilter').value = 'all';
      $('adminTokensMessage').textContent = ''; render();
    }
    function initialize() {
      if (active) return; active = true;
      $('adminTokenUserFilter').setAttribute('aria-label', t('admin.user'));
      $('adminTokenUserFilter').onchange = render; $('adminTokensRefresh').onclick = load;
    }
    function dispose() {
      active = false; setSession(null, false); $('adminTokenUserFilter').onchange = null; $('adminTokensRefresh').onclick = null;
    }
    return { id: 'tokens', title: t('admin.tokensTitle'), initialize, open: () => loaded ? undefined : load(), setSession, dispose, render, load };
  }
  return { createTokensPanel };
});
