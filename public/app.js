const $ = (selector) => document.querySelector(selector);

const CONFIG = {
  dailyGoal: 3,
  storageKey: 'tableTopicsPractice.v1',
  languages: {
    'zh-TW': { locale: 'zh-TW', get topics() { return I18n.topics('zh-TW'); } },
    'en-US': { locale: 'en-US', get topics() { return I18n.topics('en-US'); } },
    'ja-JP': { locale: 'ja-JP', get topics() { return I18n.topics('ja-JP'); } },
    ar: { locale: 'ar', get topics() { return I18n.topics('ar'); } }
  }
};

const AI_CONFIG_KEY = 'tableTopicsAIProjects.v1';
const UI_LANGUAGE_KEY = 'tableTopicsLanguage.v1';
const SPEECH_SETTINGS_KEY = 'tableTopicsSpeechSettings.v1';
const ENABLE_BYOK = false;
let systemAiUiController = null;
let feedbackController = null;
let navigationController = null, translateController = null;
let coachController = null;
let practiceController = null;
const VERSION_HISTORY = [
  {version:'2.0.0',date:'2026-11-10',changes:['登入 Google 即可使用網站提供的 AI 出題、回饋與語音轉文字，不需要自備 API key；每人有 1 美元的累計額度，用完會自動改用內建教練。','手機錄音時螢幕會保持開啟；錄音被中斷時會保留已錄的內容，按「繼續錄製」即可接著錄。','新增阿拉伯語；Google 登入時可以選擇帳號；加強網頁內容的安全處理。','新增管理員後台，可查看各使用者的 AI 用量與費用。']},
  {version:'1.3.0',date:'2026-08-17',changes:['瀏覽器朗讀改為句子、子句與語言片段佇列，加入逗號、句尾和段落的自然停頓。','支援中英混合逐段選用相符語音，並正確辨識繁中、英文與日文。','加入輕微語速韻律、文字正規化與可安全停止的播放佇列。']},
  {version:'1.2.1',date:'2026-08-17',changes:['文章朗讀新增語音與速度選擇，可改用裝置上較自然的增強語音。','英文文章會優先選擇相符的英文語音，並記住使用者的朗讀偏好。']},
  {version:'1.2.0',date:'2026-08-17',changes:['改進後的完整文章可使用瀏覽器內建語音朗讀。','支援播放、暫停、繼續與停止，全程不呼叫 AI 或付費 API。']},
  {version:'1.1.0',date:'2026-08-16',changes:['自由講稿可輸入自訂演講標題，並保存到練習紀錄與詳細報告。','設定選單新增版本紀錄，可在網站內查看每次更新。','建立 CHANGELOG.md，往後持續記錄新增功能、優化與修正。','既有自由講稿資料維持相容，不會因升級而遺失。']},
  {version:'1.0.0',date:'2026-08-15',changes:['即興問答、自由講稿、錄音與語音轉文字。','AI 表達回饋、逐句改善、文法複習與講稿工作區。','練習日曆、成績趨勢、資料備份及跨裝置同步。']}
];
const DEFAULT_PROMPT = '你是一位專業、溫暖且具體的即興表達教練。題目要有深度但容易理解；分析時請根據結構、內容具體度、流暢度評分，指出優點並提供可立即實行的改善建議。使用者使用什麼語言，就用相同語言回答。';
const DEFAULT_PROMPT_EN = 'You are a professional, warm, and specific impromptu-speaking coach. Create thoughtful but accessible questions. Score structure, specificity, and fluency; identify strengths and give immediately actionable improvements. Always respond in the practice language.';
const dataRecovery = StorageRecovery.create({ storage: localStorage });
const aiSettingsOwner = AiSettings.createAiSettingsOwner({
  initial: dataRecovery.read(AI_CONFIG_KEY, { validate: PracticeData.validateAiSettings,
  fallback: () => ({ activeId: 'builtin', projects: [
    { id: 'builtin', name: '內建教練', provider: 'builtin', model: '', endpoint: '', apiKey: '', prompt: DEFAULT_PROMPT }
  ] }) }),
  write: raw => dataRecovery.write(AI_CONFIG_KEY, raw),
  validate: PracticeData.validateAiSettings
});
const recoveryNotice = StorageRecovery.createNotice({ document, recovery: dataRecovery, t,
  download: text => downloadBackupBlob(new Blob([text], { type: 'application/json' }), 'table-topics-recovery.json') });
function renderWakeLockStatus(status) {
  const element = $('#wakeLockStatus');
  if (!element) return;
  element.hidden = status === 'idle';
  element.textContent = status === 'active' ? t('wakeLock.active')
    : status === 'unavailable' ? t('wakeLock.unavailable') : '';
}
const appWakeLock = WakeLock.createWakeLock({ navigator: window.navigator, document,
  onStatus: renderWakeLockStatus });
const speechController = SpeechController.createSpeechController({
  speechSynthesis: window.speechSynthesis, SpeechSynthesisUtterance: window.SpeechSynthesisUtterance,
  SpeechUtils, document,
  readSettings: () => dataRecovery.read(SPEECH_SETTINGS_KEY, {
    validate: PracticeData.validateSpeechSettings, fallback: () => ({ voiceURI: '', rate: 0.9 })
  }),
  writeSettings: settings => dataRecovery.write(SPEECH_SETTINGS_KEY, settings),
  wakeLock: appWakeLock,
  t, ui, toast, setTimeout: (...args) => globalThis.setTimeout(...args),
  clearTimeout: (...args) => globalThis.clearTimeout(...args)
});

function applyUiLanguage() {
  I18n.setLocale(state.language);
  I18n.apply();
  updateCharCount();
  recordingController?.renderLanguage();
  systemAiUiController?.render();
  feedbackController?.render();
  translateController?.refresh();
  communityController.render();
}
function initFeedback() {
  const config = window.SUPABASE_CONFIG || {};
  let client = null;
  try { if (config.url && config.anonKey && window.supabase?.createClient) client = window.supabase.createClient(config.url, config.anonKey); } catch {}
  feedbackController = FeedbackUI.createFeedbackController({ client, document, t, getLocale: () => state.language,
    getContext: () => ({ view: state.currentView, userAgent: navigator.userAgent, language: state.language,
      appVersion: VERSION_HISTORY[0].version, submittedAt: new Date().toISOString() }),
    onSignIn: () => $('#accountButton').click() });
  feedbackController.initialize();
  $('#feedbackButton').onclick = () => { closeSettingsMenu(); return feedbackController.open(); };
}
function ui(zh, en) { return I18n.fromSource(zh, en); }
function t(key, variables) { return I18n.translate(key, variables); }
function updateTodayLabel(){const locale=state.language;const dateText=new Intl.DateTimeFormat(locale,{month:'long',day:'numeric',weekday:'long'}).format(new Date());$('#todayLabel').textContent=`${dateText} · TODAY'S PRACTICE`;}

