(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./community-domain.js'));
  else root.CommunityUI = factory(root.CommunityDomain);
})(globalThis, function (Domain) {
  function createCommunityController({ document, adapter, repository, t, toast, onSignIn, onSaved, navigate, confirm,
    getLocale = () => 'en-US', schedule = fn => setTimeout(fn, 0), cancel = id => clearTimeout(id) }) {
    const $ = id => document.getElementById(id), cleanups = [], pending = new Set();
    let initialized = false, visible = false, user = null, revision = 0, previewVersion = 0;
    let shareSource = null, profileBusy = false, publishing = false, shareMessage = '', unsubscribe = null;
    let rows = [], page = 0, listBusy = false, listMessage = '', listVersion = 0, post = null, detailVersion = 0, detailMessage = '';
    let saving = false, liking = false, reporting = false, withdrawing = false;
    const listCleanups = [];
    const text = (tag, value, literal = false) => {
      const node = document.createElement(tag); node.textContent = value;
      if (literal) node.setAttribute('translate', 'no');
      return node;
    };
    function bind(id, event, handler) {
      const node = $(id); if (!node) return;
      node.addEventListener(event, handler); cleanups.push(() => node.removeEventListener(event, handler));
    }
    const current = (ticket, preview) => initialized && ticket === revision && (preview === undefined || preview === previewVersion);
    function defer(fn) {
      let id; id = schedule(() => { pending.delete(id); if (initialized) fn(); }); pending.add(id);
    }
    function closePreview() {
      previewVersion++; shareSource = null; publishing = false; profileBusy = false;
      $('communityShareDialog')?.close();
    }
    function clearShareInputs() {
      for (const key of Domain.fields) if ($(`communityField_${key}`)) $(`communityField_${key}`).value = '';
      $('communityNickname').value = ''; $('communityRules').checked = false;
    }
    function changeSession(session) {
      const next = session?.user || null;
      if (next?.id === user?.id) { user = next; return false; }
      user = next; revision++; closePreview(); closeDetail();
      rows = []; page = 0; listVersion++; listBusy = false; listMessage = '';
      clearShareInputs();
      shareMessage = ''; render(); return true;
    }
    async function requireUser() {
      const ticket = revision;
      try {
        const session = await adapter.session();
        if (!initialized) return false;
        if (ticket !== revision) return Boolean(user && user.id === session?.user?.id);
        changeSession(session);
      } catch { toast(t('community.network')); return false; }
      if (!user) { toast(t('community.signInRequired')); return false; }
      return true;
    }
    function readContent() {
      const content = {};
      for (const key of Object.keys(Domain.limits)) content[key] = $(`communityField_${key}`).value;
      content.language = $('communityField_language').value;
      content.tags = [...new Set($('communityField_tags').value.split(/[,，،]/).map(value => value.trim()).filter(Boolean))];
      if (!$('communityIncludeQuestion').checked) { content.topic = ''; content.question = ''; }
      return content;
    }
    function renderPrivacy() {
      if (!shareSource) { $('communityPrivacy').replaceChildren(); return; }
      const content = readContent();
      const fields = { ...content, tags: content.tags.join(', '), nickname: $('communityAnonymous').checked ? '' : $('communityNickname').value };
      const blocks = [];
      for (const [field, value] of Object.entries(fields)) {
        const matches = Domain.detectPersonalData(value); if (!matches.length) continue;
        const block = document.createElement('p'); block.setAttribute('translate', 'no');
        block.append(text('strong', `${t(`community.field.${field}`)}: `));
        let offset = 0;
        for (const match of matches) {
          block.append(document.createTextNode(value.slice(offset, match.start)));
          const mark = text('mark', match.value); mark.setAttribute('title', t(`community.pii.${match.kind}`)); block.append(mark);
          offset = match.end;
        }
        block.append(document.createTextNode(value.slice(offset))); blocks.push(block);
      }
      $('communityPrivacy').replaceChildren(text('p', t(blocks.length ? 'community.piiWarning' : 'community.piiHint')), ...blocks);
    }
    function render() {
      document.querySelectorAll('[data-community-i18n]').forEach(node => { node.textContent = t(node.dataset.communityI18n); });
      $('communityPagination').setAttribute('aria-label', t('community.title'));
      $('communitySignIn').classList.toggle('hidden', Boolean(user));
      $('communityMessage').textContent = !user ? t('community.signInRequired') : listMessage ? t(listMessage) : rows.length ? '' : t('community.empty');
      $('communityPublish').disabled = !user || profileBusy || publishing;
      $('communityPublish').textContent = t(publishing ? 'community.publishing' : 'community.publish');
      $('communityShareStatus').textContent = shareMessage ? t(shareMessage) : '';
      $('communityNickname').disabled = $('communityAnonymous').checked;
      $('communityQuestionFields').classList.toggle('hidden', !$('communityIncludeQuestion').checked);
      renderPrivacy(); renderList(); renderDetail();
    }
    function renderList() {
      listCleanups.splice(0).forEach(cleanup => cleanup());
      const articles = rows.map(row => {
        const article = document.createElement('article'); article.className = 'community-post'; article.setAttribute('translate', 'no');
        const open = text('button', row.title); open.type = 'button'; open.className = 'text-button'; open.dataset.communityPost = row.id;
        const click = () => openPost(row.id); open.addEventListener('click', click);
        listCleanups.push(() => open.removeEventListener('click', click));
        article.append(open, sentenceComparison(row.excerpt, row.after), text('small', `${row.language} · ${row.author_name || t('community.anonymous')}`),
          text('p', t('community.counts', { likes: row.like_count, saves: row.save_count })));
        return article;
      });
      $('communityList').replaceChildren(...articles);
      $('communityPage').textContent = String(page + 1);
      $('communityPrevious').disabled = !user || listBusy || page === 0;
      $('communityNext').disabled = !user || listBusy || rows.length < 20;
      $('communityRefresh').disabled = !user || listBusy;
    }
    function closeDetail() {
      detailVersion++; post = null; detailMessage = ''; saving = liking = reporting = withdrawing = false;
      $('communityReportReason').value = '';
      $('communityDetailDialog')?.close(); $('communityDetailBody')?.replaceChildren();
    }
    function sentenceComparison(before, after) {
      const card = document.createElement('div'); card.className = 'comparison-card community-comparison';
      for (const [key, value] of [['before', before], ['after', after]]) {
        if (typeof value !== 'string') continue;
        const sentence = document.createElement('div'); sentence.className = `sentence-${key}`;
        const label = text('span', t(`community.field.${key}`)); label.className = 'sentence-tag';
        sentence.append(label, text('p', value, true)); card.append(sentence);
      }
      return card;
    }
    function renderDetail() {
      $('communityDetailStatus').textContent = detailMessage ? t(detailMessage) : '';
      $('communityDetailTitle').textContent = post?.title || '';
      $('communityDetailTitle').setAttribute('translate', 'no');
      const blocks = [];
      if (post) {
        blocks.push(sentenceComparison(post.before, post.after));
        for (const key of Object.keys(Domain.limits).filter(key => !['title', 'before', 'after'].includes(key))) {
          if (!post[key]) continue;
          const note = document.createElement('p');
          note.append(text('strong', `${t(`community.field.${key}`)}: `), text('span', post[key], true)); blocks.push(note);
        }
        blocks.push(text('p', `${post.language} · ${post.author_name || t('community.anonymous')} · ${post.tags.join(', ')}`, true));
        blocks.push(text('p', t('community.counts', { likes: post.like_count, saves: post.save_count })));
      }
      $('communityDetailBody').replaceChildren(...blocks);
      $('communitySave').disabled = !post || saving || withdrawing || Boolean(repository.getCommunityCardStatus(post?.id));
      $('communityLike').disabled = !post || liking || withdrawing;
      $('communityReport').disabled = !post || reporting || withdrawing;
      $('communityWithdraw').disabled = !post || withdrawing;
      $('communityWithdraw').classList.toggle('hidden', !post?.is_owner);
      $('communityLike').textContent = t(post?.liked ? 'community.unlike' : 'community.like');
    }
    async function load(target = page) {
      if (!initialized || listBusy || !await requireUser()) return;
      if (listBusy) return;
      const ticket = revision, request = ++listVersion; listBusy = true; listMessage = 'community.loading'; render();
      try {
        const result = await adapter.list(target);
        if (!current(ticket) || request !== listVersion) return;
        rows = result; page = target; listMessage = '';
      } catch (error) { if (current(ticket) && request === listVersion) listMessage = error.messageKey || 'community.network'; }
      finally { if (current(ticket) && request === listVersion) { listBusy = false; render(); } }
    }
    const sameDetail = (ticket, request) => current(ticket) && request === detailVersion;
    async function openPost(id) {
      if (!initialized || !await requireUser()) return;
      closeDetail(); const ticket = revision, request = ++detailVersion;
      $('communityReportReason').value = ''; detailMessage = 'community.loading'; render(); $('communityDetailDialog').showModal();
      try {
        const result = await adapter.get(id); if (!sameDetail(ticket, request)) return;
        post = result; detailMessage = '';
      } catch (error) { if (sameDetail(ticket, request)) detailMessage = error.messageKey || 'community.network'; }
      if (sameDetail(ticket, request)) render();
    }
    function updateSummary() {
      rows = rows.map(row => row.id === post.id ? { ...row, like_count: post.like_count, save_count: post.save_count } : row);
    }
    async function save() {
      if (!initialized || !post || saving || repository.getCommunityCardStatus(post.id)) return;
      const ticket = revision, request = detailVersion, dataVersion = repository.getGeneration();
      saving = true; detailMessage = ''; render();
      try {
        const result = await adapter.save(post.id);
        if (!sameDetail(ticket, request) || dataVersion !== repository.getGeneration()) return;
        let outcome;
        try { outcome = repository.saveCommunityPost(result.post); }
        catch { detailMessage = 'community.saveFailed'; return; }
        post = { ...post, saved: true, save_count: result.post.save_count }; updateSummary();
        detailMessage = outcome.status === 'added' ? 'community.saved' : 'community.alreadySaved';
        try { onSaved(); } catch {}
      } catch (error) { if (sameDetail(ticket, request)) detailMessage = error.messageKey || 'community.network'; }
      finally { if (sameDetail(ticket, request)) { saving = false; render(); } }
    }
    async function like() {
      if (!initialized || !post || liking) return;
      const ticket = revision, request = detailVersion; liking = true; detailMessage = ''; render();
      try {
        const result = await adapter.like(post.id, !post.liked); if (!sameDetail(ticket, request)) return;
        post = { ...post, liked: result.liked, like_count: result.like_count }; updateSummary();
      } catch (error) { if (sameDetail(ticket, request)) detailMessage = error.messageKey || 'community.network'; }
      finally { if (sameDetail(ticket, request)) { liking = false; render(); } }
    }
    async function report() {
      if (!initialized || !post || reporting) return;
      const reason = $('communityReportReason').value;
      if (!reason.trim() || Array.from(reason).length > 1000) { detailMessage = 'community.invalid'; render(); return; }
      const ticket = revision, request = detailVersion; reporting = true; detailMessage = ''; render();
      try { await adapter.report(post.id, reason); if (sameDetail(ticket, request)) detailMessage = 'community.reported'; }
      catch (error) { if (sameDetail(ticket, request)) detailMessage = error.messageKey || 'community.network'; }
      finally { if (sameDetail(ticket, request)) { reporting = false; render(); } }
    }
    async function withdraw() {
      if (!initialized || !post?.is_owner || withdrawing || !confirm(t('community.withdrawConfirm'))) return;
      const ticket = revision, request = detailVersion, id = post.id; withdrawing = true; render();
      try {
        await adapter.withdraw(id); if (!sameDetail(ticket, request)) return;
        rows = rows.filter(row => row.id !== id); listVersion++; listBusy = false; closeDetail(); render(); await load();
      } catch (error) { if (sameDetail(ticket, request)) detailMessage = error.messageKey || 'community.network'; }
      finally { if (sameDetail(ticket, request)) { withdrawing = false; render(); } }
    }
    function onNavigate(view) {
      visible = view === 'community';
      if (visible) return load();
      listVersion++; listBusy = false; closePreview(); closeDetail();
    }
    async function openShare(card) {
      if (!initialized || !await requireUser()) return;
      closePreview(); const ticket = revision, preview = ++previewVersion;
      shareSource = Domain.cardToPost(card, true); const content = Domain.cardToPost(card);
      for (const key of Object.keys(Domain.limits)) $(`communityField_${key}`).value = content[key];
      $('communityField_language').value = content.language; $('communityField_tags').value = content.tags.join(', ');
      $('communityNickname').value = ''; $('communityAnonymous').checked = false; $('communityRules').checked = false;
      $('communityIncludeQuestion').checked = false; shareMessage = ''; profileBusy = true;
      render(); $('communityShareDialog').showModal();
      try {
        const profile = await adapter.profile(); if (!current(ticket, preview)) return;
        if (profile) {
          $('communityNickname').value = profile.nickname; $('communityAnonymous').checked = profile.anonymous;
          $('communityRules').checked = profile.rules_accepted;
        }
      } catch (error) { if (current(ticket, preview)) shareMessage = error.messageKey || 'community.network'; }
      finally { if (current(ticket, preview)) { profileBusy = false; render(); } }
    }
    async function publish() {
      if (!initialized || !shareSource || publishing || profileBusy || !user) return;
      const content = readContent(), nickname = $('communityNickname').value.trim(), anonymous = $('communityAnonymous').checked;
      if (Domain.postIssue(content) || !$('communityRules').checked || !anonymous && !nickname
        || Array.from(nickname).length > 40 || nickname.includes('@')) { shareMessage = 'community.invalid'; render(); return; }
      const ticket = revision, preview = previewVersion; publishing = true; shareMessage = ''; render();
      try {
        await adapter.setProfile(anonymous ? '' : nickname, anonymous, true);
        if (!current(ticket, preview)) return;
        await adapter.publish(content);
        if (!current(ticket, preview)) return;
        closePreview(); toast(t('community.published')); navigate('community');
      } catch (error) { if (current(ticket, preview)) shareMessage = error.messageKey || 'community.network'; }
      finally { if (current(ticket, preview)) { publishing = false; render(); } }
    }
    async function initialize() {
      if (initialized) return;
      initialized = true;
      bind('communityCancel', 'click', closePreview);
      bind('communityShareDialog', 'cancel', event => { event.preventDefault(); closePreview(); });
      bind('communityShareDialog', 'close', () => { if (shareSource && !$('communityShareDialog').open) closePreview(); });
      bind('communityPublish', 'click', publish);
      bind('communitySignIn', 'click', onSignIn);
      bind('communityRefresh', 'click', () => load());
      bind('communityPrevious', 'click', () => load(Math.max(0, page - 1)));
      bind('communityNext', 'click', () => load(page + 1));
      bind('communityCloseDetail', 'click', closeDetail);
      bind('communityDetailDialog', 'cancel', event => { event.preventDefault(); closeDetail(); });
      bind('communityDetailDialog', 'close', () => { if (!$('communityDetailDialog').open) closeDetail(); });
      bind('communitySave', 'click', save); bind('communityLike', 'click', like);
      bind('communityReport', 'click', report); bind('communityWithdraw', 'click', withdraw);
      for (const key of Domain.fields) bind(`communityField_${key}`, 'input', renderPrivacy);
      bind('communityNickname', 'input', renderPrivacy);
      bind('communityAnonymous', 'change', render);
      bind('communityIncludeQuestion', 'change', () => {
        for (const key of ['topic', 'question']) $(`communityField_${key}`).value = $('communityIncludeQuestion').checked ? shareSource?.[key] || '' : '';
        render();
      });
      unsubscribe = adapter.watchSession(session => {
        if (!initialized) return;
        if (changeSession(session)) defer(() => { render(); if (visible && user) load(); });
      });
      const ticket = revision;
      try { const session = await adapter.session(); if (current(ticket)) changeSession(session); }
      catch { if (current(ticket)) toast(t('community.network')); }
      if (initialized) render();
    }
    function dispose() {
      initialized = false; revision++; closePreview(); closeDetail(); user = null; visible = false; rows = []; listVersion++;
      clearShareInputs();
      cleanups.splice(0).forEach(cleanup => cleanup()); unsubscribe?.(); unsubscribe = null;
      listCleanups.splice(0).forEach(cleanup => cleanup());
      pending.forEach(cancel); pending.clear(); render();
    }
    return { initialize, dispose, render, openShare, publish, closePreview, load, openPost, closeDetail, save, like, report, withdraw, onNavigate };
  }
  return { createCommunityController };
});
