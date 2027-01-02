(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AdminCreditUI = factory();
})(globalThis, function () {
  const numeric = value => (typeof value === 'number' || typeof value === 'string')
    && String(value).trim() !== '' && Number.isFinite(Number(value));
  function createCreditAdapter({ client }) {
    async function rpc(name, args, valid) {
      try {
        const result = await client.rpc(name, args);
        if (result.error) {
          const key = result.error.code === '42501' ? 'denied'
            : result.error.message === 'insufficient_ai_credit' ? 'insufficient' : 'failed';
          throw new Error(`adminCredit.${key}`);
        }
        if (!valid(result.data)) throw new Error('adminCredit.failed');
        return result.data;
      } catch (error) {
        if (['adminCredit.denied', 'adminCredit.insufficient'].includes(error.message)) throw error;
        throw new Error('adminCredit.failed');
      }
    }
    return {
      list: () => rpc('admin_list_ai_credit', {}, data => Array.isArray(data) && data.every(row =>
        row && typeof row.user_id === 'string' && (row.email === null || typeof row.email === 'string')
        && ['spent', 'bonus_credit', 'base_credit', 'remaining'].every(key => numeric(row[key]))
        && Number(row.spent) >= 0 && Number(row.base_credit) >= 0 && Number(row.remaining) >= 0)),
      history: id => rpc('admin_list_ai_credit_adjustments', { p_user_id: id }, data => Array.isArray(data) && data.every(row =>
        row && typeof row.id === 'string' && typeof row.reason === 'string' && numeric(row.credit_usd)
        && typeof row.created_at === 'string' && Number.isFinite(Date.parse(row.created_at))
        && [row.email, row.admin_email].every(value => value === null || typeof value === 'string'))),
      adjust: (id, amount, reason) => rpc('admin_adjust_ai_credit', { p_user_id: id, p_credit_usd: amount, p_reason: reason },
        data => data && typeof data.id === 'string' && numeric(data.remaining) && Number(data.remaining) >= 0),
    };
  }
  function createCreditAdmin({ document, adapter, t, confirm = message => globalThis.confirm(message), onDenied = () => {} }) {
    let loaded = false;
    const $ = id => document.getElementById(id), cleanups = [], rowCleanups = [];
    let active = false, allowed = false, revision = 0, historyRevision = 0;
    let rows = [], history = [], selected = null, busy = false, historyBusy = false, message = '';
    const money = value => `US$${Number(value).toFixed(6)}`;
    const cell = value => { const node = document.createElement('td'); node.textContent = value ?? ''; return node; };
    function render() {
      rowCleanups.splice(0).forEach(fn => fn());
      $('adminCreditMessage').textContent = message ? t(message) : '';
      $('adminCreditLoad').disabled = !allowed || busy;
      $('adminCreditSubmit').disabled = !allowed || busy || !selected;
      $('adminCreditAmount').disabled = busy || !selected;
      $('adminCreditReason').disabled = busy || !selected;
      $('adminCreditSelected').textContent = selected ? rows.find(row => row.user_id === selected)?.email || selected : '';
      const query = $('adminCreditSearch').value.toLowerCase();
      const visible = rows.filter(row => String(row.email || '').toLowerCase().includes(query));
      visible.sort((a, b) => ($('adminCreditSort').value === 'desc' ? -1 : 1) * (Number(a.remaining) - Number(b.remaining)));
      $('adminCreditRows').replaceChildren(...visible.map(item => {
        const row = document.createElement('tr'), action = cell(''), button = document.createElement('button');
        button.type = 'button'; button.textContent = t('adminCredit.manage'); button.disabled = busy;
        const click = () => select(item.user_id);
        button.addEventListener('click', click); rowCleanups.push(() => button.removeEventListener('click', click)); action.append(button);
        row.append(cell(item.email), cell(money(item.spent)), cell(money(item.bonus_credit)), cell(money(item.remaining)), action);
        return row;
      }));
      $('adminCreditHistory').replaceChildren(...history.map(item => {
        const row = document.createElement('tr');
        row.append(cell(new Date(item.created_at).toLocaleString('zh-TW')), cell(item.admin_email), cell(item.email),
          cell(money(item.credit_usd)), cell(item.reason)); return row;
      }));
      $('adminCreditHistoryStatus').textContent = historyBusy ? t('adminCredit.loading') : '';
    }
    function fail(error) {
      message = error.message || 'adminCredit.failed';
      if (message === 'adminCredit.denied') { setSession(null, false); onDenied({ code: '42501' }); }
    }
    async function load() {
      if (!active || !allowed || busy) return;
      const ticket = revision; busy = true; message = 'adminCredit.loading'; render();
      try { const result = await adapter.list(); if (ticket === revision) { rows = result; loaded = true; message = ''; } }
      catch (error) { if (ticket === revision) fail(error); }
      finally { if (ticket === revision) { busy = false; render(); } }
    }
    async function select(id) {
      if (!active || !allowed || busy || !rows.some(row => row.user_id === id)) return;
      const ticket = revision, historyTicket = ++historyRevision;
      selected = id; history = []; historyBusy = true; message = ''; render();
      try {
        const result = await adapter.history(id);
        if (ticket === revision && historyTicket === historyRevision) history = result;
      } catch (error) { if (ticket === revision && historyTicket === historyRevision) fail(error); }
      finally { if (ticket === revision && historyTicket === historyRevision) { historyBusy = false; render(); } }
    }
    async function adjust() {
      if (!active || !allowed || busy || !selected) return;
      const amount = $('adminCreditAmount').value.trim(), reason = $('adminCreditReason').value.trim();
      if (!/^[+-]?\d+(?:\.\d{1,4})?$/.test(amount) || !Number(amount) || Math.abs(Number(amount)) > 100
        || !reason || Array.from($('adminCreditReason').value).length > 200) {
        message = 'adminCredit.invalid'; render(); return;
      }
      if (!confirm(`${t('adminCredit.confirm')}\n${$('adminCreditSelected').textContent}\n${amount} USD\n${reason}`)) return;
      const ticket = revision, id = selected;
      ++historyRevision; historyBusy = false; busy = true; message = ''; render();
      let saved = false;
      try {
        await adapter.adjust(id, amount, reason);
        if (ticket !== revision) return;
        saved = true;
        const nextRows = await adapter.list();
        if (ticket !== revision) return;
        rows = nextRows;
        const nextHistory = await adapter.history(id);
        if (ticket !== revision) return;
        history = nextHistory; message = 'adminCredit.saved';
        $('adminCreditAmount').value = ''; $('adminCreditReason').value = '';
      } catch (error) {
        if (ticket === revision) {
          if (error.message === 'adminCredit.denied') fail(error);
          else message = saved ? 'adminCredit.reloadFailed' : error.message || 'adminCredit.failed';
        }
      } finally { if (ticket === revision) { busy = false; render(); } }
    }
    function setSession(session, authorized) {
      loaded = false; ++revision; ++historyRevision; allowed = Boolean(session?.user && authorized);
      rows = []; history = []; selected = null; busy = false; historyBusy = false; message = '';
      $('adminCreditAmount').value = ''; $('adminCreditReason').value = ''; render();
    }
    function initialize() {
      if (active) return;
      active = true;
      for (const [id, event, handler] of [['adminCreditLoad', 'click', load], ['adminCreditSearch', 'input', render],
        ['adminCreditSort', 'change', render], ['adminCreditForm', 'submit', event => { event.preventDefault(); return adjust(); }]]) {
        $(id).addEventListener(event, handler); cleanups.push(() => $(id).removeEventListener(event, handler));
      }
      render();
    }
    function dispose() {
      active = false; setSession(null, false);
      cleanups.splice(0).forEach(fn => fn()); rowCleanups.splice(0).forEach(fn => fn());
    }
    return { id: 'credit', title: t('adminCredit.title'), initialize, dispose, setSession,
      open: () => loaded ? undefined : load(), render, load, select, adjust };
  }
  return { createCreditAdmin, createCreditAdapter };
});