const questionTemplates = new Proxy({}, { get: (_, locale) => I18n.questionTemplates(locale) });

let state = {
  language: localStorage.getItem(UI_LANGUAGE_KEY) || 'zh-TW',
  currentView: 'practice',
};
const practiceRepository = PracticeRepository.create({
  load: () => dataRecovery.read(CONFIG.storageKey, { validate: PracticeData.validateStartupPractice,
    fallback: () => ({ history: [] }), persistFallback: false }),
  write: raw => dataRecovery.write(CONFIG.storageKey, raw),
  readRaw: () => localStorage.getItem(CONFIG.storageKey),
  restoreRaw: raw => dataRecovery.restore(CONFIG.storageKey, raw),
  canWrite: () => !dataRecovery.isWriteBlocked(CONFIG.storageKey),
  normalize: PracticeData.ensureDataSchema,
  scheduleSync: snapshot => window.tableTopicsCloud?.scheduleSync(snapshot)
});
window.tableTopicsCloud?.attachRepository?.(practiceRepository);
const practiceScriptActions = PracticeScriptActions.create({ repository: practiceRepository,
  getOwner: () => window.tableTopicsCloud?.getUserId?.() || null,
  notifyStale: () => toast(t('practice.resultDiscarded')) });
const reviewRepository = {
  getSnapshot: () => practiceRepository.getReadOnlySnapshot(),
  setNewCardsPerDay: value => practiceRepository.setNewCardsPerDay(value),
  rateCard: (...args) => practiceRepository.rateCard(...args),
  trashCards: (...args) => practiceRepository.trashCards(...args),
  restoreCards: (...args) => practiceRepository.restoreCards(...args),
  deleteCards: (...args) => practiceRepository.deleteCards(...args),
  emptyTrash: (...args) => practiceRepository.emptyTrash(...args),
  updateCard: (...args) => practiceRepository.updateCard(...args),
  bulkSetStatus: (...args) => practiceRepository.bulkSetStatus(...args),
  bulkSetDueDate: (...args) => practiceRepository.bulkSetDueDate(...args),
};
const reviewController = ReviewUI.createReviewController({ document,
  repository: reviewRepository, t, ui, toast,
  playTexts: speechController.playTexts, stopPlayback: speechController.stopAll,
  shareCard: card => communityController.openShare(card),
  confirm: message => window.confirm?.(message) ?? false, now: () => Date.now(),
  getLocale: () => state.language, localDateKey,
  formatDate: PracticeDisplay.formatDate, escapeHtml, finiteNumber,
  safeClass, safeDataId });
const communityController = CommunityUI.createCommunityController({ document, t, toast, getLocale: () => state.language,
  adapter: CommunityAdapter.fromConfig({ config: window.SUPABASE_CONFIG, createClient: window.supabase?.createClient }),
  repository: { saveCommunityPost: post => practiceRepository.saveCommunityPost(post),
    getCommunityCardStatus: id => practiceRepository.getCommunityCardStatus(id), getGeneration: () => practiceRepository.getGeneration() },
  onSignIn: () => $('#accountButton').click(), onSaved: reviewController.render,
  navigate: goToView, confirm: message => window.confirm?.(message) ?? false });
const practiceStatsController = PracticeStatsUI.createPracticeStatsController({ document,
  stats: PracticeStats, getHistory: () => practiceRepository.getReadOnlySnapshot().history,
  getLocale: () => state.language, ui, t, escapeHtml, finiteNumber,
  calculateStreaks: history => PracticeStats.calculateStreaks(history),
  localDateKey, safeDataId, now: () => new Date(Date.now()),
  startPractice: mode => startPracticeFlow(mode),
  openHistory: index => practiceController?.openHistoryDetail(index) });

function shuffle(items) { return BuiltinCoach.shuffle(items); }
function localDateKey(date = new Date()) { return PracticeStats.localDateKey(date); }
function todayKey(date = new Date()) { return PracticeStats.todayKey(date); }
function makeId(prefix='id'){return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;}
function inferLanguage(entry){return PracticeStats.inferLanguage(entry);}
function ensureDataSchema(){
  practiceRepository.initialize();
}

