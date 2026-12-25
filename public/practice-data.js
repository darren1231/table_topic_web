(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./practice-stats.js'), require('./practice-display.js'));
  else root.PracticeData=factory(root.PracticeStats, root.PracticeDisplay);
})(typeof globalThis!=='undefined'?globalThis:this,function(PracticeStats, PracticeDisplay){
  const { localDateKey, inferLanguage } = PracticeStats;
  function repair(record, key, value) {
    if (record[key] !== undefined && JSON.stringify(record[key]) !== JSON.stringify(value)) {
      if (!isRecord(record._startupOriginals)) record._startupOriginals = {};
      if (!Object.hasOwn(record._startupOriginals, key)) record._startupOriginals[key] = record[key];
    }
    record[key] = value;
  }
  // Legacy startup API intentionally normalizes its owned data in place.
  // Imported data is validated before this function can touch it.
  function ensureDataSchema(saved) {
    if (!isRecord(saved)) saved = { history: [] };
    for (const key of ['history', 'reviewCards', 'reviewEvents', 'scripts', 'apiUsage']) {
      if (!Array.isArray(saved[key])) saved[key] = [];
    }
    saved.version = 5;
    const limit = saved.reviewSettings?.newCardsPerDay;
    saved.reviewSettings = { ...(isRecord(saved.reviewSettings) ? saved.reviewSettings : {}),
      newCardsPerDay: Number.isInteger(limit) && limit >= 0 && limit <= 200 ? limit : 10 };
    const display = PracticeDisplay.normalize(saved);
    for (const key of ['history', 'apiUsage']) saved[key].forEach((entry, index) => Object.assign(entry, display[key][index]));
    saved.history.forEach((entry, index) => {
      entry.id ||= `legacy_${entry.date || 'date'}_${index}`;
      if (!day(entry.date)) repair(entry, 'date', localDateKey());
      entry.language ||= inferLanguage(entry);
      entry.completedAt ||= `${entry.date}T12:00:00`;
    });
    saved.reviewCards.forEach(card => {
      if (card.introducedAt === undefined) card.introducedAt = card.createdAt || card.updatedAt || new Date().toISOString();
      if (card.introducedAt === null) card.dueAt = null;
      else if (!Number.isFinite(new Date(card.dueAt).getTime())) repair(card, 'dueAt', new Date().toISOString());
      card.status ||= 'active';
      card.tags = Array.isArray(card.tags) ? card.tags : [];
      card.updatedAt ||= card.createdAt || new Date().toISOString();
      if (['translation', 'note'].includes(card.sourceType) || card.grammarIssue || card.grammarExplanation || card.language !== 'en-US') return;
      const history = saved.history.find(item => item.id === card.sourceHistoryId);
      const metrics = history?.metrics || {};
      const candidates = [...(Array.isArray(metrics.comparisons) ? metrics.comparisons : []),
        ...(Array.isArray(metrics.grammarCorrections) ? metrics.grammarCorrections : [])];
      const clean = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const match = candidates.find(item => clean(item.before ?? item.original) === clean(card.before));
      if (!match) return;
      card.isGrammarCorrect = match.isGrammarCorrect ?? match.isCorrect;
      card.grammarIssue = match.grammarIssue || match.issue || '';
      card.grammarExplanation = match.grammarExplanation || match.explanation || '';
      card.grammarRule = match.grammarRule || match.rule || '';
      card.grammarExample = match.grammarExample || match.example || '';
    });
    saved.scripts.forEach(script => {
      script.status ||= 'active';
      script.tags = Array.isArray(script.tags) ? script.tags : [];
      script.paragraphs = Array.isArray(script.paragraphs) ? script.paragraphs : [];
      script.fullReviews = Array.isArray(script.fullReviews) ? script.fullReviews : [];
      script.paragraphs.forEach(paragraph => {
        paragraph.versions = Array.isArray(paragraph.versions) ? paragraph.versions : [];
        paragraph.analyses = Array.isArray(paragraph.analyses) ? paragraph.analyses : [];
      });
    });
    return saved;
  }
  function buildBackup(saved, aiSettings, language, includeApiKeys = false) {
    const projects = JSON.parse(JSON.stringify(aiSettings));
    if (!includeApiKeys) projects.projects?.forEach(project => { project.apiKey = ''; });
    return { format: 'table-topics-practice-backup', version: 1, exportedAt: new Date().toISOString(), includesApiKeys: includeApiKeys,
      data: { practice: JSON.parse(JSON.stringify(saved)), aiSettings: projects, language } };
  }
  function backupFilename(){return `table-topics-backup-${localDateKey()}.json`;}
  function isRecord(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function strings(record, keys) { return keys.every(key => record[key] === undefined || typeof record[key] === 'string'); }
  function numbers(record, keys) {
    return keys.every(key => record[key] === undefined || typeof record[key] === 'number' && Number.isFinite(record[key]) && record[key] >= 0);
  }
  function booleans(record, keys) { return keys.every(key => record[key] === undefined || typeof record[key] === 'boolean'); }
  function choice(record, key, choices) { return record[key] === undefined || choices.includes(record[key]); }
  function textList(value) { return Array.isArray(value) && value.every(item => typeof item === 'string'); }
  function optionalList(record, key, check) { return record[key] === undefined || Array.isArray(record[key]) && record[key].every(check); }
  function day(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  function dates(record, keys) {
    return keys.every(key => record[key] === undefined || typeof record[key] === 'string'
      && /^\d{4}-\d{2}-\d{2}T/.test(record[key]) && day(record[key].slice(0, 10)) && Number.isFinite(new Date(record[key]).getTime()));
  }
  function uniqueIds(rows) {
    const ids = rows.filter(row => row.id !== undefined).map(row => row.id);
    return ids.every(id => typeof id === 'string' && id.trim()) && new Set(ids).size === ids.length;
  }
  function safeTree(root) {
    const pending = [root];
    while (pending.length) {
      const value = pending.pop();
      if (typeof value === 'number' && !Number.isFinite(value)) return false;
      if (!value || typeof value !== 'object') continue;
      for (const key of Object.keys(value)) {
        if (['__proto__', 'prototype', 'constructor'].includes(key)) return false;
        pending.push(value[key]);
      }
    }
    return true;
  }
  function pair(value) {
    return isRecord(value) && strings(value, ['label', 'before', 'after', 'original', 'corrected', 'issue', 'explanation', 'rule', 'example',
      'grammarIssue', 'grammarExplanation', 'grammarRule', 'grammarExample']) && booleans(value, ['isGrammarCorrect', 'isCorrect']);
  }
  function coachResult(value) {
    return isRecord(value)
      && strings(value, ['summary', 'rewritten', 'strength', 'improve', '_rawResponse'])
      && numbers(value, ['overall', 'structure', 'detail', 'fluency', 'improvedOverall'])
      && optionalList(value, 'comparisons', pair) && optionalList(value, 'grammarCorrections', pair)
      && optionalList(value, 'improvements', item => isRecord(item) && strings(item, ['title', 'detail']))
      && optionalList(value, 'scoreDetails', item => isRecord(item) && strings(item, ['name', 'beforeNote', 'afterNote']) && numbers(item, ['before', 'after']));
  }
  function speechMetrics(value) {
    if (!isRecord(value) || !Number.isInteger(value.fillerTotal) || value.fillerTotal < 0
      || !isRecord(value.fillers) || !['browser', 'api', 'typed'].includes(value.source)
      || !['characters-per-minute', 'words-per-minute'].includes(value.rateUnit)) return false;
    const counts = Object.values(value.fillers);
    if (!counts.every(count => Number.isInteger(count) && count >= 0)
      || counts.reduce((sum, count) => sum + count, 0) !== value.fillerTotal) return false;
    if (value.durationSeconds !== null && (!Number.isFinite(value.durationSeconds)
      || value.durationSeconds < 0)) return false;
    if (value.rate !== null && (!Number.isFinite(value.rate) || value.rate < 0)) return false;
    if (value.source === 'typed') return value.durationSeconds === null && value.rate === null;
    if (value.durationSeconds === null) return false;
    return value.durationSeconds >= 10 || value.rate === null;
  }
  function historyEntry(entry) {
    return isRecord(entry) && strings(entry, ['id', 'date', 'topic', 'title', 'question', 'answer', 'language', 'mode'])
      && (entry.date === undefined || day(entry.date)) && dates(entry, ['completedAt']) && numbers(entry, ['score'])
      && (entry.metrics === undefined || coachResult(entry.metrics))
      && (entry.speechMetrics === undefined || speechMetrics(entry.speechMetrics));
  }
  function noteCardIssue(card) {
    if (typeof card.before !== 'string' || !card.before.trim()) return 'notes.frontRequired';
    if (Array.from(card.before).length > 300) return 'notes.frontTooLong';
    if (typeof card.after !== 'string' || !card.after.trim()) return 'notes.backRequired';
    if (Array.from(card.after).length > 2000) return 'notes.backTooLong';
    if (!['zh-TW', 'en-US', 'ja-JP', 'ar'].includes(card.language)) return 'notes.languageInvalid';
    return null;
  }
  function reviewCard(card) {
    if (!isRecord(card) || !strings(card, ['id', 'before', 'after', 'language', 'topic', 'question', 'label', 'sourceType',
      'sourceHistoryId', 'sourceScriptId', 'sourceParagraphId', 'sourceAnalysisId', 'grammarIssue', 'grammarExplanation', 'grammarRule', 'grammarExample'])
      || !['id', 'before', 'after', 'language'].every(key => typeof card[key] === 'string' && card[key].trim())
      || !(card.introducedAt === null && card.dueAt === null
        || card.introducedAt !== null && typeof card.dueAt === 'string' && dates(card, ['dueAt']))
      || !dates(card, ['createdAt', 'updatedAt', 'deletedAt'])
      || card.introducedAt !== null && !dates(card, ['introducedAt'])
      || !numbers(card, ['intervalDays', 'easeFactor', 'repetitions', 'lapses', 'comparisonIndex', 'grammarIndex'])
      || !booleans(card, ['isGrammarCorrect', 'sourceDeleted']) || !choice(card, 'status', ['active', 'archived', 'trashed'])
      || !choice(card, 'previousStatus', ['active', 'archived']) || card.tags !== undefined && !textList(card.tags)) return false;
    if (card.lastReviewedAt !== undefined && card.lastReviewedAt !== null && !dates(card, ['lastReviewedAt'])) return false;
    if (!choice(card, 'lastRating', [null, 'again', 'hard', 'good', 'easy'])) return false;
    if (card.sourceType === 'note' && noteCardIssue(card)) return false;
    if (card.sourceType === 'translation' && (Array.from(card.before).length > 300 || Array.from(card.after).length > 1200)) return false;
    return choice(card, 'translationStyle', ['formal', 'conversational', 'concise'])
      && strings(card, ['translationNote', 'explanationLanguage'])
      && (card.translationNote === undefined || card.translationNote.trim() && Array.from(card.translationNote).length <= 200)
      && (card.explanationLanguage === undefined || /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(card.explanationLanguage));
  }
  function paragraphAnalysis(value) {
    return isRecord(value) && strings(value, ['id', 'overview', 'sourceText', '_rawResponse']) && dates(value, ['createdAt'])
      && optionalList(value, 'suggestions', item => isRecord(item) && typeof item.text === 'string' && strings(item, ['label', 'style', 'rationale']))
      && optionalList(value, 'comparisons', pair);
  }
  function paragraph(value) {
    return isRecord(value) && typeof value.text === 'string' && strings(value, ['id']) && dates(value, ['createdAt', 'updatedAt'])
      && optionalList(value, 'versions', item => isRecord(item)
        && typeof item.text === 'string' && strings(item, ['id', 'source', 'style', 'analysisId', 'restoredFrom']) && dates(item, ['createdAt']))
      && optionalList(value, 'analyses', paragraphAnalysis)
      && (value.versions === undefined || uniqueIds(value.versions)) && (value.analyses === undefined || uniqueIds(value.analyses));
  }
  function script(value) {
    return isRecord(value) && strings(value, ['id', 'title', 'topic', 'purpose', 'audience', 'tone', 'language'])
      && dates(value, ['createdAt', 'updatedAt', 'deletedAt']) && numbers(value, ['targetMinutes'])
      && choice(value, 'status', ['active', 'archived', 'trashed']) && choice(value, 'previousStatus', ['active', 'archived'])
      && (value.tags === undefined || textList(value.tags)) && optionalList(value, 'paragraphs', paragraph)
      && (value.paragraphs === undefined || uniqueIds(value.paragraphs))
      && optionalList(value, 'fullReviews', item => isRecord(item) && dates(item, ['createdAt'])
        && strings(item, ['id', 'summary', 'transitions', 'repetition', 'tone', 'opening', 'closing', '_rawResponse'])
        && (item.recommendations === undefined || textList(item.recommendations)));
  }
  function reviewEvent(value) {
    return isRecord(value) && strings(value, ['id', 'cardId']) && dates(value, ['reviewedAt', 'nextDueAt'])
      && booleans(value, ['introducedNewCard'])
      && numbers(value, ['previousIntervalDays']) && choice(value, 'rating', ['again', 'hard', 'good', 'easy']);
  }
  function usage(value) {
    return isRecord(value) && strings(value, ['id', 'projectId', 'projectName', 'provider', 'model', 'kind', 'error'])
      && choice(value, 'status', ['success', 'error']) && booleans(value, ['priced']) && dates(value, ['createdAt'])
      && numbers(value, ['inputTokens', 'outputTokens', 'audioSeconds', 'inputRate', 'outputRate', 'estimatedCost', 'durationMs']);
  }
  function project(value) {
    return isRecord(value) && typeof value.id === 'string' && Boolean(value.id.trim())
      && strings(value, ['name', 'provider', 'model', 'endpoint', 'apiKey', 'prompt', 'transcriptionMode', 'transcriptionModel', 'transcriptionEndpoint'])
      && numbers(value, ['inputTokenRate', 'outputTokenRate']) && booleans(value, ['smartCorrection']);
  }
  function practiceIssue(practice) {
    if (!isRecord(practice) || !safeTree(practice) || !choice(practice, 'version', [1, 2, 3, 4, 5])) return { category: 'practice' };
    if (practice.reviewSettings !== undefined && (!isRecord(practice.reviewSettings)
      || !Number.isInteger(practice.reviewSettings.newCardsPerDay)
      || practice.reviewSettings.newCardsPerDay < 0 || practice.reviewSettings.newCardsPerDay > 200)) return { category: 'reviewSettings' };
    const display = PracticeDisplay.normalize(practice);
    for (const [key, check] of [['history', historyEntry], ['reviewCards', reviewCard], ['scripts', script], ['reviewEvents', reviewEvent], ['apiUsage', usage]]) {
      if (display[key] === undefined && key !== 'history') continue;
      if (!Array.isArray(display[key])) return { category: key };
      const seen = new Set();
      for (let index = 0; index < display[key].length; index++) {
        const row = display[key][index];
        if (!check(row) || row.id !== undefined && (typeof row.id !== 'string' || !row.id.trim() || seen.has(row.id))) return { category: key, index: index + 1 };
        if (row.id !== undefined) seen.add(row.id);
      }
    }
    return null;
  }
  function validatePractice(practice) { return practiceIssue(practice) === null; }
  // Startup repairs owned data; import/cloud validation remains deliberately stricter.
  function validateStartupPractice(practice) {
    if (!isRecord(practice) || !safeTree(practice)) return false;
    for (const key of ['history', 'reviewCards', 'scripts', 'reviewEvents', 'apiUsage']) {
      if (practice[key] !== undefined && (!Array.isArray(practice[key]) || !practice[key].every(isRecord))) return false;
    }
    for (const script of practice.scripts || []) {
      if (!Array.isArray(script.paragraphs)) continue; // Startup can supply the old missing collection defaults.
      if (!script.paragraphs.every(isRecord)) return false;
      for (const paragraph of script.paragraphs) {
        for (const key of ['versions', 'analyses']) {
          if (Array.isArray(paragraph[key]) && !paragraph[key].every(isRecord)) return false;
        }
      }
    }
    return true;
  }
  function validateAiSettings(settings) {
    if (!isRecord(settings) || !safeTree(settings) || !Array.isArray(settings.projects) || !settings.projects.length) return false;
    return settings.projects.every(project) && uniqueIds(settings.projects)
      && (settings.activeId === undefined || settings.projects.some(project => project.id === settings.activeId));
  }
  function validateSpeechSettings(settings) {
    return isRecord(settings) && safeTree(settings) && typeof settings.voiceURI === 'string'
      && typeof settings.rate === 'number' && settings.rate >= 0.1 && settings.rate <= 10;
  }
  function parseBackup(text, { throwOnInvalid = false } = {}) {
    function invalid(category, index) {
      if (!throwOnInvalid) return null;
      throw Object.assign(new Error('Invalid backup'), {
        messageKey: index ? `backup.invalid.${category}` : 'backup.invalid.collection',
        variables: { category, index }, category,
      });
    }
    const payload = JSON.parse(text);
    if (!isRecord(payload) || !safeTree(payload) || payload.format !== 'table-topics-practice-backup' || !isRecord(payload.data)
      || !choice(payload, 'version', [1]) || !strings(payload.data, ['language'])) return invalid('backup');
    const { practice, aiSettings } = payload.data;
    const issue = practiceIssue(practice);
    if (issue) return invalid(issue.category, issue.index);
    if (!validateAiSettings(aiSettings)) return invalid('aiSettings');
    payload.data.practice = PracticeDisplay.normalize(practice);
    const projects = aiSettings.projects;
    if (aiSettings.activeId === undefined) aiSettings.activeId = projects[0].id;
    return { payload, count: practice.history.length, hasKeys: projects.some(project => Boolean(project.apiKey)) };
  }
  const requireBackup = text => parseBackup(text, { throwOnInvalid: true });
  return { ensureDataSchema, buildBackup, backupFilename, parseBackup, requireBackup,
    validatePractice, validateStartupPractice, validateAiSettings, validateSpeechSettings, noteCardIssue };
});
