(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TokenUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function rewardLine(status) {
    return status.checkedIn
      ? { key: 'tokens.tomorrowReward', count: [10, 20, 30, 50, 80, 100][Math.min(status.streak, 5)] }
      : { key: 'tokens.todayReward', count: status.reward };
  }
  function fail(code) {
    const keys = { unauthorized: 'systemAi.signInAgain', insufficient_tokens: 'tokens.insufficient', makeup_unavailable: 'tokens.makeupUnavailable',
      invalid_input: 'tokens.invalidInput', network_error: 'tokens.networkError', unavailable: 'tokens.unavailable' };
    return Object.assign(new Error('Token request failed'), { code, messageKey: keys[code] || keys.unavailable });
  }
  function validStatus(data) {
    if (!data || !['balance', 'streak', 'reward', 'makeupCost'].every(key => Number.isSafeInteger(data[key]) && data[key] >= 0)
      || typeof data.checkedIn !== 'boolean' || typeof data.canMakeup !== 'boolean') throw fail('unavailable');
    return { balance: data.balance, streak: data.streak, checkedIn: data.checkedIn, canMakeup: data.canMakeup, makeupCost: data.makeupCost, reward: data.reward };
  }
  function rate(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw fail('unavailable');
    return value;
  }
  function validCheckIn(value) {
    return Boolean(value && typeof value.checkedIn === 'boolean'
      && ['reward', 'streak', 'balance'].every(key => Number.isSafeInteger(value[key]) && value[key] >= 0));
  }
  function createClient({ fetch, getAccessToken }) {
    async function send(action, body) {
      let token;
      try { token = await getAccessToken(); } catch { throw fail('unauthorized'); }
      if (!token) throw fail('unauthorized');
      let response;
      try { response = await fetch(`/api/tokens/${action}`, { method: action === 'status' ? 'GET' : 'POST',
        headers: { Authorization: `Bearer ${token}`, ...(action === 'status' ? {} : { 'Content-Type': 'application/json' }) },
        ...(action === 'status' ? {} : { body: JSON.stringify(body || {}) }) });
      } catch { throw fail('network_error'); }
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 401) throw fail('unauthorized');
        if (response.status === 400 && ['insufficient_tokens', 'makeup_unavailable', 'invalid_input'].includes(data?.error)) throw fail(data.error);
        throw fail('unavailable');
      }
      if (action === 'status') return { ...validStatus(data), exchangeRate: rate(data.exchangeRate) };
      if (action === 'makeup') return validStatus(data);
      if (!data || !Number.isInteger(data.units) || data.units !== body.units || data.tokensSpent !== body.units * 1000) throw fail('unavailable');
      return { units: data.units, tokensSpent: data.tokensSpent, creditAdded: rate(data.creditAdded), rateUsd: rate(data.rateUsd), status: validStatus(data.status) };
    }
    return { status: () => send('status'), makeup: () => send('makeup'), exchange: units => send('exchange', { units }) };
  }
  function createTokenController({ document, tokenApi, getOwner, t, getLocale, confirm, onSignIn, onExchanged }) {
    const $ = selector => document.querySelector(selector);
    let state = null, revision = 0, busy = false, errorKey = null, actionMessage = null;
    let checkIn = null, owner = getOwner(), initialized = false, removers = [];
    const number = value => new Intl.NumberFormat(getLocale()).format(value);
    const money = value => new Intl.NumberFormat(getLocale(),
      { maximumSignificantDigits: 12 }).format(value);
    function availableUnits() {
      if (!state) return 0;
      const balanceUnits = Math.floor(state.balance / 1000);
      const creditUnits = state.exchangeRate > 0
        ? Math.floor(Number.MAX_VALUE / state.exchangeRate) : 2147483;
      return Math.min(2147483, balanceUnits, creditUnits);
    }
    function render() {
      const signedIn = Boolean(getOwner());
      $('#tokenHeader').textContent = !signedIn ? t('tokens.signInHint') : state
        ? t('tokens.header', { balance: number(state.balance), streak: number(state.streak) })
        : t(errorKey || 'tokens.loading');
      $('#tokenHeader').setAttribute('aria-label', t(signedIn ? 'tokens.title' : 'tokens.signInHint'));
      for (const [id, key] of [['tokenTitle', 'title'], ['tokenUnitsLabel', 'unitsLabel'],
        ['tokenExchangeButton', 'exchange'], ['tokenRules', 'rules']]) {
        $('#' + id).textContent = t('tokens.' + key);
      }
      $('#tokenClose').setAttribute('aria-label', t('tokens.close'));
      $('#tokenSigninButton').textContent = t('systemAi.signInButton');
      $('#tokenSigninButton').classList.toggle('hidden', signedIn && errorKey !== 'systemAi.signInAgain');
      $('#tokenBalance').textContent = state ? t('tokens.balance', { count: number(state.balance) }) : '';
      $('#tokenStreak').textContent = state ? t('tokens.streak', { count: number(state.streak) }) : '';
      $('#tokenToday').textContent = state ? t(state.checkedIn ? 'tokens.checkedIn' : 'tokens.notCheckedIn') : '';
      const reward = state && rewardLine(state);
      $('#tokenRewardLine').textContent = reward ? t(reward.key, { count: number(reward.count) }) : '';
      $('#tokenMakeupButton').textContent = t('tokens.makeup',
        { count: number(state?.makeupCost ?? 200) });
      $('#tokenMakeupButton').classList.toggle('hidden', !signedIn || !state?.canMakeup);
      $('#tokenMakeupButton').disabled = busy || !state?.canMakeup;
      const units = availableUnits();
      $('#tokenExchangeHint').textContent = state ? t('tokens.exchangeHint', {
        units: number(units), credit: money(units * state.exchangeRate) }) : '';
      $('#tokenExchangeUnits').max = String(units);
      $('#tokenExchangeUnits').disabled = busy || units < 1;
      const selected = Number($('#tokenExchangeUnits').value);
      $('#tokenExchangeButton').disabled = busy || !Number.isInteger(selected)
        || selected < 1 || selected > units;
      $('#tokenPanelMessage').textContent = actionMessage
        ? t(actionMessage.key, actionMessage.variables)
        : errorKey ? t(errorKey) : signedIn && !state ? t('tokens.loading') : '';
      $('#tokenCheckInNotice').classList.toggle('hidden', !checkIn);
      $('#tokenCheckInNotice').textContent = checkIn
        ? t('tokens.checkInNotice', { streak: number(checkIn.streak), reward: number(checkIn.reward) }) : '';
    }
    function adoptOwner(nextOwner) {
      if (owner === nextOwner) return;
      owner = nextOwner; revision++; state = null; busy = false;
      errorKey = null; actionMessage = null; checkIn = null;
    }
    function current(requestOwner, requestRevision) {
      return requestOwner === getOwner() && requestRevision === revision;
    }
    async function refresh() {
      const requestOwner = getOwner();
      if (!requestOwner || busy) return;
      adoptOwner(requestOwner);
      const requestRevision = ++revision;
      try {
        const data = await tokenApi(requestOwner).status();
        if (!current(requestOwner, requestRevision)) return;
        state = data; errorKey = null;
      } catch (error) {
        if (!current(requestOwner, requestRevision)) return;
        state = null; errorKey = error.messageKey || 'tokens.unavailable';
      }
      render();
    }
    async function open() {
      const requestOwner = getOwner();
      if (!requestOwner) { onSignIn(); return; }
      adoptOwner(requestOwner);
      actionMessage = null; render(); $('#tokenDialog').showModal();
      await refresh();
    }
    async function act(action) {
      const requestOwner = getOwner();
      if (!requestOwner || !state || busy) return;
      const units = Number($('#tokenExchangeUnits').value), available = availableUnits();
      if (action === 'makeup' && !state.canMakeup) return;
      if (action === 'exchange' && (!Number.isInteger(units) || units < 1 || units > available)) return;
      const variables = action === 'makeup' ? { count: number(state.makeupCost) }
        : { count: number(units * 1000), credit: number(units * state.exchangeRate) };
      if (!confirm(t(action === 'makeup' ? 'tokens.confirmMakeup' : 'tokens.confirmExchange', variables))) return;
      const requestRevision = ++revision;
      busy = true; actionMessage = null; render();
      try {
        const data = await tokenApi(requestOwner)[action](units);
        if (!current(requestOwner, requestRevision)) return;
        state = action === 'makeup' ? { ...data, exchangeRate: state.exchangeRate }
          : { ...data.status, exchangeRate: data.rateUsd };
        errorKey = null;
        actionMessage = { key: action === 'makeup' ? 'tokens.makeupDone' : 'tokens.exchangeDone',
          variables: { credit: number(data.creditAdded || 0) } };
        if (action === 'exchange') await onExchanged();
      } catch (error) {
        if (!current(requestOwner, requestRevision)) return;
        const key = error.messageKey || 'tokens.unavailable';
        actionMessage = { key }; errorKey = error.code === 'unauthorized' ? key : null;
        if (error.code === 'unauthorized') state = null;
      } finally {
        if (current(requestOwner, requestRevision)) {
          busy = false; render();
          await refresh();
        }
      }
    }
    function resetForOwner(nextOwner) {
      owner = nextOwner || null; revision++;
      state = null; busy = false; errorKey = null; actionMessage = null; checkIn = null;
      if ($('#tokenDialog').open) $('#tokenDialog').close();
      render();
    }
    function setCheckIn(value, { render: shouldRender = true } = {}) {
      checkIn = validCheckIn(value) && value.checkedIn
        ? { streak: value.streak, reward: value.reward } : null;
      if (shouldRender) render();
    }
    function listen(element, type, handler) {
      element.addEventListener(type, handler);
      removers.push(() => element.removeEventListener(type, handler));
    }
    function initialize() {
      if (initialized) return;
      initialized = true;
      owner = getOwner() || null;
      listen($('#tokenHeader'), 'click', () => { void open(); });
      listen($('#tokenClose'), 'click', () => $('#tokenDialog').close());
      listen($('#tokenSigninButton'), 'click', onSignIn);
      listen($('#tokenMakeupButton'), 'click', () => { void act('makeup'); });
      listen($('#tokenExchangeButton'), 'click', () => { void act('exchange'); });
      listen($('#tokenExchangeUnits'), 'input', render);
      render();
    }
    function dispose() {
      if (!initialized) return;
      removers.splice(0).forEach(remove => remove());
      initialized = false; revision++; busy = false;
    }
    return { initialize, dispose, open, refresh, resetForOwner, setCheckIn, render };
  }
  return { rewardLine, validCheckIn, createClient, createTokenController };
});