function buildBackup(includeApiKeys = false) {
  const saved = practiceRepository.getReadOnlySnapshot();
  return PracticeData.buildBackup(saved, aiSettingsOwner.getSnapshot(), state.language, includeApiKeys);
}
function backupFilename(){return PracticeData.backupFilename();}
function backupBlob(includeApiKeys=false){return new Blob([JSON.stringify(buildBackup(includeApiKeys),null,2)],{type:'application/json'});}
function downloadBackupBlob(blob,filename=backupFilename()){const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}
function updateBackupSummary() {
  const saved = practiceRepository.getReadOnlySnapshot();
  const history = saved.history?.length || 0,
    cards = saved.reviewCards?.length || 0,
    projects = aiSettingsOwner.getSnapshot().projects?.length || 0;
  $('#backupSummary').textContent = ui(`目前可備份：${history} 筆練習、${cards} 張複習卡、${projects} 個 AI 專案。`, `Ready to back up: ${history} practices, ${cards} review cards, and ${projects} AI projects.`);
}
async function exportBackupLocal(){
  const blob=backupBlob($('#includeApiKeysInput').checked),filename=backupFilename();
  try{if('showSaveFilePicker' in window){const handle=await window.showSaveFilePicker({suggestedName:filename,types:[{description:'Table Topics JSON backup',accept:{'application/json':['.json']}}]});const writable=await handle.createWritable();await writable.write(blob);await writable.close();}else downloadBackupBlob(blob,filename);toast(ui('完整備份已儲存','Full backup saved'));}catch(error){if(error.name!=='AbortError')toast(`${ui('備份失敗','Backup failed')}: ${error.message}`);}
}
async function exportBackupDrive(){
  const blob=backupBlob($('#includeApiKeysInput').checked),filename=backupFilename();
  const file=new File([blob],filename,{type:'application/json'});
  try{
    if(navigator.share&&navigator.canShare?.({files:[file]})){
      toast(ui('請將完整備份儲存到 Google Drive','Save this full backup to Google Drive'));
      await navigator.share({files:[file]});
      toast(ui('備份已交給 Google Drive 分享流程','Backup sent to the Google Drive sharing flow'));
      return;
    }
    downloadBackupBlob(blob,filename);
    window.open('https://drive.google.com/drive/my-drive','_blank','noopener');
    toast(ui('已下載備份並開啟 Google Drive，請上傳剛下載的檔案','Backup downloaded and Google Drive opened. Upload the downloaded file.'));
  }catch(error){
    if(error.name!=='AbortError')toast(`${ui('Google Drive 匯出失敗','Google Drive export failed')}: ${error.message}`);
  }
}
const backupImporter = BackupImport.create({ document, storage: localStorage, readBackup: PracticeData.requireBackup,
  getCloud: () => window.tableTopicsCloud, authEvents: window, repository: practiceRepository,
  keys: { practice: CONFIG.storageKey, ai: AI_CONFIG_KEY, language: UI_LANGUAGE_KEY },
  supportsLanguage: language => Boolean(CONFIG.languages[language]), confirm: message => confirm(message),
  preparePractice: PracticeData.ensureDataSchema, getLanguage: () => state.language,
  prepareAiSettings: settings => SystemAI.prepareSettings(settings, t),
  onCommit: data => { aiSettingsOwner.replaceAll(data.aiSettings, { persist: false }); state.language = data.language; },
  refresh: () => {
    changePracticeLanguage(state.language, { persistLanguage: false });
    reviewController.refreshBadge(); renderProjectSettings(); goToView(state.currentView);
  },
  toast, schedule: (callback, delay) => setTimeout(callback, delay), t, ui });
function importBackupFile(file) { return backupImporter.importFile(file); }
function initBackup(){
  backupImporter.initialize();
  $('#backupButton').onclick=()=>{closeSettingsMenu();updateBackupSummary();$('#backupDialog').showModal();};$('#closeBackupButton').onclick=()=>$('#backupDialog').close();$('#exportLocalButton').onclick=exportBackupLocal;$('#exportDriveButton').onclick=exportBackupDrive;$('#importBackupButton').onclick=()=>$('#importBackupInput').click();$('#importBackupInput').onchange=event=>{const file=event.target.files?.[0];if(file)importBackupFile(file);};
}
function toast(message) { const el = $('#toast'); el.textContent = message; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2200); }
function formatTimer(seconds) { return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; }

function renderSuggestions() {
  $('#suggestions').innerHTML = CONFIG.languages[state.language].topics.slice(0, 5).map(t => `<button type="button">${escapeHtml(t)}</button>`).join('');
  $('#suggestions').querySelectorAll('button').forEach(btn => btn.onclick = () => { $('#topicInput').value = btn.textContent; });
  applyUiLanguage();
}

function updateStats() { practiceStatsController.renderStats(); }
function renderHistory() {
  const saved = practiceRepository.getReadOnlySnapshot();
  const list = $('#historyList');
  if (!saved.history.length) {
    list.innerHTML = `<p class="empty">${ui('完成第一題後，你的練習足跡會出現在這裡。', 'Your practice history will appear here after your first answer.')}</p>`;
    return;
  }
  list.innerHTML = saved.history.slice(0, 12).map((x, i) => `\
<article class="history-item" data-history-index="\
${i}\
" tabindex="0" role="button"><div class="history-score">\
${finiteNumber(x.score)}\
</div><div><h4>\
${escapeHtml(x.topic)}\
</h4><p>\
${escapeHtml(x.question)}\
</p></div><time>\
${escapeHtml(x.date)}\
</time></article>\
`).join('');
  list.querySelectorAll('.history-item').forEach(el => {
    const open = () => practiceController.openHistoryDetail(Number(el.dataset.historyIndex));
    el.onclick = open;
    el.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') open();
    };
  });
  applyUiLanguage();
}

function renderVersionHistory(){
  $('#versionTimeline').innerHTML=VERSION_HISTORY.map(release=>`<article class="version-release"><header><h3>v${escapeHtml(release.version)}</h3><time datetime="${escapeHtml(release.date)}">${release.date}</time></header><ul>${release.changes.map(change=>`<li>${escapeHtml(change)}</li>`).join('')}</ul></article>`).join('');
}

function escapeHtml(value) { return HtmlUtils.escapeHtml(value); }
function finiteNumber(value,fallback=0) { const number=Number(value); return Number.isFinite(number)?number:fallback; }
function safeUrl(value) { return HtmlUtils.safeUrl(value); }
function safeDataId(value) { const id=String(value??''); return /^[\p{L}\p{N}_.:\- ]*$/u.test(id)?id:''; }
function safeClass(value,allowed,fallback='') { return allowed.includes(value)?value:fallback; }
function basicEnglishGrammarReview(text){return BuiltinCoach.basicEnglishGrammarReview(text);}

// Provider boundary: replace these methods with calls to any AI backend later.
const localProvider = BuiltinCoach.createLocalProvider({questionTemplates,getLanguage:()=>state.language});
function activeTranscriptionMode(){const project=getActiveProject();return project.provider==='builtin'?'browser':project.transcriptionMode||'browser';}

