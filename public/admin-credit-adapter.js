(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AdminCreditAdapter = factory();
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
  return { createCreditAdapter };
});
