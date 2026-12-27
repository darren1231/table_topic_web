(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CommunityDomain = factory();
})(globalThis, function () {
  const limits = Object.freeze({ title: 100, before: 1000, after: 2000, grammarIssue: 1000,
    grammarExplanation: 1000, grammarRule: 1000, grammarExample: 1000, topic: 100, question: 500 });
  const fields = Object.freeze([...Object.keys(limits), 'language', 'tags']);
  const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  function postIssue(post) {
    if (!post || typeof post !== 'object' || Array.isArray(post) || Object.keys(post).some(key => !fields.includes(key))) return 'community.invalid';
    for (const [key, max] of Object.entries(limits)) {
      if (typeof post[key] !== 'string' || Array.from(post[key]).length > max
        || ['title', 'before', 'after'].includes(key) && !post[key].trim()) return 'community.invalid';
    }
    if (!['zh-TW', 'en-US', 'ja-JP', 'ar'].includes(post.language) || !Array.isArray(post.tags) || post.tags.length > 10
      || post.tags.some(tag => typeof tag !== 'string' || !tag.trim() || Array.from(tag).length > 30)) return 'community.invalid';
    return null;
  }
  function cardToPost(card, includeQuestion = false) {
    const post = {};
    for (const key of Object.keys(limits)) post[key] = typeof card[key] === 'string' ? card[key] : '';
    post.title = card.label || Array.from(card.after || card.before || '').slice(0, 60).join('');
    post.language = card.language;
    post.tags = Array.isArray(card.tags) ? card.tags.filter(tag => typeof tag === 'string').slice() : [];
    if (!includeQuestion) { post.topic = ''; post.question = ''; }
    return post;
  }
  function validPost(post) {
    if (!post || !uuid(post.id) || !Number.isFinite(Date.parse(post.created_at))) return false;
    const content = Object.fromEntries(fields.map(key => [key, post[key]]));
    return !postIssue(content) && (post.author_name === null || typeof post.author_name === 'string' && Array.from(post.author_name).length <= 40)
      && ['like_count', 'save_count'].every(key => Number.isSafeInteger(post[key]) && post[key] >= 0)
      && ['is_owner', 'liked', 'saved'].every(key => typeof post[key] === 'boolean');
  }
  function validSummary(post) {
    return post && uuid(post.id) && Number.isFinite(Date.parse(post.created_at))
      && typeof post.title === 'string' && Array.from(post.title).length <= 100
      && typeof post.excerpt === 'string' && Array.from(post.excerpt).length <= 120
      && (!Object.hasOwn(post, 'after') || typeof post.after === 'string' && Array.from(post.after).length <= 120)
      && ['zh-TW', 'en-US', 'ja-JP', 'ar'].includes(post.language)
      && (post.author_name === null || typeof post.author_name === 'string' && Array.from(post.author_name).length <= 40)
      && ['like_count', 'save_count'].every(key => Number.isSafeInteger(post[key]) && post[key] >= 0)
      && Object.keys(post).every(key => ['id', 'created_at', 'title', 'excerpt', 'after', 'language', 'author_name', 'like_count', 'save_count'].includes(key));
  }
  function postToCard(post, now = Date.now()) {
    if (!validPost(post)) throw new TypeError('Invalid community post');
    const stamp = new Date(now).toISOString();
    return { id: `community_${post.id}`, sourceType: 'community', sourceCommunityPostId: post.id,
      label: post.title, before: post.before, after: post.after, language: post.language, tags: post.tags.slice(),
      topic: post.topic, question: post.question, grammarIssue: post.grammarIssue, grammarExplanation: post.grammarExplanation,
      grammarRule: post.grammarRule, grammarExample: post.grammarExample, status: 'active', createdAt: stamp, updatedAt: stamp,
      introducedAt: null, dueAt: null, intervalDays: 0, easeFactor: 2.3, repetitions: 0, lapses: 0, lastRating: null, lastReviewedAt: null };
  }
  function detectPersonalData(text) {
    const found = [];
    const patterns = [
      ['email', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi],
      ['url', /(?:https?:\/\/|www\.)[^\s<>，。；、]+/gi],
      ['phone', /(?:\+?\d[\d ()-]{6,}\d)/g],
      ['number', /\d{8,}/g]
    ];
    for (const [kind, pattern] of patterns) for (const match of String(text).matchAll(pattern)) {
      if (kind === 'phone' && !/[+ ()-]/.test(match[0]) && !/^0\d{9}$/.test(match[0])) continue;
      const start = match.index, end = start + match[0].length;
      if (!found.some(item => start < item.end && end > item.start)) found.push({ kind, start, end, value: match[0] });
    }
    return found.sort((a, b) => a.start - b.start);
  }
  return { detectPersonalData, cardToPost, postIssue, validPost, validSummary, postToCard, uuid, fields, limits };
});