const recordingController = RecordingController.createRecordingController({
  document, window, getMediaDevices: () => navigator.mediaDevices,
  getMediaRecorder: () => window.MediaRecorder,
  getSpeechRecognition: () => window.SpeechRecognition || window.webkitSpeechRecognition,
  recorderOptions: type => SystemAI.recorderOptions(type),
  wakeLock: { acquire: () => appWakeLock.acquire('recording'),
    release: () => appWakeLock.release('recording') },
  RecordingSession, getMode: activeTranscriptionMode, getProject: getActiveProject,
  transcribe: transcribeAudioBlobWithRaw,
  onTranscript: (text, { append = false } = {}) => {
    const previous = $('#transcript').value.trim();
    $('#transcript').value = append && previous ? previous + '\n' + text : text;
    updateCharCount();
  },
  getTranscript: () => $('#transcript').value,
  getLocale: () => CONFIG.languages[state.language].locale,
  t, ui, toast, setInterval: (...args) => globalThis.setInterval(...args),
  clearInterval: (...args) => globalThis.clearInterval(...args),
  setTimeout: (...args) => globalThis.setTimeout(...args),
  clearTimeout: (...args) => globalThis.clearTimeout(...args),
  requestAnimationFrame: callback => globalThis.requestAnimationFrame(callback), formatTimer
});

const byokController = ENABLE_BYOK && typeof Byok !== 'undefined' ? Byok.create({
  enabled: ENABLE_BYOK, document, fetch: (...args) => fetch(...args), repository: practiceRepository,
  settings: aiSettingsOwner,
  getActiveProject,
  getLocale: () => state.language, t, ui,
  escapeHtml, safeUrl, finiteNumber, makeId,
  usageRecorder: (project, data, options) => systemAiGateway.recordUsage(project, data, options),
  renderSystemUsageDashboard, renderManagedProjectSettings, saveManagedProject,
  defaultPrompts: { zh: DEFAULT_PROMPT, en: DEFAULT_PROMPT_EN },
  polishTranscript: polishTranscriptWithAgent, toast
}) : null;
coachController = CoachSystem.createCoachSystem({
  getProject: getActiveProject, builtinCoach: localProvider,
  callAgent: async (instruction, project, kind) => {
    try {
      const result = await systemAiGateway.respond(kind, instruction, project);
      if (kind === 'analysis') {
        tokenController.render();
        void tokenController.refresh();
      }
      systemAiUiController.render(); renderApiUsageDashboard();
      return result;
    } catch (error) {
      if (project.provider === 'system') handleSystemApiError(error);
      throw error;
    }
  },
  getLocale: () => state.language, getPracticeMode: () => practiceController?.getMode() || 'question',
  waitUntilReady: async () => { await window.tableTopicsCloud?.ready; },
  extractJson: text => CoachParsing.extractJson(text), normalizeCoachResult,
  ui, toast
});
function getSpeechMetricLabels() {
  return { title: t('speechMetrics.title'), fillerTotal: t('speechMetrics.fillerTotal'),
    fillerDetails: t('speechMetrics.fillerDetails'), rate: t('speechMetrics.rate'),
    comparedFewer: t('speechMetrics.comparedFewer'), comparedMore: t('speechMetrics.comparedMore'),
    sameAsAverage: t('speechMetrics.sameAsAverage'), average: t('speechMetrics.average'),
    charactersPerMinute: t('speechMetrics.charactersPerMinute'),
    wordsPerMinute: t('speechMetrics.wordsPerMinute') };
}

practiceController = PracticeController.createPracticeController({
  document,
  coach: {
    generateQuestions: (...args) => coachController.generateQuestions(...args),
    analyze: text => coachController.analyze(text)
  },
  recorder: {
    getStatus: () => recordingController.getStatus(),
    reset: options => recordingController.reset(options),
    pause: () => recordingController.pause(), stop: () => recordingController.stop()
  },
  repository: {
    getSnapshot: () => practiceRepository.getReadOnlySnapshot(),
    addHistory: entry => practiceRepository.addHistory(entry),
    addReviewCard: card => practiceRepository.addReviewCard(card)
  },
  speechMetrics: SpeechMetrics,
  renderReportHtml: (result, addedIds, speechInfo) => PracticeReport.renderCoachReportHtml(result, {
    addedIds, speechInfo, labels: PracticeReport.labels(ui, state.language),
    speechLabels: getSpeechMetricLabels(), escapeHtml, finiteNumber, parseScore
  }),
  renderHistoryHtml: entry => PracticeReport.renderHistoryDetailHtml(entry, {
    labels: PracticeReport.labels(ui, state.language), speechLabels: getSpeechMetricLabels(),
    escapeHtml, finiteNumber
  }),
  renderLegacyFeedbackHtml: metrics => PracticeReport.renderLegacyFeedbackHtml(metrics, {
    labels: PracticeReport.labels(ui, state.language), escapeHtml
  }),
  renderRawResponse: value => '<details class="raw-agent-response">' +
    '<summary>查看 Agent 的完整原始回覆</summary><pre>' + escapeHtml(value) + '</pre></details>',
  buildAdviceTexts: PracticeReport.adviceTexts,
  bindSpeech: (container, result, adviceTexts) => speechController.bind(container, {
    adviceTexts, text: result.rewritten || '', language: CONFIG.languages[state.language] ? state.language : 'en-US'
  }),
  normalizeResult: normalizeCoachResult,
  createReviewCardDraft: draft => ReviewCards.createCardDraft(draft),
  confirm: message => confirm(message),
  stats: { renderStats: updateStats, renderCalendar },
  refreshHistory: renderHistory,
  review: { refreshBadge: () => reviewController.refreshBadge(),
    restoreCards: ids => reviewController.restoreCards(ids),
    trashCards: ids => reviewController.trashCards(ids),
    render: () => reviewController.render() },
  practiceScriptActions, getLanguage: () => state.language, activeTranscriptionMode,
  updateCharCount, applyUiLanguage, makeId, localDateKey,
  now: () => new Date(Date.now()), requestAnimationFrame,
  dailyGoal: CONFIG.dailyGoal, t, ui, toast
});

function getActiveProject() {
  const current = aiSettingsOwner.getActiveProject();
  let provider = SystemAI.selectProvider({ signedIn: Boolean(window.tableTopicsCloud?.isSignedIn?.()),
    enableByok: ENABLE_BYOK, project: current });
  if (provider === 'system' && systemAiUiController?.isExhausted()) provider = 'builtin';
  return current.provider === provider ? current : aiSettingsOwner.getProjectFor(provider) || current;
}
function managedProject(provider) {
  return aiSettingsOwner.getProjectFor(provider);
}

