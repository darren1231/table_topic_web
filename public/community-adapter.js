(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./community-domain.js'));
  else root.CommunityAdapter = factory(root.CommunityDomain);
})(globalThis, function (Domain) {
  const fail = key => Object.assign(new Error(key), { messageKey: key });
  const validProfile = value => value === null || value && typeof value.nickname === 'string' && Array.from(value.nickname).length <= 40
    && !value.nickname.includes('@') && typeof value.anonymous === 'boolean' && value.rules_accepted === true;
  const validReport = row => row && Domain.uuid(row.id) && Domain.uuid(row.post_id) && Number.isFinite(Date.parse(row.created_at))
    && typeof row.reason === 'string' && Array.from(row.reason).length <= 1000 && typeof row.title === 'string'
    && ['open', 'resolved'].includes(row.status);
  function createCommunityAdapter({ client }) {
    async function call(name, params, check) {
      if (!client) throw fail('community.unavailable');
      let result;
      try { result = await client.rpc(name, params); } catch { throw fail('community.network'); }
      if (result?.error) {
        const code = result.error.code;
        throw fail(code === '22023' ? 'community.invalid' : code === '42501' ? 'community.denied'
          : ['PGRST301', 'PGRST302', 'PGRST303'].includes(code) ? 'community.signInRequired'
          : ['PGRST202', '42883'].includes(code) ? 'community.unavailable' : 'community.network');
      }
      if (!check(result?.data)) throw fail('community.invalidRemote');
      return result.data;
    }
    function page(value) { if (!Number.isInteger(value) || value < 0 || value > 10000) throw fail('community.invalid'); return value; }
    function id(value) { if (!Domain.uuid(value)) throw fail('community.invalid'); return value; }
    return {
      async session() {
        if (!client) return null;
        try {
          const result = await client.auth.getSession();
          if (result.error) throw Error();
          return result.data?.session || null;
        } catch { throw fail('community.network'); }
      },
      watchSession(handler) {
        const result = client?.auth.onAuthStateChange((_event, session) => handler(session));
        return () => result?.data?.subscription?.unsubscribe();
      },
      profile: () => call('community_profile', {}, validProfile),
      setProfile: (nickname, anonymous, accepted) => call('community_set_profile', {
        p_nickname: nickname, p_anonymous: anonymous, p_accept_rules: accepted }, validProfile),
      async publish(content) {
        if (Domain.postIssue(content)) throw fail('community.invalid');
        return call('community_publish', { p_content: content }, Domain.validPost);
      },
      async list(value = 0) {
        return call('community_list', { p_page: page(value) }, value => Array.isArray(value) && value.length <= 20 && value.every(Domain.validSummary));
      },
      async get(value) { return call('community_get', { p_post_id: id(value) }, Domain.validPost); },
      async withdraw(value) { return call('community_withdraw', { p_post_id: id(value) }, value => value === true); },
      async save(value, saved = true) {
        if (typeof saved !== 'boolean') throw fail('community.invalid');
        return call('community_save', { p_post_id: id(value), p_saved: saved }, value => value && Domain.validPost(value.post)
          && typeof value.already === 'boolean' && Number.isFinite(value.reward) && value.reward >= 0);
      },
      async like(value, liked) {
        if (typeof liked !== 'boolean') throw fail('community.invalid');
        return call('community_like', { p_post_id: id(value), p_liked: liked }, Domain.validPost);
      },
      async report(value, reason) {
        if (typeof reason !== 'string' || !reason.trim() || Array.from(reason).length > 1000) throw fail('community.invalid');
        return call('community_report', { p_post_id: id(value), p_reason: reason }, value => value === true);
      },
      async reports(value = 0) {
        return call('admin_community_reports', { p_page: page(value) }, value => Array.isArray(value) && value.length <= 20 && value.every(validReport));
      },
      async hide(value) { return call('admin_community_hide', { p_post_id: id(value) }, value => value === true); }
    };
  }
  function fromConfig({ config, createClient }) {
    let client = null;
    try { if (config?.url && config?.anonKey && createClient) client = createClient(config.url, config.anonKey); } catch {}
    return createCommunityAdapter({ client });
  }
  return { createCommunityAdapter, fromConfig };
});