function initSystemAi() {
  ensureManagedProjects();
  const option = document.createElement('option');
  option.value = 'system';
  option.textContent = t('systemAi.name');
  $('#providerSelect').append(option);
  $('#systemAiSigninButton').onclick = () => $('#accountButton').click();
  $('#tokenExchangeUnits').value = '1';
  tokenController.initialize();
  initializeByokUi();
  window.addEventListener('tabletopics:auth', refreshSystemAiUi);
  systemAiUiController.initialize();
  refreshSystemAiUi();
}

function initializeByokUi() {
  if (byokController) return byokController.initialize();
  for (const id of ['providerSelect', 'endpointInput', 'apiKeyInput', 'modelSelect',
    'transcriptionModelInput', 'transcriptionEndpointInput', 'projectNameInput']) {
    $(`#${id}`).closest('label').classList.add('hidden');
    $(`#${id}`).disabled = true;
  }
  for (const id of ['newProjectButton', 'deleteProjectButton', 'apiUsageSection',
    'testConnectionButton', 'connectionTestStatus']) $(`#${id}`).classList.add('hidden');
  $('.security-note')?.classList.add('hidden');
  $('.transcription-settings .field-help')?.classList.add('hidden');
}

function ensureManagedProjects() {
  const current = aiSettingsOwner.getSnapshot();
  const prepared = SystemAI.prepareSettings(current, t);
  if (JSON.stringify(prepared) !== JSON.stringify(current)) aiSettingsOwner.replaceAll(prepared);
}

function refreshSystemAiUi() {
  systemAiUiController?.render();
  tokenController.render();
  if (byokController) byokController.refreshManagedSettings(renderManagedProjectSettings);
  else renderManagedProjectSettings();
}

function tokenClient(owner) {
  return systemAiGateway.createOwnerClient(owner, args => TokenUI.createClient(args));
}
const tokenController = TokenUI.createTokenController({
  document, tokenApi: tokenClient, getOwner: () => window.tableTopicsCloud?.getUserId?.(),
  t, getLocale: () => state.language, confirm: message => confirm(message),
  onSignIn: () => { $('#tokenDialog').close(); $('#accountButton').click(); },
  onExchanged: refreshSystemBalance
});
const systemAiGateway = SystemAIGateway.createSystemAiGateway({
  SystemAI, fetch: (...args) => fetch(...args),
  getOwner: () => window.tableTopicsCloud?.getUserId?.() || null,
  getAccessToken: () => window.tableTopicsCloud?.getAccessToken?.(), repository: practiceRepository,
  getSystemProject: () => managedProject('system'),
  systemAiUi: { setBalance: (...args) => systemAiUiController.setBalance(...args),
    markExhausted: (...args) => systemAiUiController.markExhausted(...args) },
  tokenController, normalizeUsage: normalizeApiUsage, makeId, t,
  enabled: ENABLE_BYOK, byok: byokController,
  isCreditExhausted: () => systemAiUiController?.isExhausted()
});
systemAiUiController = SystemAIUI.createSystemAiUiController({
  getOwner: () => window.tableTopicsCloud?.getUserId?.() || null,
  isSignedIn: () => Boolean(window.tableTopicsCloud?.isSignedIn?.()),
  fetchBalance: owner => systemAiGateway.balance(owner),
  renderNotice: ({ signedIn, exhausted }) => {
    $('#systemAiNoticeText').textContent = t(!signedIn ? 'systemAi.signInHint'
      : exhausted ? 'systemAi.creditExhausted' : 'systemAi.ready');
    $('#systemAiSigninButton').textContent = t('systemAi.signInButton');
    $('#systemAiSigninButton').classList.toggle('hidden', signedIn);
  },
  renderBalance: renderSystemBalance,
  onOwnerChange: owner => {
    translateController?.invalidate();
    tokenController.resetForOwner(owner);
    if (owner && window.tableTopicsCloud?.isSignedIn?.()) void tokenController.refresh();
  },
  onUnauthorized: () => {
    toast(t('systemAi.signInAgain'));
    $('#systemAiSigninButton').classList.remove('hidden');
  }
});
function refreshSystemBalance() { return systemAiUiController.refresh(); }

async function openApiUsage() {
  closeSettingsMenu();
  renderApiUsageDashboard();
  $('#apiUsageDialog').showModal();
  await refreshSystemBalance();
}

function renderManagedProjectSettings(force = false) {
  const project = getActiveProject();
  const changed = $('#projectSelect').dataset.projectId !== project.id;
  const option = document.createElement('option');
  option.value = project.id;
  option.textContent = t(project.provider === 'system' ? 'systemAi.name' : 'systemAi.builtin');
  $('#projectSelect').replaceChildren(option);
  $('#projectSelect').value = project.id;
  $('#projectSelect').dataset.projectId = project.id;
  $('#activeProjectLabel').textContent = option.textContent;
  if (changed || force) {
    $('#promptInput').value = project.prompt;
    $('#smartCorrectionInput').checked = project.smartCorrection !== false;
    $('#transcriptionModeSelect').value = project.provider === 'system' ? project.transcriptionMode : 'browser';
  }
  $('#transcriptionModeSelect').disabled = project.provider !== 'system';
  syncManagedTranscriptionPicker();
}

function saveManagedProject() {
  const project = getActiveProject();
  aiSettingsOwner.saveManagedProject(project.id, {
    prompt: $('#promptInput').value.trim() || t('systemAi.defaultPrompt'),
    smartCorrection: $('#smartCorrectionInput').checked,
    transcriptionMode: project.provider === 'system' ? $('#transcriptionModeSelect').value : 'browser'
  });
  renderManagedProjectSettings();
  $('#settingsDialog').close();
  toast(t('systemAi.saved'));
}

function syncSmartCorrectionControls() {
  const enabled = getActiveProject().smartCorrection !== false;
  $('#smartCorrectionInput').checked = enabled;
  $('#smartCorrectionQuick').checked = enabled;
  $('#smartCorrectionQuickLabel').textContent = t('systemAi.autoPolish');
  $('#smartCorrectionQuickControl').classList.toggle('hidden', activeTranscriptionMode() !== 'api');
}

function setSmartCorrection(enabled) {
  const project = getActiveProject();
  aiSettingsOwner.updateProject(project.id, { smartCorrection: Boolean(enabled) });
  syncSmartCorrectionControls();
}

function syncManagedTranscriptionPicker() {
  const project = getActiveProject();
  const mode = project.provider === 'system' ? project.transcriptionMode || 'browser' : 'browser';
  $('#transcriptionModeQuick').value = mode;
  $('#transcriptionModeQuick').disabled = project.provider !== 'system';
  setTranscriptionApiStatus(t(mode === 'api' ? 'systemAi.transcriptionReady' : 'systemAi.browserMode'));
  syncSmartCorrectionControls();
}

function renderSystemBalance(balance) {
  $('#systemAiBalance').textContent = balance
    ? t('systemAi.balance', { spent: Number(balance.spent).toFixed(4), credit: Number(balance.credit).toFixed(4) })
    : t('systemAi.balanceUnknown');
}

function initTranslate() {
  translateController = TranslateUI.createTranslateController({
    document,
    translate: async request => {
      try {
        const data = await systemAiGateway.translate(request);
        systemAiUiController.render(); renderApiUsageDashboard();
        return data;
      } catch (error) {
        systemAiUiController.render();
        if (error.code === 'unauthorized') $('#systemAiSigninButton').classList.remove('hidden');
        throw error;
      }
    },
    addReviewCard: card => practiceRepository.addReviewCard(card),
    restoreReviewCard: id => reviewController.restoreCards([id]),
    trashReviewCard: id => reviewController.trashCards([id]),
    getReviewCards: () => practiceRepository.getReadOnlySnapshot().reviewCards,
    confirm: message => window.confirm(message), onReviewChanged: reviewController.refreshBadge,
    t, getLocale: () => state.language,
    getOwner: () => window.tableTopicsCloud?.getUserId?.() || null,
    onSignIn: () => $('#accountButton').click(), onCreditExhausted: () => tokenController.open(),
    storage: localStorage, authEvents: window,
    playTexts: speechController.playTexts, stopAll: speechController.stopAll,
    copyText: navigator.clipboard?.writeText ? text => navigator.clipboard.writeText(text) : null,
  });
  translateController.initialize();
}

function handleSystemApiError(error) {
  if (error.fallbackToBuiltin) {
    refreshSystemAiUi();
  }
  error.message = t(error.messageKey || 'systemAi.networkError');
  error.systemHandled = true;
  toast(error.message);
  if (error.code === 'unauthorized') $('#systemAiSigninButton').classList.remove('hidden');
}

async function transcribeWithSystem(blob, project) {
  if (SystemAI.isAudioTooLarge(blob.size)) {
    toast(t('systemAi.audioTooLarge'));
    $('#recordStatus').textContent = t('systemAi.audioTooLarge');
    return { text: '', rawText: '' };
  }
  $('#recordStatus').textContent = t('systemAi.transcribing');
  setTranscriptionApiStatus(t('systemAi.transcribing'), 'calling');
  try {
    const transcript = await systemAiGateway.transcribeWithRaw(blob, project);
    const rawText = transcript.rawText;
    let text = rawText;
    systemAiUiController.render(); renderApiUsageDashboard();
    if (project.smartCorrection !== false) text = await polishTranscriptWithAgent(text, project);
    $('#recordStatus').textContent = t('systemAi.transcriptionDone');
    setTranscriptionApiStatus(t('systemAi.transcriptionDone'), 'success');
    return { text, rawText };
  } catch (error) {
    handleSystemApiError(error);
    $('#recordStatus').textContent = t(error.messageKey || 'systemAi.serviceError');
    setTranscriptionApiStatus(t(error.messageKey || 'systemAi.serviceError'), 'error');
    return { text: '', rawText: '' };
  }
}

function renderSystemUsageDashboard() {
  const saved = practiceRepository.getReadOnlySnapshot();
  if (!$('#apiUsageList')) return;
  const kind = $('#apiUsageKind')?.value || 'all';
  const usage = UsageStats.filterRecords(saved.apiUsage, {
    period: $('#apiUsagePeriod')?.value || 'month',
    kind: kind === 'agent' ? 'text' : kind
  });
  const totals = UsageStats.summarize(usage);
  $('#apiUsageCalls').textContent = formatTokenCount(totals.calls);
  $('#apiUsageInputTokens').textContent = formatTokenCount(totals.inputTokens);
  $('#apiUsageOutputTokens').textContent = formatTokenCount(totals.outputTokens);
  $('#apiUsageTotalCost').textContent = `US$${finiteNumber(totals.totalCost).toFixed(6)}`;
  const monthCost = UsageStats.summarize(UsageStats.filterRecords(saved.apiUsage, {
    period: 'month'
  })).totalCost;
  $('#headerApiCost').textContent = `US$${finiteNumber(monthCost).toFixed(4)}`;
  const rows = usage.map(item => {
    const row = document.createElement('tr');
    const values = [
      `${PracticeDisplay.formatDate(item.createdAt, state.language, ui, true)} · ${item.projectName || ''}`,
      item.model || t('systemAi.serverModel'),
      item.audioSeconds ? t('systemAi.audioSeconds', {
        seconds: finiteNumber(item.audioSeconds)
      }) : t('systemAi.tokens', { count: finiteNumber(item.inputTokens) }),
      t('systemAi.tokens', { count: finiteNumber(item.outputTokens) }),
      `US$${finiteNumber(item.estimatedCost).toFixed(6)}`,
      t(item.status === 'success' ? 'systemAi.success' : 'systemAi.failed')
    ];
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    return row;
  });
  if (!rows.length) {
    const row = document.createElement('tr'),
      cell = document.createElement('td');
    cell.colSpan = 6;
    cell.textContent = t('systemAi.noUsage');
    row.append(cell);
    rows.push(row);
  }
  $('#apiUsageList').replaceChildren(...rows);
  const headings = document.querySelectorAll('.api-ledger-table thead th');
  if (headings[2]) headings[2].textContent = t('systemAi.inputUsage');
  if (headings[3]) headings[3].textContent = t('systemAi.outputUsage');
  const intro = $('#apiUsageDialog .dialog-intro');
  if (intro) intro.textContent = t('systemAi.usageIntro');
  $('.api-ledger-note').textContent = t('systemAi.ledgerNote');
  renderSystemBalance(systemAiUiController.getBalance());
}
function normalizeApiUsage(usage={}){return CoachParsing.normalizeApiUsage(usage);}
function parseScore(value, fallback=0) { return CoachParsing.parseScore(value,fallback); }
function baseScoreForCategory(name,r) { return CoachParsing.baseScoreForCategory(name,r); }
function normalizeCoachResult(r,text='') { return CoachParsing.normalizeCoachResult(r,text); }
function renderApiUsageDashboard() {
  if (byokController) return byokController.renderApiUsageDashboard(renderSystemUsageDashboard);
  return renderSystemUsageDashboard();
}
function formatTokenCount(value) {
  return new Intl.NumberFormat(state.language).format(finiteNumber(value));
}
function renderProjectSettings() {
  const result = byokController
    ? byokController.renderProjectSettings(renderManagedProjectSettings)
    : renderManagedProjectSettings();
  syncSmartCorrectionControls();
  return result;
}
function syncTranscriptionQuickPicker() {
  const result = byokController
    ? byokController.syncTranscriptionQuickPicker(syncManagedTranscriptionPicker)
    : syncManagedTranscriptionPicker();
  syncSmartCorrectionControls();
  return result;
}
function setTranscriptionApiStatus(message, type = '') {
  const element = $('#transcriptionApiStatus');
  if (!element) return;
  element.textContent = message;
  element.className = "transcription-api-status " + type.trim();
}
function closeSettingsMenu(){const menu=$('#settingsMenu'),button=$('#settingsButton');menu.classList.add('hidden');button.setAttribute('aria-expanded','false');}
function initSettings() {
  renderProjectSettings();
  renderApiUsageDashboard();
  const menu = $('#settingsMenu'),
    settingsButton = $('#settingsButton');
  settingsButton.onclick = event => {
    event.stopPropagation();
    const opening = menu.classList.contains('hidden');
    menu.classList.toggle('hidden', !opening);
    settingsButton.setAttribute('aria-expanded', String(opening));
    if (opening) menu.querySelector('[role=menuitem]')?.focus();
  };
  $('#openAiSettingsButton').onclick = () => {
    closeSettingsMenu();
    $('#settingsDialog').showModal();
    renderProjectSettings();
    $('#connectionTestStatus').classList.add('hidden');
  };
  document.addEventListener('click', event => {
    if (!event.target.closest('.settings-menu-wrap')) closeSettingsMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeSettingsMenu();
  });
  if (byokController) byokController.initializeSettings();
  else $('#saveProjectButton').onclick = saveManagedProject;
  const openUsage = openApiUsage;
  $('#apiUsageButton').onclick = openUsage;
  $('#openApiUsageButton').onclick = openUsage;
  $('#closeApiUsageButton').onclick = () => $('#apiUsageDialog').close();
  $('#apiUsagePeriod').onchange = renderApiUsageDashboard;
  $('#apiUsageKind').onchange = renderApiUsageDashboard;
  $('#clearApiUsageButton').onclick = () => {
    if (confirm(ui('確定清除這個使用者的所有 API 使用紀錄嗎？', 'Clear all API usage records for this user?'))) {
      const outcome = practiceRepository.legacy.withDraft(saved => {
        saved.apiUsage = [];
        return true;
      });
      if (!outcome) return;
      renderApiUsageDashboard();
    }
  };
  $('#closeHistoryButton').onclick = () => $('#historyDialog').close();
}

async function startRecording() { return recordingController.start(); }
function pauseRecording() { return recordingController.pause(); }
function stopRecording() { return recordingController.stop(); }
function resumeRecording() { return recordingController.resume(); }
function clearAnswer() {
  if (confirm(t('answer.clearConfirm'))) resetRecording();
}
function resetRecording() {
  recordingController.reset();
  $('#transcript').value = ''; updateCharCount();
}
function updateRecorderControls() { return recordingController.render(); }
function updateCharCount() {
  $('#clearAnswerButton').textContent = t('answer.clear');
  $('#clearAnswerButton').disabled = !$('#transcript').value.trim();
  const count = $('#transcript').value.trim().length;
  $('#charCount').textContent = state.language === 'en-US'
    ? count + ' characters' : count + ' ' + String.fromCharCode(0x5b57);
}
async function transcribeAudioBlobV2(blob, project) {
  const result = await transcribeAudioBlobWithRaw(blob, project);
  return result?.text;
}
async function transcribeAudioBlobWithRaw(blob, project) {
  if (project.provider === 'system') return transcribeWithSystem(blob, project);
  return systemAiGateway.transcribeWithRaw(blob, project);
}
function polishTranscriptWithAgent(rawText, project) { return coachController.polishTranscript(rawText, project); }
function hasPendingAuthCallback(){
  const hash=new URLSearchParams(location.hash.replace(/^#/,''));
  const query=new URLSearchParams(location.search);
  return hash.has('access_token')||hash.has('refresh_token')||hash.has('error')||query.has('code');
}
function navigateTo(view) {
  state.currentView = view;
  document.querySelectorAll('.app-view').forEach(element => {
    element.classList.toggle('hidden', element.id !== `${view}View`);
    element.classList.toggle('active-view', element.id === `${view}View`);
  });
  document.querySelectorAll('[data-nav]').forEach(button => button.classList.toggle('active', button.dataset.nav === view));
  if (view === 'calendar') renderCalendar();
  if (view === 'review') reviewController.render();
  if (view === 'trends') renderScoreTrends();
  if (view === 'guide') renderGuide();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function goToView(view) {
  return navigationController ? navigationController.navigate(view) : navigateTo(view);
}


function renderGuide(){
  const text=(tag,key)=>{const node=document.createElement(tag);node.textContent=t(key);return node;};
  for(const [id,key] of [['guideEntryTitle','title'],['guideEntryHint','entryHint'],['guideTitle','title'],['guideSubtitle','subtitle'],['guideTocTitle','contents'],['guideBackTop','home'],['guideBackBottom','home'],['guideStart','start']])$(`#${id}`).textContent=t(`guide.${key}`);
  $('#guideEntry').setAttribute('aria-label',t('guide.title'));
  const contents=$('#guideToc'),sections=$('#guideSections');contents.replaceChildren();sections.replaceChildren();
  const lengths=[5,3,4,3,6,5,4,3,5,3,3,0,6,4,4];
  for(let number=1;number<=15;number++){
    const prefix=`guide.section${number}`,section=document.createElement('section');section.id=`guide-section-${number}`;section.className='topic-panel guide-section';
    const heading=text('h2',`${prefix}.title`);heading.textContent=`${number}. ${heading.textContent}`;section.append(heading);
    const item=document.createElement('li'),button=text('button',`${prefix}.title`);button.type='button';button.className='text-button';button.textContent=`${number}. ${button.textContent}`;button.onclick=()=>section.scrollIntoView({behavior:'smooth',block:'start'});item.append(button);contents.append(item);
    const list=(from,to,tag='ul')=>{const node=document.createElement(tag);for(let i=from;i<=to;i++)node.append(text('li',`${prefix}.item${i}`));section.append(node);};
    if(number===5){section.append(text('p',`${prefix}.intro`));list(1,2);section.append(text('p',`${prefix}.tips`));list(3,6);}
    else if(number===12){
      const questions=document.createElement('dl');
      for(let i=1;i<=13;i++)questions.append(text('dt',`${prefix}.question${i}`),text('dd',`${prefix}.answer${i}`));
      section.append(questions);
    }
    else list(1,lengths[number-1],number===2?'ol':'ul');
    sections.append(section);
  }
  $('#guideStart').onclick=()=>startPracticeFlow('question');
}

function renderScoreTrends() { practiceStatsController.renderScoreTrends(); }

function changePracticeLanguage(language,{announce=false,persistLanguage=true}={}){
  if(!CONFIG.languages[language])return;
  state.language=language;
  if(persistLanguage)localStorage.setItem(UI_LANGUAGE_KEY,state.language);
  $('#languageSelect').value=state.language;
  I18n.setLocale(state.language);
  window.tableTopicsCloud?.refreshUi?.();
  if (recordingController.getStatus().isRecording) pauseRecording();
  updateTodayLabel();renderSuggestions();updateStats();renderHistory();renderCalendar();
  reviewController.render();renderGuide();applyUiLanguage();
  if(announce)toast(ui('練習語言已切換','Practice language changed'));
}

function startPracticeFlow(mode,options={}){
  if(mode==='review'){goToView('review');return;}
  const practiceMode=mode==='manuscript'?'manuscript':'question',language=options.language||state.language,languageChanged=language!==state.language;
  changePracticeLanguage(language);
  practiceController.setMode(practiceMode);
  if(options.resetDraft&&languageChanged)practiceController.clearQuestionDraft();
  goToView('practice');
}

function renderCalendar() { practiceStatsController.renderCalendar(); }

function init() {
  recoveryNotice.initialize();
  ensureManagedProjects();
  recordingController.initialize();
  initSystemAi();
  initTranslate();
  ensureDataSchema();
  if(!CONFIG.languages[state.language])state.language='zh-TW';
  $('#languageSelect').value=state.language;
  updateTodayLabel();
  renderSuggestions(); renderHistory(); updateStats(); initSettings(); initBackup();
  initFeedback();
  renderVersionHistory();$('#versionHistoryButton').onclick=()=>{closeSettingsMenu();renderVersionHistory();$('#versionHistoryDialog').showModal();};$('#closeVersionHistoryButton').onclick=()=>$('#versionHistoryDialog').close();
  syncTranscriptionQuickPicker();
  $('#transcriptionModeQuick').onchange=e=>{
    if (byokController) return byokController.changeTranscriptionMode(e.target.value);
    const project = getActiveProject();
    if (project.provider === 'system') {
      aiSettingsOwner.updateProject(project.id, { transcriptionMode: e.target.value });
      syncManagedTranscriptionPicker();
    }
    syncSmartCorrectionControls();
  };
  $('#smartCorrectionInput').onchange=e=>setSmartCorrection(e.target.checked);
  $('#smartCorrectionQuick').onchange=e=>setSmartCorrection(e.target.checked);
  $('#transcriptionModeSelect').onchange=e=>{$('#transcriptionModeQuick').value=e.target.value;};
  practiceStatsController.initialize();
  reviewController.refreshBadge(); practiceStatsController.renderCalendar(); reviewController.initialize();
  reviewController.render();
  practiceController.initialize();
  communityController.initialize();
  navigationController = Navigation.createNavigation({ window,
    onNavigate: view => { navigateTo(view); communityController.onNavigate(view); },
    allowedViews: ['home', 'practice', 'calendar', 'review', 'trends', 'guide', 'translate', 'community'],
    hasPendingAuthCallback, onLeave: view => {
      speechController.stopAll();
      if (view === 'translate') translateController?.invalidate();
    } });
  document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=e=>{e.preventDefault();navigationController.navigate(b.dataset.nav);});
  document.querySelectorAll('[data-practice-flow]').forEach(card=>card.onclick=()=>startPracticeFlow(card.dataset.practiceFlow));
  $('#scoreTrendsButton').onclick = () => { closeSettingsMenu(); goToView('trends'); };
  $('#streakButton').onclick=()=>goToView('calendar');$('#reviewNavButton').onclick=()=>goToView('review');
  $('#randomTopicButton').onclick = () => { const topics = CONFIG.languages[state.language].topics; $('#topicInput').value = topics[Math.floor(Math.random() * topics.length)]; };
  $('#languageSelect').onchange = e => changePracticeLanguage(e.target.value,{announce:true});
  $('#clearAnswerButton').onclick = clearAnswer;
  $('#transcript').oninput = updateCharCount;

  $('#copyRawResponseButton').onclick=async()=>{try{await navigator.clipboard.writeText($('#rawAgentResponse').textContent);toast('已複製 Agent 原始回覆');}catch{toast('複製失敗，請手動選取文字');}};
  $('#clearHistoryButton').onclick = () => {
    if (confirm('確定要清除所有練習紀錄嗎？')) { practiceRepository.clearHistory(); renderHistory(); updateStats(); }
  };
  renderGuide();
  navigationController.initialize();
  applyUiLanguage();
  I18n.observe();
}

I18n.ready.then(init).catch(error => {
  console.error(error);
  document.body.dataset.i18nError = 'true';
});
