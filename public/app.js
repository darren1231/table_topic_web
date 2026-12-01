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
let systemBalance = null;
let tokenState = null, tokenRevision = 0, tokenBusy = false, tokenErrorKey = null, tokenActionMessage = null, tokenCheckIn = null;
let systemIdentity = null;
let systemCreditExhausted = false;
let systemUiReady = false;
let systemBalanceRevision = 0;
let feedbackController = null;
let navigationController = null, translateController = null;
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
let aiSettings = dataRecovery.read(AI_CONFIG_KEY, { validate: PracticeData.validateAiSettings,
  fallback: () => ({ activeId: 'builtin', projects: [
    { id: 'builtin', name: '內建教練', provider: 'builtin', model: '', endpoint: '', apiKey: '', prompt: DEFAULT_PROMPT }
  ] }) });
let speechSettings = dataRecovery.read(SPEECH_SETTINGS_KEY, { validate: PracticeData.validateSpeechSettings,
  fallback: () => ({ voiceURI: '', rate: 0.9 }) });
const recoveryNotice = StorageRecovery.createNotice({ document, recovery: dataRecovery, t,
  download: text => downloadBackupBlob(new Blob([text], { type: 'application/json' }), 'table-topics-recovery.json') });

function applyUiLanguage() {
  I18n.setLocale(state.language);
  I18n.apply();
  updateCharCount();
  if (systemUiReady) refreshSystemAiUi();
  feedbackController?.render();
  translateController?.refresh();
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
function responseLanguageRule(){return state.language==='en-US'?'IMPORTANT: Write every question, comment, label, and feedback field in English only. Do not use Chinese.':state.language==='ja-JP'?'すべての質問、コメント、フィードバックを日本語だけで書いてください。':state.language==='ar'?'مهم: اكتب كل سؤال وتعليق وتسمية وملاحظة باللغة العربية فقط.':'所有題目、評論與回饋欄位都必須使用繁體中文。';}
function updateTodayLabel(){const locale=state.language;const dateText=new Intl.DateTimeFormat(locale,{month:'long',day:'numeric',weekday:'long'}).format(new Date());$('#todayLabel').textContent=`${dateText} · TODAY'S PRACTICE`;}

function analysisButtonLabel(){return state.practiceMode==='manuscript'?ui('分析我的講稿 ✦','Analyze my manuscript ✦'):ui('分析我的回答 ✦','Analyze my answer ✦');}
function setPracticeMode(mode){
  const previousMode=state.practiceMode;
  if(previousMode==='question')state.modeDrafts.question={topic:state.topic,questions:[...state.questions],index:state.index,text:$('#transcript').value};
  else {state.modeDrafts.manuscript.text=$('#transcript').value;state.modeDrafts.manuscript.title=$('#manuscriptTitleInput').value;}
  state.practiceMode=mode==='manuscript'?'manuscript':'question';
  const manuscript=state.practiceMode==='manuscript';
  resetRecorderForQuestion();
  $('#feedbackPanel').classList.add('hidden');
  $('#questionModeButton').classList.toggle('active',!manuscript);
  $('#manuscriptModeButton').classList.toggle('active',manuscript);
  $('#topicPanel').classList.toggle('hidden',manuscript);
  $('#practicePanel').classList.toggle('manuscript-mode',manuscript);
  $('#manuscriptTitleField').classList.toggle('hidden',!manuscript);
  const questionDraft=state.modeDrafts.question;
  const hasQuestion=!manuscript&&questionDraft.questions.length>0;
  $('#practicePanel').classList.toggle('hidden',!manuscript&&!hasQuestion);
  $('#practicePanel .section-heading h2').textContent=manuscript?ui('開始自由講稿','Start your manuscript'):ui('開始即興回答','Start your impromptu answer');
  const transcriptLabel=$('.transcript-wrap label');
  transcriptLabel.childNodes[0].nodeValue=manuscript?ui('講稿內容 ','Manuscript '):ui('你的回答 ','Your answer ');
  transcriptLabel.querySelector('span').textContent=manuscript?ui('可直接錄音或輸入文字','Record or type directly'):ui('可直接修改逐字稿','You can edit the transcript');
  $('#transcript').placeholder=manuscript?ui('直接錄音或在這裡輸入講稿內容⋯','Record or type your manuscript here…'):ui('錄音後逐字稿會出現在這裡，也可以直接輸入你的回答⋯','Your transcript will appear here, or you can type your answer.');
  $('#analyzeButton').textContent=analysisButtonLabel();
  $('#nextButton').classList.toggle('hidden',manuscript);
  $('#retryButton').textContent=manuscript?ui('重新開始','Start over'):ui('再答一次','Try again');
  if(manuscript){state.topic=ui('自由講稿','Free manuscript');state.questions=[ui('自由講稿內容','Free manuscript')];state.index=0;$('#manuscriptTitleInput').value=state.modeDrafts.manuscript.title||'';$('#transcript').value=state.modeDrafts.manuscript.text;requestAnimationFrame(()=>$('#manuscriptTitleInput').focus());}
  else {state.topic=questionDraft.topic;state.questions=[...questionDraft.questions];state.index=Math.min(questionDraft.index,Math.max(0,state.questions.length-1));$('#topicInput').value=state.topic;$('#transcript').value=questionDraft.text;if(hasQuestion){$('#questionText').textContent=state.questions[state.index];$('#topicBadge').textContent=state.topic;$('#questionIndex').textContent=state.language==='en-US'?`Question ${state.index+1} of ${state.questions.length}`:`第 ${state.index+1} / ${state.questions.length} 題`;}}
  updateCharCount();
  applyUiLanguage();
}

const questionTemplates = new Proxy({}, { get: (_, locale) => I18n.questionTemplates(locale) });

let state = { language: localStorage.getItem(UI_LANGUAGE_KEY)||'zh-TW', practiceMode:'question', modeDrafts:{question:{topic:'',questions:[],index:0,text:''},manuscript:{title:'',text:''}}, topic: '', questions: [], index: 0, isRecording: false, isPaused: false, isTranscribing:false, discardAudio:false, seconds: 0, timerId: null, recognition: null, recognitionRestartTimer:null, browserFinalText:'', mediaRecorder:null, mediaStream:null, audioChunks:[], speechUtterance:null, speechControls:null, speechChunks:[], speechQueue:SpeechUtils.createQueueState(), currentHistoryId:null, currentView:'practice', calendarMonth:new Date(new Date().getFullYear(),new Date().getMonth(),1), calendarLanguage:'all', trendLanguage:'all', trendPeriod:'10', reviewLanguage:'all', reviewRevealed:false, libraryPage:1, libraryPageSize:20, librarySearch:'', libraryStatus:'active', libraryDateType:'createdAt', libraryDateFrom:'', libraryDateTo:'', librarySort:'dueAsc', librarySelected:new Set() };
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
  getOwner: () => window.tableTopicsCloud?.getUserId?.() || null, makeId,
  notifyStale: () => toast(t('practice.resultDiscarded')) });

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
  return PracticeData.buildBackup(saved, aiSettings, state.language, includeApiKeys);
}
function backupFilename(){return PracticeData.backupFilename();}
function backupBlob(includeApiKeys=false){return new Blob([JSON.stringify(buildBackup(includeApiKeys),null,2)],{type:'application/json'});}
function downloadBackupBlob(blob,filename=backupFilename()){const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}
function updateBackupSummary() {
  const saved = practiceRepository.getReadOnlySnapshot();
  const history = saved.history?.length || 0,
    cards = saved.reviewCards?.length || 0,
    projects = aiSettings.projects?.length || 0;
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
  onCommit: data => { aiSettings = data.aiSettings; state.language = data.language; },
  refresh: () => {
    changePracticeLanguage(state.language, { persistLanguage: false });
    updateReviewBadge(); renderProjectSettings(); goToView(state.currentView);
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

function updateStats() {
  const saved = practiceRepository.getReadOnlySnapshot();
  const todayCount = saved.history.filter(x => x.date === todayKey()).length;
  $('#progressText').textContent = `${Math.min(todayCount, CONFIG.dailyGoal)} / ${CONFIG.dailyGoal} ${ui('題', 'questions')}`;
  $('#progressBar').style.width = `${Math.min(100, todayCount / CONFIG.dailyGoal * 100)}%`;
  $('#homePracticeProgress').textContent = ui(`今日 ${Math.min(todayCount, CONFIG.dailyGoal)} / ${CONFIG.dailyGoal} 題`, `Today ${Math.min(todayCount, CONFIG.dailyGoal)} / ${CONFIG.dailyGoal}`);
  $('#streakCount').textContent = calculateStreaks().current;
}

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
    const open = () => openHistoryDetail(Number(el.dataset.historyIndex));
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

function getActiveProject() {
  const current = aiSettings.projects.find(p => p.id === aiSettings.activeId) || aiSettings.projects[0];
  let provider = SystemAI.selectProvider({ signedIn: window.tableTopicsCloud?.isSignedIn?.(), enableByok: ENABLE_BYOK, project: current });
  if (provider === 'system' && systemCreditExhausted) provider = 'builtin';
  return ENABLE_BYOK && current?.provider === provider ? current : managedProject(provider);
}

function managedProject(provider) {
  const id = `managed_${provider}`;
  let project = aiSettings.projects.find(item => item.id === id && item.provider === provider);
  if (!project) {
    project = { id, provider, name: t(provider === 'system' ? 'systemAi.name' : 'systemAi.builtin'),
      prompt: t('systemAi.defaultPrompt'), transcriptionMode: 'browser', smartCorrection: true };
    aiSettings.projects.push(project);
  }
  return project;
}

function initSystemAi() {
  managedProject('system');
  managedProject('builtin');
  persistAISettings();
  const option = document.createElement('option');
  option.value = 'system';
  option.textContent = t('systemAi.name');
  $('#providerSelect').append(option);
  $('#systemAiSigninButton').onclick = () => $('#accountButton').click();
  $('#tokenHeader').onclick = openTokenPanel;
  $('#tokenClose').onclick = () => $('#tokenDialog').close();
  $('#tokenSigninButton').onclick = () => { $('#tokenDialog').close(); $('#accountButton').click(); };
  $('#tokenExchangeUnits').value = '1';
  $('#tokenExchangeUnits').oninput = renderTokenUi;
  $('#tokenMakeupButton').onclick = () => runTokenAction('makeup');
  $('#tokenExchangeButton').onclick = () => runTokenAction('exchange');
  if (!ENABLE_BYOK) {
    for (const id of ['providerSelect', 'endpointInput', 'apiKeyInput', 'modelSelect', 'transcriptionModelInput', 'transcriptionEndpointInput', 'projectNameInput']) {
      $(`#${id}`).closest('label').classList.add('hidden');
      $(`#${id}`).disabled = true;
    }
    for (const id of ['newProjectButton', 'deleteProjectButton', 'apiUsageSection', 'testConnectionButton', 'connectionTestStatus']) $(`#${id}`).classList.add('hidden');
    $('.security-note')?.classList.add('hidden');
    $('.transcription-settings .field-help')?.classList.add('hidden');
  }
  window.addEventListener('tabletopics:auth', refreshSystemAiUi);
  systemUiReady = true;
  refreshSystemAiUi();
}

function refreshSystemAiUi() {
  if (!systemUiReady) return;
  const identity = window.tableTopicsCloud?.getUserId?.() || null;
  const changedIdentity = identity !== systemIdentity;
  if (changedIdentity) {
    translateController?.invalidate();
    systemIdentity = identity;
    systemBalance = null;
    systemCreditExhausted = false;
    systemBalanceRevision++;
    tokenRevision++; tokenState = null; tokenBusy = false; tokenErrorKey = null; tokenActionMessage = null; tokenCheckIn = null;
    $('#tokenDialog').close();
  }
  const signedIn = Boolean(window.tableTopicsCloud?.isSignedIn?.());
  $('#systemAiNoticeText').textContent = t(!signedIn ? 'systemAi.signInHint' : systemCreditExhausted ? 'systemAi.creditExhausted' : 'systemAi.ready');
  $('#systemAiSigninButton').textContent = t('systemAi.signInButton');
  $('#systemAiSigninButton').classList.toggle('hidden', signedIn);
  renderSystemBalance();
  renderTokenUi();
  if (!ENABLE_BYOK) renderManagedProjectSettings();
  if (changedIdentity && signedIn) { void refreshSystemBalance(); void refreshTokenStatus(); }
}

function tokenClient(owner) {
  return TokenUI.createClient({ fetch: (...args) => fetch(...args), getAccessToken: async () => {
    const token = await window.tableTopicsCloud?.getAccessToken?.();
    return owner === window.tableTopicsCloud?.getUserId?.() ? token : null;
  } });
}
function tokenAvailableUnits() {
  return tokenState ? Math.min(2147483, Math.floor(tokenState.balance / 1000),
    tokenState.exchangeRate > 0 ? Math.floor(Number.MAX_VALUE / tokenState.exchangeRate) : 2147483) : 0;
}
function renderTokenUi() {
  const signedIn = Boolean(window.tableTopicsCloud?.isSignedIn?.());
  const number = value => new Intl.NumberFormat(state.language).format(value);
  const money = value => new Intl.NumberFormat(state.language, { maximumSignificantDigits: 12 }).format(value);
  $('#tokenHeader').textContent = !signedIn ? t('tokens.signInHint') : tokenState
    ? t('tokens.header', { balance: number(tokenState.balance), streak: number(tokenState.streak) }) : t(tokenErrorKey || 'tokens.loading');
  $('#tokenHeader').setAttribute('aria-label', t(signedIn ? 'tokens.title' : 'tokens.signInHint'));
  for (const [id, key] of [['tokenTitle', 'title'], ['tokenUnitsLabel', 'unitsLabel'], ['tokenExchangeButton', 'exchange'], ['tokenRules', 'rules']]) $(`#${id}`).textContent = t(`tokens.${key}`);
  $('#tokenClose').setAttribute('aria-label', t('tokens.close'));
  $('#tokenSigninButton').textContent = t('systemAi.signInButton');
  $('#tokenSigninButton').classList.toggle('hidden', signedIn && tokenErrorKey !== 'systemAi.signInAgain');
  $('#tokenBalance').textContent = tokenState ? t('tokens.balance', { count: number(tokenState.balance) }) : '';
  $('#tokenStreak').textContent = tokenState ? t('tokens.streak', { count: number(tokenState.streak) }) : '';
  $('#tokenToday').textContent = tokenState ? t(tokenState.checkedIn ? 'tokens.checkedIn' : 'tokens.notCheckedIn') : '';
  const reward = tokenState && TokenUI.rewardLine(tokenState);
  $('#tokenRewardLine').textContent = reward ? t(reward.key, { count: number(reward.count) }) : '';
  $('#tokenMakeupButton').textContent = t('tokens.makeup', { count: number(tokenState?.makeupCost ?? 200) });
  $('#tokenMakeupButton').classList.toggle('hidden', !signedIn || !tokenState?.canMakeup);
  $('#tokenMakeupButton').disabled = tokenBusy || !tokenState?.canMakeup;
  const units = tokenAvailableUnits();
  $('#tokenExchangeHint').textContent = tokenState ? t('tokens.exchangeHint', { units: number(units), credit: money(units * tokenState.exchangeRate) }) : '';
  $('#tokenExchangeUnits').max = String(units);
  $('#tokenExchangeUnits').disabled = tokenBusy || units < 1;
  const selected = Number($('#tokenExchangeUnits').value);
  $('#tokenExchangeButton').disabled = tokenBusy || !Number.isInteger(selected) || selected < 1 || selected > units;
  $('#tokenPanelMessage').textContent = tokenActionMessage ? t(tokenActionMessage.key, tokenActionMessage.variables)
    : tokenErrorKey ? t(tokenErrorKey) : signedIn && !tokenState ? t('tokens.loading') : '';
  $('#tokenCheckInNotice').classList.toggle('hidden', !tokenCheckIn);
  $('#tokenCheckInNotice').textContent = tokenCheckIn ? t('tokens.checkInNotice', { streak: number(tokenCheckIn.streak), reward: number(tokenCheckIn.reward) }) : '';
}
async function refreshTokenStatus() {
  const owner = window.tableTopicsCloud?.getUserId?.();
  if (!owner || tokenBusy) return;
  const revision = ++tokenRevision;
  try {
    const data = await tokenClient(owner).status();
    if (owner !== window.tableTopicsCloud?.getUserId?.() || revision !== tokenRevision) return;
    tokenState = data; tokenErrorKey = null;
  } catch (error) {
    if (owner !== window.tableTopicsCloud?.getUserId?.() || revision !== tokenRevision) return;
    tokenState = null; tokenErrorKey = error.messageKey || 'tokens.unavailable';
  }
  renderTokenUi();
}
async function openTokenPanel() {
  if (!window.tableTopicsCloud?.isSignedIn?.()) { $('#accountButton').click(); return; }
  tokenActionMessage = null; renderTokenUi(); $('#tokenDialog').showModal();
  await refreshTokenStatus();
}
async function runTokenAction(action) {
  const owner = window.tableTopicsCloud?.getUserId?.();
  if (!owner || !tokenState || tokenBusy) return;
  const units = Number($('#tokenExchangeUnits').value);
  const available = tokenAvailableUnits();
  if (action === 'makeup' && !tokenState.canMakeup) return;
  if (action === 'exchange' && (!Number.isInteger(units) || units < 1 || units > available)) return;
  const number = value => new Intl.NumberFormat(state.language, { maximumSignificantDigits: 12 }).format(value);
  const variables = action === 'makeup' ? { count: number(tokenState.makeupCost) }
    : { count: number(units * 1000), credit: number(units * tokenState.exchangeRate) };
  if (!confirm(t(action === 'makeup' ? 'tokens.confirmMakeup' : 'tokens.confirmExchange', variables))) return;
  const revision = ++tokenRevision;
  tokenBusy = true; tokenActionMessage = null; renderTokenUi();
  try {
    const data = await tokenClient(owner)[action](units);
    if (owner !== window.tableTopicsCloud?.getUserId?.() || revision !== tokenRevision) return;
    tokenState = action === 'makeup' ? { ...data, exchangeRate: tokenState.exchangeRate } : { ...data.status, exchangeRate: data.rateUsd };
    tokenErrorKey = null;
    tokenActionMessage = { key: action === 'makeup' ? 'tokens.makeupDone' : 'tokens.exchangeDone', variables: { credit: number(data.creditAdded || 0) } };
    if (action === 'exchange') await refreshSystemBalance();
  } catch (error) {
    if (owner !== window.tableTopicsCloud?.getUserId?.() || revision !== tokenRevision) return;
    const key = error.messageKey || 'tokens.unavailable';
    tokenActionMessage = { key }; tokenErrorKey = error.code === 'unauthorized' ? key : null;
    if (error.code === 'unauthorized') tokenState = null;
  } finally {
    if (owner === window.tableTopicsCloud?.getUserId?.() && revision === tokenRevision) {
      tokenBusy = false; renderTokenUi(); await refreshTokenStatus();
    }
  }
}

async function refreshSystemBalance() {
  const owner = window.tableTopicsCloud?.getUserId?.();
  if (!owner) return;
  const revision = ++systemBalanceRevision;
  const client = SystemAI.createClient({ fetch: (...args) => fetch(...args), getAccessToken: async () => {
    const token = await window.tableTopicsCloud?.getAccessToken?.();
    return owner === window.tableTopicsCloud?.getUserId?.() ? token : null;
  } });
  try {
    const balance = await client.balance();
    if (owner !== window.tableTopicsCloud?.getUserId?.() || revision !== systemBalanceRevision) return;
    systemBalance = balance;
    systemCreditExhausted = balance.exhausted;
    refreshSystemAiUi();
  } catch (error) {
    if (owner === window.tableTopicsCloud?.getUserId?.() && revision === systemBalanceRevision && error.code === 'unauthorized') {
      toast(t('systemAi.signInAgain'));
      $('#systemAiSigninButton').classList.remove('hidden');
    }
  }
}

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
  project.prompt = $('#promptInput').value.trim() || t('systemAi.defaultPrompt');
  project.smartCorrection = $('#smartCorrectionInput').checked;
  project.transcriptionMode = project.provider === 'system' ? $('#transcriptionModeSelect').value : 'browser';
  aiSettings.activeId = project.id;
  persistAISettings();
  renderManagedProjectSettings();
  $('#settingsDialog').close();
  toast(t('systemAi.saved'));
}

function syncManagedTranscriptionPicker() {
  const project = getActiveProject();
  const mode = project.provider === 'system' ? project.transcriptionMode || 'browser' : 'browser';
  $('#transcriptionModeQuick').value = mode;
  $('#transcriptionModeQuick').disabled = project.provider !== 'system';
  setTranscriptionApiStatus(t(mode === 'api' ? 'systemAi.transcriptionReady' : 'systemAi.browserMode'));
}

function renderSystemBalance() {
  $('#systemAiBalance').textContent = systemBalance
    ? t('systemAi.balance', { spent: Number(systemBalance.spent).toFixed(4), credit: Number(systemBalance.credit).toFixed(4) })
    : t('systemAi.balanceUnknown');
}

function recordSystemUsage(project, data, kind, startedAt, expectedOwner) {
  const tokens = normalizeApiUsage(data.usage);
  practiceRepository.appendUsage({ id: makeId('usage'), createdAt: new Date().toISOString(), projectId: project.id,
    projectName: t('systemAi.name'), provider: 'system', model: t('systemAi.serverModel'), kind, status: 'success', error: '',
    ...tokens, audioSeconds: Number(data.usage.audioSeconds) || 0, inputRate: 0, outputRate: 0,
    estimatedCost: data.cost, priced: true, durationMs: Date.now() - startedAt });
  if (expectedOwner === undefined || expectedOwner === window.tableTopicsCloud?.getUserId?.()) {
    systemBalance = data.balance || null;
    systemBalanceRevision++;
  }
  renderApiUsageDashboard();
}

function initTranslate() {
  translateController = TranslateUI.createTranslateController({
    document,
    translate: (request, owner) => {
      const client = SystemAI.createClient({ fetch: (...args) => fetch(...args), getAccessToken: async () => {
        const cloud = window.tableTopicsCloud;
        const token = await cloud?.getAccessToken?.();
        return owner === cloud?.getUserId?.() ? token : null;
      } });
      return client.translate(request);
    },
    addReviewCard: card => practiceRepository.addReviewCard(card),
    restoreReviewCard: id => practiceRepository.restoreReviewCard(id),
    appendUsage: entry => recordSystemUsage(managedProject('system'), entry, 'translation', entry.startedAt, entry.owner),
    t, getLocale: () => state.language,
    getOwner: () => window.tableTopicsCloud?.getUserId?.() || null,
    onSignIn: () => $('#accountButton').click(), onCreditExhausted: () => openTokenPanel(),
    storage: localStorage, makeId, authEvents: window,
  });
  translateController.initialize();
}

async function callSystemApi(operation, input, project, kind) {
  const startedAt = Date.now();
  const owner = window.tableTopicsCloud?.getUserId?.();
  const client = SystemAI.createClient({ fetch: (...args) => fetch(...args), getAccessToken: async () => {
    const token = await window.tableTopicsCloud?.getAccessToken?.();
    return owner === window.tableTopicsCloud?.getUserId?.() ? token : null;
  } });
  try {
    const data = await client[operation](input);
    if (owner !== window.tableTopicsCloud?.getUserId?.()) throw Object.assign(new Error(), SystemAI.interpretResponse(401));
    recordSystemUsage(project, data, kind, startedAt);
    if (operation === 'respond' && kind === 'analysis') {
      tokenCheckIn = TokenUI.validCheckIn(data.checkIn) && data.checkIn.checkedIn ? { streak: data.checkIn.streak, reward: data.checkIn.reward } : null;
      renderTokenUi(); void refreshTokenStatus();
    }
    return data.text;
  } catch (error) {
    if (error.fallbackToBuiltin) {
      systemBalanceRevision++;
      systemCreditExhausted = true;
      refreshSystemAiUi();
    }
    const messageKey = error.messageKey || 'systemAi.networkError';
    error.message = t(messageKey);
    error.systemHandled = true;
    toast(error.message);
    if (error.code === 'unauthorized') $('#systemAiSigninButton').classList.remove('hidden');
    throw error;
  }
}

async function callSystemText(instruction, project, kind) {
  return callSystemApi('respond', { instructions: `${project.prompt || t('systemAi.defaultPrompt')}\n${t('systemAi.jsonOnly')}`, input: instruction, kind }, project, kind);
}

async function transcribeWithSystem(blob, project) {
  if (SystemAI.isAudioTooLarge(blob.size)) {
    state.isTranscribing = false;
    state.audioChunks = [];
    updateRecorderControls();
    toast(t('systemAi.audioTooLarge'));
    $('#recordStatus').textContent = t('systemAi.audioTooLarge');
    return;
  }
  state.isTranscribing = true;
  updateRecorderControls();
  $('#recordStatus').textContent = t('systemAi.transcribing');
  setTranscriptionApiStatus(t('systemAi.transcribing'), 'calling');
  try {
    let text = await callSystemApi('transcribe', { file: blob, prompt: t('systemAi.transcriptionPrompt') }, project, 'transcription');
    if (project.smartCorrection !== false) text = await polishTranscriptWithAgent(text, project);
    const previous = $('#transcript').value.trim();
    $('#transcript').value = previous ? `${previous}\n${text}` : text;
    updateCharCount();
    $('#recordStatus').textContent = t('systemAi.transcriptionDone');
    setTranscriptionApiStatus(t('systemAi.transcriptionDone'), 'success');
  } catch (error) {
    $('#recordStatus').textContent = t(error.messageKey || 'systemAi.serviceError');
    setTranscriptionApiStatus(t(error.messageKey || 'systemAi.serviceError'), 'error');
  } finally {
    state.isTranscribing = false;
    state.audioChunks = [];
    updateRecorderControls();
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
    const values = [`${safeDateText(item.createdAt, true)} · ${item.projectName || ''}`, item.model || t('systemAi.serverModel'), item.audioSeconds ? t('systemAi.audioSeconds', {
      seconds: finiteNumber(item.audioSeconds)
    }) : t('systemAi.tokens', {
      count: finiteNumber(item.inputTokens)
    }), t('systemAi.tokens', {
      count: finiteNumber(item.outputTokens)
    }), `US$${finiteNumber(item.estimatedCost).toFixed(6)}`, t(item.status === 'success' ? 'systemAi.success' : 'systemAi.failed')];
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
  renderSystemBalance();
}
function extractJson(text) { return CoachParsing.extractJson(text); }
function normalizeApiUsage(usage={}){return CoachParsing.normalizeApiUsage(usage);}
function recordApiUsage(project, {
  usage = {},
  status = 'success',
  error = '',
  kind = 'agent',
  startedAt = Date.now()
} = {}) {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const tokens = normalizeApiUsage(usage),
      inputRate = Math.max(0, Number(project.inputTokenRate) || 0),
      outputRate = Math.max(0, Number(project.outputTokenRate) || 0),
      cost = tokens.inputTokens / 1e6 * inputRate + tokens.outputTokens / 1e6 * outputRate;
    saved.apiUsage.unshift({
      id: makeId('usage'),
      createdAt: new Date().toISOString(),
      projectId: project.id || '',
      projectName: project.name || '',
      provider: project.provider || '',
      model: project.model || '',
      kind,
      status,
      error: String(error || ''),
      inputTokens: tokens.inputTokens,
      outputTokens: tokens.outputTokens,
      inputRate,
      outputRate,
      estimatedCost: cost,
      priced: Boolean(inputRate || outputRate),
      durationMs: Date.now() - startedAt
    });
    saved.apiUsage = saved.apiUsage.slice(0, 2000);
    return true;
  });
  if (!outcome) return;
  renderApiUsageDashboard();
}
async function callAgent(instruction, project = getActiveProject(), kind = 'agent') {
  if (!ENABLE_BYOK) project = getActiveProject();
  if (project.provider === 'system') return callSystemText(instruction, project, kind);
  if (!ENABLE_BYOK) throw Object.assign(new Error(t('systemAi.signInHint')), SystemAI.interpretResponse(systemCreditExhausted ? 402 : 401));
  if (!project.apiKey || !project.endpoint || !project.model) throw new Error('請先完成 API Key、Endpoint 與模型設定');
  const system = `${project.prompt || ui(DEFAULT_PROMPT,DEFAULT_PROMPT_EN)}\n${ui('請嚴格依照要求輸出，不要使用 Markdown code fence。','Follow the requested output format exactly. Do not use Markdown code fences.')}`;
  const startedAt=Date.now();let response,data,recorded=false;
  try{
  if (project.provider === 'openai') {
    response = await fetch(project.endpoint, {method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${project.apiKey}`},body:JSON.stringify({model:project.model,instructions:system,input:instruction})});
  } else if (project.provider === 'anthropic') {
    response = await fetch(project.endpoint, {method:'POST',headers:{'Content-Type':'application/json','x-api-key':project.apiKey,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'},body:JSON.stringify({model:project.model,max_tokens:5000,system,messages:[{role:'user',content:instruction}]})});
  } else {
    response = await fetch(project.endpoint, {method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${project.apiKey}`},body:JSON.stringify({model:project.model,messages:[{role:'system',content:system},{role:'user',content:instruction}],temperature:.7})});
  }
  data = await response.json().catch(() => ({}));
  if (!response.ok){const message=data?.error?.message||data?.message||`API 錯誤 ${response.status}`;recordApiUsage(project,{usage:data?.usage,status:'error',error:message,startedAt});recorded=true;throw new Error(message);}
  recordApiUsage(project,{usage:data?.usage,status:'success',startedAt});recorded=true;
  if (project.provider === 'openai') return data.output_text || data.output?.flatMap(x=>x.content||[]).map(x=>x.text).filter(Boolean).join('') || '';
  if (project.provider === 'anthropic') return data.content?.map(x=>x.text||'').join('') || '';
  return data.choices?.[0]?.message?.content || '';
  }catch(error){if(!recorded)recordApiUsage(project,{status:'error',error:error.message,startedAt});throw error;}
}
const aiProvider = {
  async generateQuestions(topic, language, count=3) {
    await window.tableTopicsCloud?.ready;
    const project=getActiveProject(); if (project.provider==='builtin') return localProvider.generateQuestions(topic,language,count);
    let output;try{output=await callAgent(`${responseLanguageRule()} Generate ${count} impromptu speaking questions about the topic “${topic}”. Language code: ${language}. Return only a JSON array of strings.`,project,'questions');}catch(error){if(error.fallbackToBuiltin)return localProvider.generateQuestions(topic,language,count);throw error;}
    const parsed=extractJson(output); if(!Array.isArray(parsed)) throw new Error('題目格式不正確'); return parsed.slice(0,count);
  },
  async analyze(text) {
    await window.tableTopicsCloud?.ready;
    const project=getActiveProject(); if (project.provider==='builtin') return localProvider.analyze(text);
    const grammarRequirement=state.language==='en-US'?`The learner is practicing English but may deliberately speak Chinese when they do not know an English expression. Never translate those Chinese words or sentences. Preserve Chinese segments as Chinese and preserve mixed Chinese-English sentences as mixed. Integrate sentence improvement and grammar correction into comparisons. comparisons MUST contain exactly one item for EVERY sentence in the learner's answer, in the original order, without skipping short or grammatically correct sentences. Correct and explain grammar only in the English portions. Each comparison must be {"label":"Sentence 1","before":"exact learner sentence","after":"a grammatically correct, more natural sentence with the same meaning while retaining any Chinese text","isGrammarCorrect":false,"grammarIssue":"identify the exact English error, say No English grammar error, or explain that the sentence contains a Chinese placeholder","grammarExplanation":"plain-language explanation of why it is wrong and why the improved sentence works","grammarRule":"the relevant English grammar rule","grammarExample":"one new short example using the same rule"}. Set isGrammarCorrect true when no English grammar correction is required. Return grammarCorrections as an empty array to avoid duplicate sections. Include Grammar accuracy as one scoreDetails category.`:`Return grammarCorrections as an empty array.`;
    const contentType=state.practiceMode==='manuscript'?'This is a free-form speech manuscript with no question. Evaluate it as a standalone manuscript and improve its expression without inventing a prompt or changing its intended meaning.':'This is an answer to an impromptu speaking question.';
    let output;try{output=await callAgent(`${responseLanguageRule()} ${contentType} Create a detailed and practical speaking-coach report for the text below. Return only one JSON object. Required: overall, structure, detail, fluency (integer 0–100); strength, improve, summary; improvements (at least 3 items with title and detail); comparisons (${state.language==='en-US'?'one integrated item per sentence as defined below':'at least 4 sentence-level items formatted as {"label":"focus","before":"an exact sentence or phrase from the learner text","after":"its rewritten sentence or phrase"}. The before and after fields MUST be text, NEVER scores or numbers'}); rewritten (a complete improved 1–2 minute speech); scoreDetails (at least 5 items formatted as {"name":"category","before":65,"after":90,"beforeNote":"comment","afterNote":"comment"}; before and after MUST be integers only). Keep sentence rewrites exclusively in comparisons and numeric evaluations exclusively in scoreDetails; never duplicate or swap these schemas. improvedOverall (integer 0–100 only). ${grammarRequirement} Check factual and wording errors. Evaluate position, logic, accuracy, emotional impact, and closing strength. Text: ${text}`,project,'analysis');}catch(error){if(error.fallbackToBuiltin)return localProvider.analyze(text);throw error;}
    const r=extractJson(output); r._rawResponse=output; return normalizeCoachResult(r,text);
  }
};

async function analyzeScriptParagraphAI(script,paragraph,count){
  const project=getActiveProject(),language=script.language||state.language,brief=`Title: ${script.title}\nTopic: ${script.topic}\nPurpose: ${script.purpose}\nAudience: ${script.audience}\nTone: ${script.tone}\nLanguage: ${language}`;
  if(project.provider==='builtin'){const grammar=language==='en-US'?basicEnglishGrammarReview(paragraph.text):[];const base=paragraph.text.trim();return {overview:ui('這一段已清楚表達核心意思，可以再強化節奏、具體度與記憶點。','The paragraph communicates its core idea. It can be stronger with tighter rhythm, specificity, and a memorable line.'),suggestions:Array.from({length:count},(_,i)=>({label:ui(`版本 ${i+1}`,`Version ${i+1}`),style:[ui('清楚精煉','Clear and concise'),ui('自然有感染力','Natural and engaging'),ui('正式有說服力','Formal and persuasive')][i%3],text:base,rationale:ui('保留原意並讓句子更容易聆聽。','Preserves the meaning while making it easier to follow.')})),comparisons:grammar.map((g,i)=>({label:`Sentence ${i+1}`,before:g.original,after:g.corrected,isGrammarCorrect:g.isCorrect,grammarIssue:g.issue,grammarExplanation:g.explanation,grammarRule:g.rule,grammarExample:g.example}))};}
  const mixed=language==='en-US'?'The writer may use Chinese placeholders. Never translate them; preserve mixed Chinese-English text and correct grammar only in English portions.':'Use Traditional Chinese.';
  const output=await callAgent(`Improve one paragraph of a speech manuscript. ${mixed}\nSCRIPT BRIEF:\n${brief}\nReturn only JSON: {"overview":"brief diagnosis","suggestions":[exactly ${count} items as {"label":"version name","style":"distinct style","text":"complete improved paragraph","rationale":"why this version works"}],"comparisons":[one item for every source sentence as {"label":"Sentence 1","before":"exact source sentence","after":"improved sentence","isGrammarCorrect":true,"grammarIssue":"English grammar issue or none","grammarExplanation":"plain explanation","grammarRule":"rule","grammarExample":"new example"}]}. Keep the meaning and do not invent facts. SOURCE PARAGRAPH:\n${paragraph.text}`,project,'analysis');
  const result=extractJson(output);result._rawResponse=output;result.suggestions=Array.isArray(result.suggestions)?result.suggestions.slice(0,count):[];result.comparisons=Array.isArray(result.comparisons)?result.comparisons:[];return result;
}
async function reviewWholeScriptAI(script){const text=script.paragraphs.map((p,i)=>`${i+1}. ${p.text}`).join('\n\n'),project=getActiveProject();if(project.provider==='builtin')return {summary:ui('整體講稿已有基本架構。請檢查各段是否都服務同一個主旨，並讓開場與結尾彼此呼應。','The manuscript has a workable structure. Make sure every paragraph supports one central message and that the opening and closing echo each other.'),transitions:ui('在段落之間加入清楚的承接句。','Add clear transition sentences between paragraphs.'),repetition:ui('刪除重複觀點，只保留最有力的例子。','Remove repeated ideas and keep the strongest example.'),tone:ui('維持一致的語氣與稱呼。','Keep the tone and form of address consistent.'),opening:ui('開場先交代核心主張或問題。','Open with the central claim or question.'),closing:ui('結尾回扣主旨並留下可記憶的一句話。','Return to the main point and end with a memorable line.')};const output=await callAgent(`Review this complete speech manuscript without rewriting or changing any paragraph. Preserve Chinese-English mixed content and never translate it. Return only JSON with summary, transitions, repetition, tone, opening, closing, and recommendations (array of actionable strings). SCRIPT BRIEF: ${JSON.stringify({title:script.title,topic:script.topic,purpose:script.purpose,audience:script.audience,tone:script.tone})}\nMANUSCRIPT:\n${text}`,project);const result=extractJson(output);result._rawResponse=output;return result;}

function parseScore(value, fallback=0) { return CoachParsing.parseScore(value,fallback); }
function baseScoreForCategory(name,r) { return CoachParsing.baseScoreForCategory(name,r); }
function normalizeCoachResult(r,text='') { return CoachParsing.normalizeCoachResult(r,text); }
function renderCoachReport(r) {
  const saved = practiceRepository.getReadOnlySnapshot();
  r = normalizeCoachResult(r);
  const improvements = r.improvements.map(x => `<article class="improvement-item"><h4>${escapeHtml(x.title || '改善重點')}</h4><p>${escapeHtml(x.detail || '')}</p></article>`).join('');
  const comparisons = r.comparisons.map((x, i) => {
    const cardId = `${r._historyId || 'pending'}:${i}`;
    const added = saved.reviewCards?.some(c => c.id === cardId && c.status !== 'trashed');
    const hasGrammar = x.grammarIssue || x.grammarExplanation || x.grammarRule || x.grammarExample;
    return `\
<article class="comparison-card \
${hasGrammar ? x.isGrammarCorrect ? 'grammar-correct' : 'grammar-fix' : ''}\
"><div class="comparison-label"><span>\
${escapeHtml(x.label || '句子優化')}\
\
${hasGrammar ? ` · ${x.isGrammarCorrect ? '✓ Grammar correct' : 'Grammar note'}` : ''}\
</span><label class="review-toggle"><input type="checkbox" data-review-index="\
${i}\
" \
${added ? 'checked' : ''}\
> <span>\
${ui('加入複習', 'Add to review')}\
</span></label></div><div class="sentence-before"><span class="sentence-tag">\
${ui('原句', 'Before')}\
</span><span>\
${escapeHtml(x.before || '')}\
</span></div><div class="sentence-after"><span class="sentence-tag">\
${ui('改後', 'After')}\
</span><span>\
${escapeHtml(x.after || '')}\
</span></div>\
${hasGrammar ? `\
<dl class="grammar-explanation integrated-grammar">\
${x.grammarIssue ? `<div><dt>Grammar status</dt><dd>${escapeHtml(x.grammarIssue)}</dd></div>` : ''}\
\
${x.grammarExplanation ? `<div><dt>Why</dt><dd>${escapeHtml(x.grammarExplanation)}</dd></div>` : ''}\
\
${x.grammarRule ? `<div><dt>Grammar rule</dt><dd>${escapeHtml(x.grammarRule)}</dd></div>` : ''}\
\
${x.grammarExample ? `<div><dt>Another example</dt><dd>${escapeHtml(x.grammarExample)}</dd></div>` : ''}\
</dl>\
` : ''}\
</article>\
`;
  }).join('');
  const scores = r.scoreDetails.map(x => `\
<tr><td>\
${escapeHtml(x.name || '項目')}\
</td><td class="score-old">\
${finiteNumber(parseScore(x.before, r.overall))}\
\
${x.beforeNote ? `<span class="score-note" title="${escapeHtml(x.beforeNote)}">原稿說明</span>` : ''}\
</td><td class="score-arrow">→</td><td class="score-new">\
${finiteNumber(parseScore(x.after, r.improvedOverall))}\
\
${x.afterNote ? `<span class="score-note" title="${escapeHtml(x.afterNote)}">改後說明</span>` : ''}\
</td></tr>\
`).join('');
  $('#coachReport').innerHTML = `\
<section class="coach-section"><h3 class="coach-title"><span>👏</span> 教練總評</h3><p class="coach-summary">\
${escapeHtml(r.summary || '')}\
</p></section>\
${improvements ? `<section class="coach-section"><h3 class="coach-title"><span>🛠</span> 逐點改進</h3><div class="improvement-list">${improvements}</div></section>` : ''}\
\
${comparisons ? `\
<section class="coach-section"><h3 class="coach-title"><span>🔁</span> \
${state.language === 'en-US' ? 'Sentence Improvement & Grammar' : '原句與優化句對照'}\
</h3><div class="comparison-list">\
${comparisons}\
</div></section>\
` : ''}\
<section class="coach-section rewritten-section"><div class="rewritten-heading"><h3 class="coach-title"><span>🧩</span> 改進後的完整 1–2\
 分鐘稿</h3><div class="speech-actions"><button type="button" data-speech-play>▶ \
${ui('聆聽文章', 'Listen')}\
</button><button type="button" data-speech-stop disabled>■ \
${ui('停止', 'Stop')}\
</button></div></div><div class="speech-options"><label>\
${ui('語音', 'Voice')}\
<select data-speech-voice aria-label="\
${ui('選擇朗讀語音', 'Choose reading voice')}\
"><option value="">\
${ui('裝置預設語音', 'Device default')}\
</option></select></label><label>\
${ui('速度', 'Speed')}\
<select data-speech-rate aria-label="\
${ui('選擇朗讀速度', 'Choose reading speed')}\
"><option value="0.8">0.8×</option><option value="0.9">0.9×</option><option value="1">1.0×</option><option value="1.1">1.1×</optio\
n></select></label></div><p class="speech-note">\
${ui('自然度取決於裝置已安裝的語音；可嘗試名稱含 Natural、Enhanced 或 Premium 的語音。全程不呼叫 AI 或 API。',
 'Naturalness depends on voices installed on your device. Try a voice named Natural, Enhanced, or Premium. No AI or API call is made.')}\
</p><div class="rewritten-speech">\
${escapeHtml(r.rewritten || '')}\
</div></section>\
${scores ? `\
<section class="coach-section"><h3 class="coach-title"><span>🧮</span> 分項評分</h3><div class="score-comparison"><table class="score-\
table"><thead><tr><th>評分項目</th><th>原稿</th><th></th><th>改進後</th></tr></thead><tbody>\
${scores}\
</tbody></table></div><div class="overall-upgrade"><div><span>原稿</span> <b class="score-old">\
${finiteNumber(r.overall)}\
</b></div><span>→</span><div><span>改進稿</span> <b class="score-new">\
${finiteNumber(r.improvedOverall)}\
</b></div></div></section>\
` : ''}\
\
`;
  bindReviewToggles($('#coachReport'), r);
  bindSpeechControls($('#coachReport'));
  applyUiLanguage();
}

function resetSpeechControls(){
  if(!state.speechControls)return;
  const play=state.speechControls.querySelector('[data-speech-play]'),stop=state.speechControls.querySelector('[data-speech-stop]');
  if(play)play.textContent=`▶ ${ui('聆聽文章','Listen')}`;
  if(stop)stop.disabled=true;
  state.speechControls=null;state.speechUtterance=null;
}
function stopBrowserSpeech(){
  const queue=state.speechQueue;if(queue?.timeoutId)clearTimeout(queue.timeoutId);
  state.speechQueue=SpeechUtils.resetQueueState(queue);state.speechChunks=[];
  if('speechSynthesis' in window)window.speechSynthesis.cancel();resetSpeechControls();
}
function populateSpeechVoices(container,language){
  const select=container.querySelector('[data-speech-voice]');if(!select)return;
  const voices=window.speechSynthesis.getVoices().filter(voice=>SpeechUtils.voiceSupportsLanguage(voice,language)).sort((a,b)=>Number(String(b.lang).toLowerCase()===language.toLowerCase())-Number(String(a.lang).toLowerCase()===language.toLowerCase()));
  select.replaceChildren();const defaultOption=document.createElement('option');defaultOption.textContent=ui('裝置預設語音','Device default');select.append(defaultOption);
  voices.forEach(voice=>{const option=document.createElement('option');option.value=voice.voiceURI;option.textContent=`${voice.name} · ${voice.lang}${voice.localService?'':' · online'}`;select.append(option);});
  if(voices.some(voice=>voice.voiceURI===speechSettings.voiceURI))select.value=speechSettings.voiceURI;
}
function playNextSpeechChunk(){
  const queue=state.speechQueue;if(queue.stopped||queue.paused)return;
  const chunk=state.speechChunks[queue.index];if(!chunk){resetSpeechControls();state.speechChunks=[];state.speechQueue=SpeechUtils.resetQueueState(queue);return;}
  const utterance=new SpeechSynthesisUtterance(chunk.text),voice=SpeechUtils.selectVoice(window.speechSynthesis.getVoices(),chunk.language,speechSettings.voiceURI);utterance.lang=chunk.language;utterance.rate=chunk.rate;if(voice)utterance.voice=voice;
  const queueId=queue.id;let finished=false;state.speechUtterance=utterance;
  const advance=()=>{if(finished||state.speechQueue.id!==queueId||state.speechQueue.stopped)return;finished=true;state.speechQueue.index+=1;state.speechUtterance=null;if(state.speechQueue.paused)return;state.speechQueue.timeoutId=setTimeout(()=>{if(state.speechQueue.id===queueId){state.speechQueue.timeoutId=null;playNextSpeechChunk();}},chunk.pauseMs);};
  utterance.onend=advance;utterance.onerror=event=>{if(event.error!=='canceled'&&event.error!=='interrupted')advance();};window.speechSynthesis.speak(utterance);
}
function bindSpeechControls(container){
  const controls=container.querySelector('.speech-actions'),play=controls?.querySelector('[data-speech-play]'),stop=controls?.querySelector('[data-speech-stop]'),voiceSelect=container.querySelector('[data-speech-voice]'),rateSelect=container.querySelector('[data-speech-rate]');
  if(!controls||!play||!stop)return;
  if(!('speechSynthesis' in window)||!('SpeechSynthesisUtterance' in window)){play.disabled=true;play.textContent=ui('瀏覽器不支援播放','Playback unavailable');return;}
  const articleText=container.querySelector('.rewritten-speech')?.textContent.trim()||'',articleLanguage=CONFIG.languages[state.language]?state.language:'en-US';
  populateSpeechVoices(container,articleLanguage);window.speechSynthesis.addEventListener('voiceschanged',()=>populateSpeechVoices(container,articleLanguage),{once:true});
  rateSelect.value=String(speechSettings.rate);voiceSelect.onchange=()=>{speechSettings.voiceURI=voiceSelect.value;localStorage.setItem(SPEECH_SETTINGS_KEY,JSON.stringify(speechSettings));stopBrowserSpeech();};rateSelect.onchange=()=>{speechSettings.rate=Number(rateSelect.value);localStorage.setItem(SPEECH_SETTINGS_KEY,JSON.stringify(speechSettings));stopBrowserSpeech();};
  play.onclick=()=>{
    if(state.speechControls===controls&&!state.speechQueue.stopped){
      if(state.speechQueue.paused){state.speechQueue.paused=false;if(window.speechSynthesis.paused)window.speechSynthesis.resume();else playNextSpeechChunk();play.textContent=`Ⅱ ${ui('暫停','Pause')}`;}
      else{state.speechQueue.paused=true;if(state.speechQueue.timeoutId){clearTimeout(state.speechQueue.timeoutId);state.speechQueue.timeoutId=null;}window.speechSynthesis.pause();play.textContent=`▶ ${ui('繼續','Resume')}`;}
      return;
    }
    const text=container.querySelector('.rewritten-speech')?.textContent.trim();if(!text)return toast(ui('目前沒有可播放的文章','There is no article to play'));
    stopBrowserSpeech();speechSettings.voiceURI=voiceSelect.value;state.speechChunks=SpeechUtils.buildSpeechChunks(text,{language:articleLanguage,rate:Number(rateSelect.value)||.9});state.speechQueue=SpeechUtils.createQueueState(state.speechQueue.id+1);
    state.speechControls=controls;play.textContent=`Ⅱ ${ui('暫停','Pause')}`;stop.disabled=false;playNextSpeechChunk();
  };
  stop.onclick=stopBrowserSpeech;
}

function bindReviewToggles(container,result){container.querySelectorAll('[data-review-index]').forEach(input=>{input.onchange=()=>toggleReviewCard(result,Number(input.dataset.reviewIndex),input);});container.querySelectorAll('[data-grammar-review-index]').forEach(input=>{input.onchange=()=>toggleGrammarReviewCard(result,Number(input.dataset.grammarReviewIndex),input);});}
function toggleReviewCard(result, index, input) {
  const saved = practiceRepository.getReadOnlySnapshot();
  const historyId = result._historyId || state.currentHistoryId;
  if (!historyId) {
    input.checked = false;
    return toast(ui('請先完成並保存這次分析', 'Please finish and save this analysis first'));
  }
  const id = `${historyId}:${index}`;
  const existing = saved.reviewCards.find(c => c.id === id);
  if (input.checked && existing?.status === 'trashed') {
    restoreReviewCards([id]);
    return;
  }
  if (input.checked && !existing) {
    const outcome = practiceRepository.legacy.withDraft(saved => {
      const pair = result.comparisons[index];
      const history = saved.history.find(h => h.id === historyId),
        now = new Date().toISOString();
      saved.reviewCards.push({
        id,
        sourceHistoryId: historyId,
        comparisonIndex: index,
        language: history?.language || state.language,
        topic: history?.topic || state.topic,
        question: history?.question || '',
        label: pair.label || '',
        before: pair.before || '',
        after: pair.after || '',
        isGrammarCorrect: pair.isGrammarCorrect,
        grammarIssue: pair.grammarIssue || '',
        grammarExplanation: pair.grammarExplanation || '',
        grammarRule: pair.grammarRule || '',
        grammarExample: pair.grammarExample || '',
        tags: [],
        createdAt: now,
        updatedAt: now,
        dueAt: now,
        intervalDays: 0,
        easeFactor: 2.3,
        repetitions: 0,
        lapses: 0,
        lastRating: null,
        lastReviewedAt: null,
        status: 'active'
      });
      return true;
    });
    if (!outcome) return;
    toast(ui('已加入今日複習', 'Added to today’s review'));
  }
  if (!input.checked && existing) {
    if (existing.repetitions > 0 && !confirm(ui('這張卡已有複習紀錄，確定移到垃圾桶嗎？', 'This card has review history. Move it to trash?'))) {
      input.checked = true;
      return;
    }
    trashReviewCards([id]);
    return;
  }
  updateReviewBadge();
  renderReviewPage();
}
function toggleGrammarReviewCard(result, index, input) {
  const saved = practiceRepository.getReadOnlySnapshot();
  const historyId = result._historyId || state.currentHistoryId;
  if (!historyId) {
    input.checked = false;
    return toast(ui('請先完成並保存這次分析', 'Please finish and save this analysis first'));
  }
  const id = `${historyId}:grammar:${index}`;
  const existing = saved.reviewCards.find(card => card.id === id);
  const pair = result.grammarCorrections[index];
  const history = saved.history.find(item => item.id === historyId);
  if (input.checked && existing?.status === 'trashed') {
    restoreReviewCards([id]);
    return;
  }
  if (input.checked && !existing && pair) {
    const outcome = practiceRepository.legacy.withDraft(saved => {
      const now = new Date().toISOString();
      saved.reviewCards.push({
        id,
        sourceHistoryId: historyId,
        grammarIndex: index,
        language: 'en-US',
        topic: history?.topic || state.topic,
        question: history?.question || '',
        label: pair.isCorrect ? 'Grammar example' : pair.rule || 'Grammar correction',
        before: pair.original,
        after: pair.corrected,
        grammarExplanation: pair.explanation,
        grammarRule: pair.rule,
        tags: [],
        createdAt: now,
        updatedAt: now,
        dueAt: now,
        intervalDays: 0,
        easeFactor: 2.3,
        repetitions: 0,
        lapses: 0,
        lastRating: null,
        lastReviewedAt: null,
        status: 'active'
      });
      return true;
    });
    if (!outcome) return;
    toast('Added to today’s grammar review');
  }
  if (!input.checked && existing) {
    if (existing.repetitions > 0 && !confirm('This card has review history. Move it to trash?')) {
      input.checked = true;
      return;
    }
    trashReviewCards([id]);
    return;
  }
  updateReviewBadge();
  renderReviewPage();
}

function openHistoryDetail(index) {
  const saved = practiceRepository.getReadOnlySnapshot();
  const x = saved.history[index];
  if (!x) return;
  const m = {
    ...(x.metrics || {})
  };
  m._historyId = x.id;
  $('#historyDetailTitle').textContent = `${x.topic} · ${x.date}`;
  $('#historyDetailContent').innerHTML = `\
<p class="report-question">\
${escapeHtml(x.question)}\
</p><div class="report-scores">\
${[['整體', x.score], ['結構', m.structure], ['具體', m.detail], ['流暢', m.fluency]].map(([n, v]) => `<div class="report-score"><b>${v == null ? '--' : finiteNumber(v,
 '--')}</b><span>${n}</span></div>`).join('')}\
</div><h3>你的回答</h3><div class="report-answer">\
${escapeHtml(x.answer || '舊紀錄沒有保存逐字稿')}\
</div><div id="historyCoachReport" class="coach-report"></div>\
`;
  if (m.summary || m.rewritten) {
    const old = $('#coachReport');
    const target = $('#historyCoachReport');
    const originalId = old.id;
    old.id = 'coachReportCurrent';
    target.id = 'coachReport';
    renderCoachReport(m);
    target.id = 'historyCoachReport';
    old.id = originalId;
    bindReviewToggles(target, m);
  } else $('#historyCoachReport').innerHTML = `\
<div class="report-feedback"><article><h4>✓ 做得好的地方</h4><p>\
${escapeHtml(m.strength || '舊紀錄沒有保存這項回饋')}\
</p></article><article><h4>↗ 改善方式</h4><p>\
${escapeHtml(m.improve || '舊紀錄沒有保存這項回饋')}\
</p></article></div>\
`;
  if (m._rawResponse) $('#historyCoachReport').insertAdjacentHTML('beforeend',
 `<details class="raw-agent-response"><summary>查看 Agent 的完整原始回覆</summary><pre>${escapeHtml(m._rawResponse)}</pre></details>`);
  $('#historyDialog').showModal();
}

function persistAISettings() {
  if (!dataRecovery.isWriteBlocked(AI_CONFIG_KEY)) dataRecovery.write(AI_CONFIG_KEY, JSON.stringify(aiSettings));
}
function providerDefaults(provider){return provider==='openai'?{model:'gpt-5.4-mini',endpoint:'https://api.openai.com/v1/responses',transcriptionModel:'gpt-4o-mini-transcribe',transcriptionEndpoint:'https://api.openai.com/v1/audio/transcriptions'}:provider==='anthropic'?{model:'claude-sonnet-4-5',endpoint:'https://api.anthropic.com/v1/messages',transcriptionModel:'',transcriptionEndpoint:''}:provider==='compatible'?{model:'openai/gpt-4.1',endpoint:'https://models.github.ai/inference/chat/completions',transcriptionModel:'whisper-1',transcriptionEndpoint:''}:{model:'',endpoint:'',transcriptionModel:'',transcriptionEndpoint:''};}
const OPENAI_PRICING_URL='https://developers.openai.com/api/docs/pricing?latest-pricing=batch';
const CLAUDE_PRICING_URL='https://platform.claude.com/docs/en/about-claude/pricing';
const MODEL_OPTIONS={
  builtin:[['','內建教練（不使用模型）']],
  openai:[['gpt-5.6-sol','GPT-5.6 Sol'],['gpt-5.6-terra','GPT-5.6 Terra'],['gpt-5.6-luna','GPT-5.6 Luna'],['gpt-5.4','GPT-5.4'],['gpt-5.4-mini','GPT-5.4 mini'],['gpt-5.4-nano','GPT-5.4 nano'],['gpt-5.2','GPT-5.2'],['gpt-5.1','GPT-5.1'],['gpt-5','GPT-5'],['gpt-5-mini','GPT-5 mini'],['gpt-5-nano','GPT-5 nano'],['gpt-4.1','GPT-4.1'],['gpt-4.1-mini','GPT-4.1 mini'],['gpt-4.1-nano','GPT-4.1 nano'],['gpt-4o','GPT-4o'],['gpt-4o-mini','GPT-4o mini'],['o3','o3'],['o4-mini','o4-mini']],
  anthropic:[['claude-opus-4-6','Claude Opus 4.6'],['claude-sonnet-4-6','Claude Sonnet 4.6'],['claude-opus-4-5','Claude Opus 4.5'],['claude-sonnet-4-5','Claude Sonnet 4.5'],['claude-haiku-4-5','Claude Haiku 4.5'],['claude-opus-4-1','Claude Opus 4.1'],['claude-opus-4-0','Claude Opus 4'],['claude-sonnet-4-0','Claude Sonnet 4'],['claude-3-7-sonnet-latest','Claude Sonnet 3.7'],['claude-3-5-haiku-latest','Claude Haiku 3.5'],['claude-3-haiku-20240307','Claude Haiku 3']],
  compatible:[['openai/gpt-4.1','GitHub Models · GPT-4.1'],['openai/gpt-4.1-mini','GitHub Models · GPT-4.1 mini'],['meta/llama-4-scout-17b-16e-instruct','GitHub Models · Llama 4 Scout']]
};
const MODEL_PRICING={
  'gpt-5.6-sol':{input:5,cachedInput:.5,cacheWrite:6.25,output:30,longContext:{input:10,cachedInput:1,cacheWrite:12.5,output:45},provider:'OpenAI',url:OPENAI_PRICING_URL,note:'Standard · Short context'},
  'gpt-5.6-terra':{input:2,cachedInput:.2,cacheWrite:2.5,output:12,longContext:{input:4,cachedInput:.4,cacheWrite:5,output:18},provider:'OpenAI',url:OPENAI_PRICING_URL,note:'Standard · Short context'},
  'gpt-5.6-luna':{input:.2,cachedInput:.02,cacheWrite:.25,output:1.2,longContext:{input:.4,cachedInput:.04,cacheWrite:.5,output:1.8},provider:'OpenAI',url:OPENAI_PRICING_URL,note:'Standard · Short context'},
  'gpt-5.4':{input:2.5,output:15,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-5.4-mini':{input:.75,output:4.5,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-5.4-nano':{input:.2,output:1.25,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-5.2':{input:1.75,output:14,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-5.1':{input:1.25,output:10,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-5':{input:1.25,output:10,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-5-mini':{input:.25,output:2,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-5-nano':{input:.05,output:.4,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-4.1':{input:2,output:8,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-4.1-mini':{input:.4,output:1.6,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-4.1-nano':{input:.1,output:.4,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-4o':{input:2.5,output:10,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'gpt-4o-mini':{input:.15,output:.6,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'o3':{input:2,output:8,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'o4-mini':{input:1.1,output:4.4,provider:'OpenAI',url:OPENAI_PRICING_URL},
  'claude-opus-4-6':{input:5,output:25,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-sonnet-4-6':{input:3,output:15,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-opus-4-5':{input:5,output:25,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-sonnet-4-5':{input:3,output:15,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-haiku-4-5':{input:1,output:5,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-opus-4-1':{input:15,output:75,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-opus-4-0':{input:15,output:75,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-sonnet-4-0':{input:3,output:15,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-3-7-sonnet-latest':{input:3,output:15,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-3-5-haiku-latest':{input:.8,output:4,provider:'Anthropic',url:CLAUDE_PRICING_URL},
  'claude-3-haiku-20240307':{input:.25,output:1.25,provider:'Anthropic',url:CLAUDE_PRICING_URL}
};
function populateModelSelect(provider,currentModel=''){const select=$('#modelSelect'),options=MODEL_OPTIONS[provider]||[];select.innerHTML=options.map(([value,label])=>`<option value="${escapeHtml(value)}">${escapeHtml(label)} · ${escapeHtml(value||ui('免設定','No model required'))}</option>`).join('')+`<option value="__custom__">${ui('其他／自訂模型…','Other / custom model…')}</option>`;const known=options.some(([value])=>value===currentModel);select.value=known?currentModel:'__custom__';$('#modelInput').classList.toggle('hidden',known);$('#modelInput').value=known?'':currentModel;}
function selectedModel(){return $('#modelSelect').value==='__custom__'?$('#modelInput').value.trim():$('#modelSelect').value;}
function applySelectedModelPricing({preserveExisting=false}={}){const model=selectedModel(),pricing=MODEL_PRICING[model],input=$('#costInputRate'),output=$('#costOutputRate'),hint=$('#modelPricingHint');if(pricing){if(!preserveExisting||(!Number(input.value)&&!Number(output.value))){input.value=pricing.input;output.value=pricing.output;}hint.innerHTML=`${ui('已自動填入','Auto-filled from')} ${escapeHtml(pricing.provider)}${pricing.note?` · ${escapeHtml(pricing.note)}`:''} · <a href="${escapeHtml(safeUrl(pricing.url))}" target="_blank" rel="noopener">${ui('查看官方計價','Official pricing')}</a> · ${ui('仍可自行修改','You can edit these rates')}`;}else{if(!preserveExisting){input.value='';output.value='';}hint.textContent=model?ui('這個模型沒有可驗證的預設費率，請依供應商最新計價自行填寫。','No verified preset is available for this model. Enter the provider’s latest rates.'):ui('內建教練不會產生 API 費用。','The built-in coach has no API cost.');}renderApiUsageDashboard();}
function formatTokenCount(value){return new Intl.NumberFormat(state.language).format(finiteNumber(value));}
function filteredApiUsage() {
  const saved = practiceRepository.getReadOnlySnapshot();
  const period = $('#apiUsagePeriod')?.value || 'month',
    kind = $('#apiUsageKind')?.value || 'all',
    now = Date.now(),
    month = new Date().toISOString().slice(0, 7);
  return (saved.apiUsage || []).filter(item => {
    if (kind !== 'all' && (kind === 'agent'
      ? item.kind === 'transcription' : item.kind !== kind)) return false;
    if (period === 'month') return item.createdAt?.startsWith(month);
    if (period === 'all') return true;
    return now - new Date(item.createdAt).getTime() <= Number(period) * 86400000;
  });
}
function renderApiUsageDashboard() {
  const saved = practiceRepository.getReadOnlySnapshot();
  if (!ENABLE_BYOK) return renderSystemUsageDashboard();
  if (!$('#apiUsageList')) return;
  const all = saved.apiUsage || [],
    usage = filteredApiUsage(),
    month = new Date().toISOString().slice(0, 7),
    monthCost = all.filter(item => item.createdAt?.startsWith(month)).reduce((total, item) => total + finiteNumber(item.estimatedCost), 0),
    sum = key => usage.reduce((total, item) => total + finiteNumber(item[key]), 0),
    inputTokens = sum('inputTokens'),
    outputTokens = sum('outputTokens'),
    totalCost = sum('estimatedCost');
  $('#apiUsageCalls').textContent = formatTokenCount(usage.length);
  $('#apiUsageInputTokens').textContent = formatTokenCount(inputTokens);
  $('#apiUsageOutputTokens').textContent = formatTokenCount(outputTokens);
  $('#apiUsageTotalCost').textContent = `US$${finiteNumber(totalCost).toFixed(6)}`;
  $('#headerApiCost').textContent = `US$${finiteNumber(monthCost).toFixed(4)}`;
  $('#apiUsageList').innerHTML = usage.length ? usage.map(item => {
    const inputCost = finiteNumber(item.inputTokens) / 1e6 * finiteNumber(item.inputRate),
      outputCost = finiteNumber(item.outputTokens) / 1e6 * finiteNumber(item.outputRate),
      priced = item.priced || item.inputRate || item.outputRate,
      cost = value => priced ? `US$${finiteNumber(value).toFixed(6)}` : ui('未設定費率', 'No rate');
    return `\
<tr><td><strong>\
${escapeHtml(new Date(item.createdAt).toLocaleString(state.language))}\
</strong><small>\
${escapeHtml(item.projectName || '—')}\
 · \
${item.kind === 'transcription' ? ui('語音轉文字', 'Transcription') : ui('文字 Agent', 'Text agent')}\
</small></td><td><strong>\
${escapeHtml(item.model || item.provider || 'API')}\
</strong><small>\
${escapeHtml(item.provider || '')}\
</small></td><td><b>\
${cost(inputCost)}\
</b><small>\
${formatTokenCount(item.inputTokens)}\
 tokens × US$\
${finiteNumber(item.inputRate).toFixed(2)}\
/1M</small></td><td><b>\
${cost(outputCost)}\
</b><small>\
${formatTokenCount(item.outputTokens)}\
 tokens × US$\
${finiteNumber(item.outputRate).toFixed(2)}\
/1M</small></td><td class="api-ledger-total">\
${cost(finiteNumber(item.estimatedCost))}\
</td><td><span class="api-ledger-state \
${safeClass(item.status, ['success', 'error'], 'error')}\
">\
${item.status === 'success' ? ui('成功', 'Success') : ui('失敗', 'Failed')}\
</span>\
${item.error ? `<small class="api-call-error" title="${escapeHtml(item.error)}">${escapeHtml(item.error)}</small>` : ''}\
</td></tr>\
`;
  }).join('') : `<tr><td colspan="6" class="empty">${ui('這個期間還沒有 API 呼叫紀錄。', 'No API calls in this period.')}</td></tr>`;
}

function loadProjectCostRates(project){$('#costInputRate').value=project.inputTokenRate??'';$('#costOutputRate').value=project.outputTokenRate??'';applySelectedModelPricing({preserveExisting:true});}
function renderProjectSettings(){if(!ENABLE_BYOK)return renderManagedProjectSettings(true);const select=$('#projectSelect');select.innerHTML=aiSettings.projects.map(p=>`<option value="${escapeHtml(safeDataId(p.id))}">${escapeHtml(p.name)}</option>`).join('');select.value=aiSettings.activeId;loadProjectForm();const p=getActiveProject();$('#activeProjectLabel').textContent=p.name;}
function loadProjectForm(){if(!ENABLE_BYOK)return renderManagedProjectSettings(true);const p=aiSettings.projects.find(x=>x.id===$('#projectSelect').value)||getActiveProject();const defaults=providerDefaults(p.provider);$('#projectNameInput').value=p.name;$('#providerSelect').value=p.provider;populateModelSelect(p.provider,p.model||defaults.model||'');$('#endpointInput').value=p.endpoint||'';$('#apiKeyInput').value=p.apiKey||'';$('#transcriptionModeSelect').value=p.transcriptionMode||'browser';$('#transcriptionModelInput').value=p.transcriptionModel||defaults.transcriptionModel||'';$('#transcriptionEndpointInput').value=p.transcriptionEndpoint||defaults.transcriptionEndpoint||'';$('#smartCorrectionInput').checked=p.smartCorrection!==false;$('#promptInput').value=(state.language==='en-US'&&p.prompt===DEFAULT_PROMPT)?DEFAULT_PROMPT_EN:(p.prompt||ui(DEFAULT_PROMPT,DEFAULT_PROMPT_EN));loadProjectCostRates(p);syncTranscriptionQuickPicker();}
function saveProject(){if(!ENABLE_BYOK)return saveManagedProject();const id=$('#projectSelect').value;const p=aiSettings.projects.find(x=>x.id===id);if(!p)return;p.name=$('#projectNameInput').value.trim()||'未命名專案';p.provider=$('#providerSelect').value;p.model=selectedModel();p.endpoint=$('#endpointInput').value.trim();p.apiKey=$('#apiKeyInput').value.trim();p.transcriptionMode=$('#transcriptionModeSelect').value;p.transcriptionModel=$('#transcriptionModelInput').value.trim();p.transcriptionEndpoint=$('#transcriptionEndpointInput').value.trim();p.smartCorrection=$('#smartCorrectionInput').checked;p.prompt=$('#promptInput').value.trim()||DEFAULT_PROMPT;p.inputTokenRate=Math.max(0,Number($('#costInputRate').value)||0);p.outputTokenRate=Math.max(0,Number($('#costOutputRate').value)||0);aiSettings.activeId=id;persistAISettings();renderProjectSettings();syncTranscriptionQuickPicker();$('#settingsDialog').close();toast(`已啟用「${p.name}」`);}
function setConnectionTestStatus(type,title,detail){const box=$('#connectionTestStatus');box.className=`connection-test-status ${type}`;$('#connectionTestIcon').textContent=type==='success'?'✓':type==='error'?'!':'⋯';$('#connectionTestTitle').textContent=title;$('#connectionTestDetail').textContent=detail||'';}
async function testAgentConnection(){
  if(!ENABLE_BYOK)return;
  const btn=$('#testConnectionButton'),draft={name:$('#projectNameInput').value,provider:$('#providerSelect').value,model:selectedModel(),endpoint:$('#endpointInput').value.trim(),apiKey:$('#apiKeyInput').value.trim(),prompt:$('#promptInput').value,inputTokenRate:Math.max(0,Number($('#costInputRate').value)||0),outputTokenRate:Math.max(0,Number($('#costOutputRate').value)||0)};
  if(draft.provider==='builtin'){setConnectionTestStatus('success',ui('內建教練可以使用','Built-in coach is ready'),ui('內建模式不需要 API Key 或網路連線。','Built-in mode does not require an API key or network connection.'));return;}
  const missing=[!draft.apiKey&&'API Key',!draft.endpoint&&'Endpoint',!draft.model&&ui('模型','Model')].filter(Boolean);
  if(missing.length){setConnectionTestStatus('error',ui('設定尚未完成','Configuration is incomplete'),ui(`請先填寫：${missing.join('、')}`,`Please provide: ${missing.join(', ')}`));return;}
  btn.disabled=true;btn.textContent=ui('測試中⋯','Testing…');setConnectionTestStatus('testing',ui('正在測試 API 連線…','Testing API connection…'),ui('正在驗證 Endpoint、模型與 API Key，最多等待 20 秒。','Checking the endpoint, model, and API key. This can take up to 20 seconds.'));
  const startedAt=Date.now();
  try{await Promise.race([callAgent('Reply with only OK.',draft),new Promise((_,reject)=>setTimeout(()=>reject(new Error(ui('連線逾時（20 秒）','Connection timed out after 20 seconds'))),20000))]);const seconds=((Date.now()-startedAt)/1000).toFixed(1);setConnectionTestStatus('success',ui('API 連線成功','API connection successful'),ui(`API Key、Endpoint 與模型均可使用，回應時間 ${seconds} 秒。`,`The API key, endpoint, and model are working. Response time: ${seconds}s.`));}
  catch(error){setConnectionTestStatus('error',ui('API 連線失敗','API connection failed'),error.message||ui('發生未知錯誤，請檢查設定。','An unknown error occurred. Check your settings.'));}
  finally{btn.disabled=false;btn.textContent=ui('測試連線','Test connection');}
}
function setTranscriptionApiStatus(message,type=''){const el=$('#transcriptionApiStatus');if(!el)return;el.textContent=message;el.className=`transcription-api-status ${type}`.trim();}
function syncTranscriptionQuickPicker(){if(!ENABLE_BYOK)return syncManagedTranscriptionPicker();const p=getActiveProject();if($('#transcriptionModeQuick'))$('#transcriptionModeQuick').value=p.transcriptionMode||'browser';if((p.transcriptionMode||'browser')==='api')setTranscriptionApiStatus(ui(`API 模式已啟用：${p.transcriptionModel||'尚未設定模型'}`,`API mode enabled: ${p.transcriptionModel||'model not configured'}`));else setTranscriptionApiStatus(ui('目前使用瀏覽器即時辨識，不會呼叫 Audio API。','Browser live recognition is active. The Audio API will not be called.'));}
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
  $('#projectSelect').onchange = () => {
    loadProjectForm();
    $('#connectionTestStatus').classList.add('hidden');
  };
  $('#providerSelect').onchange = e => {
    const d = providerDefaults(e.target.value);
    populateModelSelect(e.target.value, d.model);
    applySelectedModelPricing();
    $('#endpointInput').value = d.endpoint;
    $('#connectionTestStatus').classList.add('hidden');
  };
  $('#modelSelect').onchange = e => {
    $('#modelInput').classList.toggle('hidden', e.target.value !== '__custom__');
    if (e.target.value === '__custom__') $('#modelInput').focus();
    applySelectedModelPricing();
    $('#connectionTestStatus').classList.add('hidden');
  };
  $('#newProjectButton').onclick = () => {
    const p = {
      id: `p_${Date.now()}`,
      name: '新 AI 專案',
      provider: 'openai',
      apiKey: '',
      prompt: DEFAULT_PROMPT,
      ...providerDefaults('openai')
    };
    aiSettings.projects.push(p);
    aiSettings.activeId = p.id;
    persistAISettings();
    renderProjectSettings();
  };
  $('#deleteProjectButton').onclick = () => {
    if (aiSettings.projects.length === 1) return toast('至少保留一個專案');
    aiSettings.projects = aiSettings.projects.filter(p => p.id !== $('#projectSelect').value);
    aiSettings.activeId = aiSettings.projects[0].id;
    persistAISettings();
    renderProjectSettings();
  };
  $('#saveProjectButton').onclick = saveProject;
  $('#toggleKeyButton').onclick = () => {
    const i = $('#apiKeyInput');
    i.type = i.type === 'password' ? 'text' : 'password';
    $('#toggleKeyButton').textContent = i.type === 'password' ? '顯示' : '隱藏';
  };
  $('#modelInput').onchange = () => applySelectedModelPricing();
  $('#testConnectionButton').onclick = testAgentConnection;
  ['costInputRate', 'costOutputRate'].forEach(id => $(`#${id}`).oninput = () => {
    const p = aiSettings.projects.find(item => item.id === $('#projectSelect').value);
    if (p) {
      p.inputTokenRate = Math.max(0, Number($('#costInputRate').value) || 0);
      p.outputTokenRate = Math.max(0, Number($('#costOutputRate').value) || 0);
      persistAISettings();
    }
    renderApiUsageDashboard();
  });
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

async function generatePractice() {
  const topic = $('#topicInput').value.trim();
  if (!topic) { toast('先寫下一個今天想聊的主題'); $('#topicInput').focus(); return; }
  state.topic = topic; state.index = 0;
  $('#generateButton').textContent = ui('正在想題目⋯','Creating questions…'); $('#generateButton').disabled = true;
  try { state.questions = await aiProvider.generateQuestions(topic, state.language, CONFIG.dailyGoal); } catch(e) { toast(`${ui('Agent 出題失敗','Agent question generation failed')}: ${e.message}`); $('#generateButton').innerHTML = `${ui('產生題目','Generate questions')} <span>→</span>`; $('#generateButton').disabled=false; return; }
  $('#generateButton').innerHTML = `${ui('產生題目','Generate questions')} <span>→</span>`; $('#generateButton').disabled = false;
  showQuestion(); $('#practicePanel').classList.remove('hidden'); $('#feedbackPanel').classList.add('hidden');
  $('#practicePanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function showQuestion() {
  resetRecorderForQuestion();
  $('#questionText').textContent = state.questions[state.index];
  $('#topicBadge').textContent = state.topic;
  $('#questionIndex').textContent = state.language==='en-US'?`Question ${state.index + 1} of ${state.questions.length}`:`第 ${state.index + 1} / ${state.questions.length} 題`;
  $('#transcript').value = ''; $('#charCount').textContent = state.language==='en-US'?'0 characters':'0 字';
  state.seconds = 0; $('#timer').textContent = '00:00';
}

function resetRecorderForQuestion() {
  discardApiRecording();
  WakeLock.release();
  if (state.recognition) { try { state.recognition.abort(); } catch {} }
  state.discardAudio=true;if(state.mediaRecorder&&state.mediaRecorder.state!=='inactive'){try{state.mediaRecorder.stop();}catch{}}stopMediaStream();state.audioChunks=[];
  state.isRecording=false; state.isPaused=false; clearInterval(state.timerId); state.timerId=null; state.seconds=0; state.recognition=null;
  $('#timer').textContent='00:00'; if($('#transcript')) $('#transcript').value=''; updateRecorderControls();
  $('#recordStatus').textContent=ui('點一下「繼續錄製」開始','Tap “Continue recording” to start');
}

function setupRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return null;
  const recognition = new SpeechRecognition();
  recognition.lang = CONFIG.languages[state.language].locale; recognition.continuous = true; recognition.interimResults = true;
  let lastInterim = '';
  recognition.onstart = () => { lastInterim=''; };
  recognition.onresult = event => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) state.browserFinalText += event.results[i][0].transcript;
      else interim += event.results[i][0].transcript;
    }
    lastInterim=interim;$('#transcript').value = state.browserFinalText + interim; updateCharCount();
  };
  recognition.onerror = e => {
    if (e.error === 'aborted') return;
    if (e.error === 'no-speech') { $('#recordStatus').textContent=ui('正在聽你說話⋯','Listening…'); return; }
    toast(ui('語音辨識暫時中斷，請按「繼續錄製」','Speech recognition paused. Tap “Continue recording”.')); pauseRecording();
  };
  recognition.onend = () => {
    if(state.recognition!==recognition)return;
    if(lastInterim){state.browserFinalText+=lastInterim;lastInterim='';$('#transcript').value=state.browserFinalText;updateCharCount();}
    if (!state.isRecording) return;
    $('#recordStatus').textContent=ui('正在保持錄音連線⋯','Keeping the recording active…');
    clearTimeout(state.recognitionRestartTimer);state.recognitionRestartTimer=setTimeout(() => {if(!state.isRecording||activeTranscriptionMode()!=='browser')return;try{const next=setupRecognition();if(!next)throw new Error('unsupported');state.recognition=next;next.start();$('#recordStatus').textContent=ui('正在聽你說話⋯','Listening…');}catch{pauseRecording();toast(ui('錄音已暫停，請再按一次繼續','Recording paused. Tap Continue again.'));}},180);
  };
  return recognition;
}

function activeTranscriptionMode(){const project=getActiveProject();return project.provider==='builtin'?'browser':project.transcriptionMode||'browser';}
let transcriptionQueue=Promise.resolve();
function queueAudioTranscription(blob,project,shouldUpload=()=>true){const run=async()=>await shouldUpload()?transcribeAudioBlobV2(blob,project):undefined;transcriptionQueue=transcriptionQueue.then(run,run);return transcriptionQueue;}
async function startApiRecording(){
  const project=getActiveProject();if(project.provider!=='system'&&(!project.apiKey||!project.transcriptionEndpoint||!project.transcriptionModel)){toast(ui('請先在 AI 專案設定完成 Audio-to-Text API','Configure the Audio-to-Text API in AI project settings first'));return false;}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast(ui('這個瀏覽器不支援音訊錄製','This browser does not support audio recording'));return false;}
  return beginApiSegment(project);
}
let apiRecordingSession = RecordingSession.create();
let apiCapture = null, apiStarting = null, apiGeneration = 0;
const apiSegments = new Map();
const apiUploadWaiters = new Set();

function renderApiInterrupted() {
  if (activeTranscriptionMode() !== 'api' || apiRecordingSession.status !== 'interrupted' || state.isRecording || document.visibilityState === 'hidden') return;
  $('#recordStatus').textContent = t('recording.interrupted', { time: formatTimer(apiRecordingSession.totalSeconds) });
}

function flushApiSegments() {
  if (document.visibilityState === 'hidden' || apiCapture) return;
  for (const wake of apiUploadWaiters) wake();
  apiUploadWaiters.clear();
  const pending = RecordingSession.takePending(apiRecordingSession);
  apiRecordingSession = pending.session;
  const generation = apiGeneration;
  for (const segment of pending.segments) {
    const audio = apiSegments.get(segment.sequence);
    apiSegments.delete(segment.sequence);
    if (audio) queueAudioTranscription(audio.blob, audio.project, () => {
      if (generation !== apiGeneration) return false;
      if (document.visibilityState !== 'hidden') return true;
      // Hold the queue in order until the next explicit Continue/Stop, or discard.
      return new Promise(resolve => apiUploadWaiters.add(() => {
        resolve(generation === apiGeneration && document.visibilityState !== 'hidden');
      }));
    })
      .finally(renderApiInterrupted).catch(() => {});
  }
}

function closeApiSegment(capture, action, stopRecorder = true) {
  if (!capture || capture.discarded || capture !== apiCapture) return;
  if (!capture.closed) {
    capture.closed = true; capture.action = action;
    const seconds = Math.max(0, state.seconds - capture.startSeconds);
    apiRecordingSession = action === 'stop' ? RecordingSession.stop(apiRecordingSession, seconds)
      : RecordingSession.interrupt(apiRecordingSession, seconds);
    state.isRecording = false; state.isPaused = true;
    clearInterval(state.timerId); state.timerId = null;
    WakeLock.release();
    if (stopRecorder && capture.recorder.state !== 'inactive') {
      try { capture.recorder.stop(); } catch { finishApiSegment(capture); }
    }
    capture.stream.getTracks().forEach(track => track.stop());
    updateRecorderControls();
  } else if (action === 'stop') {
    capture.action = action;
    apiRecordingSession = RecordingSession.stop(apiRecordingSession);
  }
  return capture.finished;
}

function finishApiSegment(capture) {
  if (capture.finalized) return;
  if (!capture.closed && !capture.discarded) closeApiSegment(capture, 'interrupted', false);
  capture.finalized = true;
  capture.stream.getTracks().forEach(track => track.stop());
  if (!capture.discarded && capture.generation === apiGeneration && capture.chunks.length) {
    const type = capture.recorder.mimeType || capture.chunks[0]?.type || 'audio/webm';
    apiSegments.set(capture.sequence, { blob: new Blob(capture.chunks, { type }), project: capture.project });
  }
  if (state.mediaRecorder === capture.recorder) state.mediaRecorder = null;
  if (state.mediaStream === capture.stream) state.mediaStream = null;
  if (apiCapture === capture) apiCapture = null;
  capture.resolve();
  if (!capture.discarded && capture.generation === apiGeneration) {
    if (capture.action === 'pause' || capture.action === 'stop') flushApiSegments();
    updateRecorderControls();
  }
}

function interruptApiRecording() {
  if (apiStarting) { apiStarting.cancelled = true; WakeLock.release(); }
  if (apiCapture) closeApiSegment(apiCapture, 'interrupted');
}

function discardApiRecording() {
  apiGeneration++;
  if (apiStarting) apiStarting.cancelled = true;
  apiStarting = null;
  const capture = apiCapture;
  if (capture) {
    capture.discarded = true;
    if (capture.recorder.state !== 'inactive') {
      try { capture.recorder.stop(); } catch { finishApiSegment(capture); }
    }
    capture.stream.getTracks().forEach(track => track.stop());
    if (state.mediaRecorder === capture.recorder) state.mediaRecorder = null;
    if (state.mediaStream === capture.stream) state.mediaStream = null;
    apiCapture = null;
  }
  apiSegments.clear(); apiRecordingSession = RecordingSession.create();
  for (const wake of apiUploadWaiters) wake();
  apiUploadWaiters.clear();
}

async function beginApiSegment(project) {
  if (apiStarting || document.visibilityState === 'hidden') return false;
  const ticket = { generation: apiGeneration, cancelled: false };
  apiStarting = ticket; updateRecorderControls();
  let stream;
  try {
    if (apiCapture) await apiCapture.finished;
    if (ticket.cancelled || ticket.generation !== apiGeneration || document.visibilityState === 'hidden') return false;
    flushApiSegments();
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (ticket.cancelled || ticket.generation !== apiGeneration || document.visibilityState === 'hidden') {
      stream.getTracks().forEach(track => track.stop()); return false;
    }
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(type => MediaRecorder.isTypeSupported?.(type)) || '';
    const recorder = new MediaRecorder(stream, SystemAI.recorderOptions(mimeType));
    const capture = { recorder, stream, project, chunks: [], startSeconds: state.seconds,
      sequence: apiRecordingSession.segments.length + 1, generation: apiGeneration };
    capture.finished = new Promise(resolve => { capture.resolve = resolve; });
    apiCapture = capture; state.mediaStream = stream; state.mediaRecorder = recorder; state.audioChunks = capture.chunks;
    recorder.ondataavailable = event => { if (!capture.discarded && event.data?.size) capture.chunks.push(event.data); };
    recorder.onstop = () => finishApiSegment(capture);
    recorder.onerror = () => { if (apiCapture === capture && !capture.closed) interruptApiRecording(); };
    for (const track of stream.getAudioTracks()) {
      for (const event of ['ended', 'mute']) track.addEventListener(event, () => {
        if (apiCapture === capture && !capture.closed) interruptApiRecording();
      });
    }
    recorder.start(500);
    apiRecordingSession = RecordingSession.resume(apiRecordingSession);
    WakeLock.acquire();
    return true;
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    if (ticket.generation === apiGeneration) {
      if (apiCapture && apiCapture.stream === stream) { apiCapture.resolve(); apiCapture = null; state.mediaRecorder = null; state.mediaStream = null; }
      $('#recordStatus').textContent = t('recording.startFailed');
      toast(t('recording.startFailed')); WakeLock.release();
    }
    return false;
  } finally {
    if (apiStarting === ticket) apiStarting = null;
    updateRecorderControls();
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') interruptApiRecording();
  else renderApiInterrupted();
});
window.addEventListener('pagehide', interruptApiRecording);

function stopMediaStream(){state.mediaStream?.getTracks().forEach(track=>track.stop());state.mediaStream=null;}
async function transcribeAudioBlob(blob,project){
  if (!ENABLE_BYOK || project.provider === 'system') return transcribeWithSystem(blob, project);
  state.isTranscribing=true;updateRecorderControls();$('#recordStatus').textContent=ui('正在透過 API 轉錄並補上標點⋯','Transcribing and adding punctuation with the API…');
  try{const type=blob.type||'audio/webm';const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';const form=new FormData();form.append('file',blob,`recording.${ext}`);form.append('model',project.transcriptionModel);form.append('prompt','Add natural punctuation and paragraph breaks. Preserve every spoken language exactly as spoken. Never translate. Chinese speech must remain Chinese, English speech must remain English, and mixed-language speech must remain mixed.');const response=await fetch(project.transcriptionEndpoint,{method:'POST',headers:{Authorization:`Bearer ${project.apiKey}`},body:form});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data?.error?.message||data?.message||`API ${response.status}`);const text=String(data.text||data.transcript||data.output_text||'').trim();if(!text)throw new Error(ui('API 沒有回傳逐字稿','The API returned no transcript'));const previous=$('#transcript').value.trim();$('#transcript').value=previous?`${previous}\n${text}`:text;updateCharCount();$('#recordStatus').textContent=ui('API 轉錄完成，可繼續錄製','API transcription complete. You can continue recording.');}catch(e){toast(`${ui('API 轉錄失敗','API transcription failed')}: ${e.message}`);$('#recordStatus').textContent=ui('轉錄失敗，可保留目前文字或重新錄製','Transcription failed. Keep the current text or record again.');}finally{state.isTranscribing=false;state.audioChunks=[];updateRecorderControls();}
}
async function polishTranscriptWithAgent(rawText,project){
  if(project.smartCorrection===false)return rawText;
  try{const instruction=`This is a raw multilingual speech-to-text transcript. Return only the cleaned transcript. Add natural punctuation and paragraph breaks and correct only obvious recognition errors or repeated fragments. Preserve the language of every phrase exactly: never translate Chinese into English or English into Chinese. If the speaker switches languages within a sentence, keep that mixed-language structure. Do not add ideas, remove meaning, summarize, or change the speaker's style.\n\nRAW TRANSCRIPT:\n${rawText}`;const polished=(await callAgent(instruction,project,'polish')).trim();if(!polished)return rawText;const rawCjk=(rawText.match(/[\u3400-\u9fff]/g)||[]).length,polishedCjk=(polished.match(/[\u3400-\u9fff]/g)||[]).length,rawLatin=(rawText.match(/[A-Za-z]/g)||[]).length,polishedLatin=(polished.match(/[A-Za-z]/g)||[]).length;if((rawCjk>3&&polishedCjk<rawCjk*.8)||(rawLatin>8&&polishedLatin<rawLatin*.8)){toast(ui('偵測到 Agent 可能改變原語言，已保留 Audio API 原始逐字稿','The Agent may have changed the spoken language, so the original Audio API transcript was kept.'));return rawText;}return polished;}catch(e){if(e.systemHandled)return rawText;toast(`${ui('Agent 智慧校正失敗，保留原始轉錄','Agent cleanup failed; keeping the raw transcript')}: ${e.message}`);return rawText;}
}
async function transcribeAudioBlobV2(blob,project){
  if (!ENABLE_BYOK || project.provider === 'system') return transcribeWithSystem(blob, project);
  state.isTranscribing=true;updateRecorderControls();setTranscriptionApiStatus(ui(`正在呼叫 Audio API：${project.transcriptionModel}`,`Calling Audio API: ${project.transcriptionModel}`),'calling');$('#recordStatus').textContent=ui('第一階段：正在進行 Audio-to-Text⋯','Stage 1: Audio-to-Text in progress…');
  try{const type=blob.type||'audio/webm';const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';const form=new FormData();form.append('file',blob,`recording.${ext}`);form.append('model',project.transcriptionModel);form.append('prompt','Use natural punctuation and preserve all spoken content. Automatically detect each spoken language. Never translate. Keep Chinese as Chinese, English as English, and preserve mixed Chinese-English sentences.');const startedAt=Date.now();const response=await fetch(project.transcriptionEndpoint,{method:'POST',headers:{Authorization:`Bearer ${project.apiKey}`},body:form});const data=await response.json().catch(()=>({}));const transcriptionError=data?.error?.message||data?.message||`HTTP ${response.status}`;recordApiUsage({...project,model:project.transcriptionModel},{usage:data?.usage,status:response.ok?'success':'error',error:response.ok?'':transcriptionError,kind:'transcription',startedAt});if(!response.ok)throw new Error(transcriptionError);const rawText=String(data.text||data.transcript||data.output_text||'').trim();if(!rawText)throw new Error(ui('Audio API 沒有回傳逐字稿','Audio API returned no transcript'));let finalText=rawText;if(project.smartCorrection!==false){$('#recordStatus').textContent=ui('第二階段：Agent 正在校正文字與標點⋯','Stage 2: Agent is correcting text and punctuation…');setTranscriptionApiStatus(ui(`Audio API 成功，正在使用 Agent 智慧校正⋯`,`Audio API succeeded; Agent cleanup in progress…`),'calling');finalText=await polishTranscriptWithAgent(rawText,project);}const previous=$('#transcript').value.trim();$('#transcript').value=previous?`${previous}\n${finalText}`:finalText;updateCharCount();const time=new Intl.DateTimeFormat(state.language,{hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date());setTranscriptionApiStatus(ui(`✓ Audio API 已成功調用 · ${project.transcriptionModel} · ${time} · ${((Date.now()-startedAt)/1000).toFixed(1)} 秒`,`✓ Audio API called successfully · ${project.transcriptionModel} · ${time} · ${((Date.now()-startedAt)/1000).toFixed(1)}s`),'success');$('#recordStatus').textContent=ui('智慧轉錄完成，可繼續錄製','Smart transcription complete. You can continue recording.');}catch(e){setTranscriptionApiStatus(`${ui('Audio API 調用失敗','Audio API call failed')}: ${e.message}`,'error');toast(`${ui('Audio-to-Text 失敗','Audio-to-Text failed')}: ${e.message}`);$('#recordStatus').textContent=ui('轉錄失敗，請檢查 Endpoint、模型與 API Key','Transcription failed. Check endpoint, model, and API key.');}finally{state.isTranscribing=false;state.audioChunks=[];updateRecorderControls();}
}
async function startRecording() {
  if (state.isRecording||apiStarting||(state.isTranscribing&&activeTranscriptionMode()!=='api')) return;
  const mode=activeTranscriptionMode();
  if(mode==='api'){const started=await startApiRecording();if(!started||apiRecordingSession.status!=='recording')return;}else{state.browserFinalText=$('#transcript').value;state.recognition = setupRecognition();if (!state.recognition) { toast(ui('這個瀏覽器不支援即時辨識，請改用 API 高品質轉錄','Live recognition is unavailable. Try API transcription.')); return; }try{state.recognition.start();}catch{return pauseRecording();}}
  const scrollPosition=window.scrollY; state.isRecording = true; state.isPaused = false; WakeLock.acquire(); updateRecorderControls(); $('#recordStatus').textContent = mode==='api'?ui('正在錄製音訊，暫停後會自動轉錄','Recording audio. It will transcribe when paused.'):ui('正在聽你說話⋯','Listening…');
  state.timerId = setInterval(() => { state.seconds++; $('#timer').textContent = formatTimer(state.seconds); }, 1000);requestAnimationFrame(()=>window.scrollTo({top:scrollPosition,behavior:'auto'}));
}
function pauseRecording() {
  WakeLock.release();
  if (!state.isRecording) return;
  const mode=activeTranscriptionMode();
  if(mode==='api')return closeApiSegment(apiCapture,'pause');
  state.isRecording = false; clearInterval(state.timerId);clearTimeout(state.recognitionRestartTimer);state.recognitionRestartTimer=null; state.timerId = null;state.isPaused = true;updateRecorderControls();
  if (state.recognition) { try { state.recognition.stop(); } catch {} }$('#recordStatus').textContent = ui('已暫停，可繼續錄製或重新開始','Paused. Continue recording or start over.');
}
function stopRecording() {
  if(activeTranscriptionMode()!=='api')return pauseRecording();
  WakeLock.release();
  if(apiStarting)apiStarting.cancelled=true;
  if(apiCapture)return closeApiSegment(apiCapture,'stop');
  apiRecordingSession=RecordingSession.stop(apiRecordingSession);
  flushApiSegments();
  updateRecorderControls();
}
function resumeRecording() { return startRecording(); }
function clearAnswer() { if (confirm(t('answer.clearConfirm'))) resetRecording(); }
function resetRecording() {
  discardApiRecording();
  WakeLock.release();
  clearTimeout(state.recognitionRestartTimer);state.recognitionRestartTimer=null;
  if (state.recognition) { try { state.recognition.abort(); } catch {} }
  state.discardAudio=true;if(state.mediaRecorder&&state.mediaRecorder.state!=='inactive'){try{state.mediaRecorder.stop();}catch{}}stopMediaStream();state.audioChunks=[];
  state.isRecording = false; state.isPaused = false; state.browserFinalText=''; clearInterval(state.timerId); state.timerId = null; state.seconds = 0;
  $('#timer').textContent = '00:00'; $('#transcript').value = ''; updateCharCount(); updateRecorderControls();
  $('#recordStatus').textContent = ui('內容已清除，點「繼續錄製」重新開始','Cleared. Tap “Continue recording” to start again.'); toast(ui('錄音與逐字稿已清除','Recording and transcript cleared'));
}
function updateRecorderControls() {
  $('#recordVisual').classList.toggle('recording', state.isRecording);
  $('#recordVisual').classList.toggle('paused', state.isPaused && !state.isRecording);
  $('#recordVisual').classList.toggle('transcribing',state.isTranscribing);
  $('#resumeRecordButton').disabled = state.isRecording||Boolean(apiStarting)||(state.isTranscribing&&activeTranscriptionMode()!=='api');
  $('#pauseRecordButton').disabled = !state.isRecording;
  $('#restartRecordButton').disabled=state.isTranscribing&&activeTranscriptionMode()!=='api';
  $('#stopRecordButton').classList.toggle('hidden', activeTranscriptionMode()!=='api'||apiRecordingSession.status!=='interrupted');
  $('#stopRecordButton').textContent = t('recording.finish');
  $('#stopRecordButton').onclick = stopRecording;
  renderApiInterrupted();
}
function updateCharCount() { $('#clearAnswerButton').textContent = t('answer.clear'); $('#clearAnswerButton').disabled = !$('#transcript').value.trim(); const n=$('#transcript').value.trim().length; $('#charCount').textContent = state.language==='en-US'?`${n} characters`:`${n} 字`; }

async function analyzeAnswer() {
  const text = $('#transcript').value.trim();
  const manuscriptTitle=$('#manuscriptTitleInput').value.trim();
  if(state.practiceMode==='manuscript'&&!manuscriptTitle){toast(ui('請先輸入演講標題，方便日後找到這筆紀錄','Enter a speech title so you can find this record later'));$('#manuscriptTitleInput').focus();return;}
  if(state.isTranscribing){toast(ui('請等待 API 完成轉錄','Please wait for API transcription to finish'));return;}
  if(state.isRecording&&activeTranscriptionMode()==='api'){pauseRecording();toast(ui('正在轉錄，完成後請再按一次分析','Transcribing now. Tap Analyze again when it finishes.'));return;}
  if (text.length < 15) { toast('回答再多一點，至少 15 個字才能分析'); return; }
  if (state.isRecording) stopRecording();
  const requestContext = practiceScriptActions.capture(null);
  $('#analyzeButton').textContent = ui('分析中⋯','Analyzing…'); $('#analyzeButton').disabled = true;
  let result; try { result = await aiProvider.analyze(text); } catch(e) { toast(`${ui('Agent 分析失敗','Agent analysis failed')}: ${e.message}`); $('#analyzeButton').textContent=analysisButtonLabel(); $('#analyzeButton').disabled=false; return; }
  $('#analyzeButton').textContent = analysisButtonLabel(); $('#analyzeButton').disabled = false;
  if (practiceScriptActions.discardIfStale(requestContext)) return;
  $('#overallScore').textContent = result.overall;
  ['structure','detail','fluency'].forEach(key => { $(`#${key}Score`).textContent = result[key]; $(`#${key}Bar`).style.width = `${result[key]}%`; });
  $('#strengthText').textContent = result.strength; $('#improveText').textContent = result.improve;
  const historyId=makeId('practice');state.currentHistoryId=historyId;result._historyId=historyId;
  const savedTitle=state.practiceMode==='manuscript'?manuscriptTitle:state.topic;
  practiceRepository.addHistory({ id:historyId, date:localDateKey(), completedAt:new Date().toISOString(), mode:state.practiceMode,
    language:state.language, title:state.practiceMode==='manuscript'?manuscriptTitle:'', topic:savedTitle,
    question:state.practiceMode==='manuscript'?ui('自由講稿','Free manuscript'):state.questions[state.index],
    answer:text, score:result.overall, metrics:result });
  renderCoachReport(result);
  $('#rawAgentResponse').textContent=result._rawResponse||ui('目前使用內建教練，沒有外部 API 原始回覆。','The built-in coach is active, so there is no external API response.');
  $('#feedbackPanel').classList.remove('hidden'); $('#feedbackPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  renderHistory(); updateStats(); renderCalendar(); updateReviewBadge();
}

function nextQuestion() {
  if (state.index < state.questions.length - 1) { state.index++; showQuestion(); $('#feedbackPanel').classList.add('hidden'); $('#practicePanel').scrollIntoView({ behavior:'smooth' }); }
  else { toast('今天的三題完成了，做得很好！'); $('#nextButton').textContent = '今日完成 ✓'; }
}

function calculateStreaks() {
  const saved = practiceRepository.getReadOnlySnapshot();
  return PracticeStats.calculateStreaks(saved.history);
}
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
  if (view === 'review') renderReviewPage();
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
  const lengths=[5,3,4,3,6,5,4,3,5,3,3,0,6,4];
  for(let number=1;number<=14;number++){
    const prefix=`guide.section${number}`,section=document.createElement('section');section.id=`guide-section-${number}`;section.className='topic-panel guide-section';
    const heading=text('h2',`${prefix}.title`);heading.textContent=`${number}. ${heading.textContent}`;section.append(heading);
    const item=document.createElement('li'),button=text('button',`${prefix}.title`);button.type='button';button.className='text-button';button.textContent=`${number}. ${button.textContent}`;button.onclick=()=>section.scrollIntoView({behavior:'smooth',block:'start'});item.append(button);contents.append(item);
    const list=(from,to,tag='ul')=>{const node=document.createElement(tag);for(let i=from;i<=to;i++)node.append(text('li',`${prefix}.item${i}`));section.append(node);};
    if(number===5){section.append(text('p',`${prefix}.intro`));list(1,2);section.append(text('p',`${prefix}.tips`));list(3,6);}
    else if(number===12){
      const questions=document.createElement('dl');
      for(let i=1;i<=12;i++)questions.append(text('dt',`${prefix}.question${i}`),text('dd',`${prefix}.answer${i}`));
      section.append(questions);
    }
    else list(1,lengths[number-1],number===2?'ol':'ul');
    sections.append(section);
  }
  $('#guideStart').onclick=()=>startPracticeFlow('question');
}

function trendEntries() {
  const saved = practiceRepository.getReadOnlySnapshot();
  return PracticeStats.trendEntries(saved.history, state.trendLanguage, state.trendPeriod);
}
function trendSvg(entries,series){const width=900,height=310,pad={l:48,r:24,t:24,b:48},innerW=width-pad.l-pad.r,innerH=height-pad.t-pad.b,x=i=>pad.l+(entries.length===1?innerW/2:i*innerW/(entries.length-1)),y=value=>finiteNumber(pad.t+(100-finiteNumber(value))*innerH/100);const grid=[0,25,50,75,100].map(v=>`<g><line x1="${pad.l}" y1="${y(v)}" x2="${width-pad.r}" y2="${y(v)}"/><text x="${pad.l-10}" y="${y(v)+4}" text-anchor="end">${v}</text></g>`).join('');const lines=series.map(item=>{const points=entries.map((entry,i)=>`${x(i)},${y(item.value(entry))}`).join(' '),dots=entries.map((entry,i)=>`<circle cx="${x(i)}" cy="${y(item.value(entry))}" r="4"><title>${escapeHtml(entry.date)} · ${escapeHtml(item.label)} ${finiteNumber(item.value(entry))}</title></circle>`).join('');return `<g class="chart-series ${safeClass(item.className,['series-overall','series-average','series-structure','series-detail','series-fluency'])}"><polyline points="${points}"/>${dots}</g>`;}).join('');const labels=entries.map((entry,i)=>entries.length>12&&i%Math.ceil(entries.length/8)!==0&&i!==entries.length-1?'':`<text class="chart-date" x="${x(i)}" y="${height-17}" text-anchor="middle">${escapeHtml(String(entry.date??'').slice(5).replace('-','/'))}</text>`).join('');return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g class="chart-grid">${grid}</g>${lines}${labels}</svg>`;}
function renderScoreTrends(){const entries=trendEntries(),chart=$('#scoreTrendChart'),metricChart=$('#metricTrendChart');if(!entries.length){$('#trendSummary').innerHTML='';const empty=`<div class="trend-empty"><span>↗</span><h2>${ui('還沒有可以繪製的成績','No scores to chart yet')}</h2><p>${ui('完成一次練習並取得 AI 評分後，成長曲線就會從這裡開始。','Complete a scored practice to start your growth chart.')}</p><button class="primary" type="button" data-start-practice>${ui('開始第一次練習','Start practicing')}</button></div>`;chart.innerHTML=empty;metricChart.innerHTML=empty;document.querySelectorAll('[data-start-practice]').forEach(b=>b.onclick=()=>startPracticeFlow('question'));return;}const scores=entries.map(x=>finiteNumber(x.score)),average=finiteNumber(Math.round(scores.reduce((a,b)=>a+b,0)/scores.length)),first=scores[0],latest=scores.at(-1),change=finiteNumber(latest-first),best=Math.max(...scores);$('#trendSummary').innerHTML=[[latest,ui('最新分數','Latest score')],[`${change>=0?'+':''}${change}`,ui('期間成長','Change')],[average,ui('平均分數','Average')],[best,ui('最佳表現','Personal best')]].map(([v,n],i)=>`<article class="stat-card ${i===1?(change>=0?'positive':'negative'):''}"><b>${typeof v==='number'?finiteNumber(v):escapeHtml(v)}</b><span>${escapeHtml(n)}</span></article>`).join('');chart.innerHTML=trendSvg(entries,[{label:ui('整體分數','Overall'),className:'series-overall',value:x=>finiteNumber(x.score)},{label:ui('平均分數','Average'),className:'series-average',value:()=>average}]);metricChart.innerHTML=trendSvg(entries,[{label:ui('結構清晰','Structure'),className:'series-structure',value:x=>x.metrics?.structure??x.score},{label:ui('內容具體','Detail'),className:'series-detail',value:x=>x.metrics?.detail??x.score},{label:ui('表達流暢','Fluency'),className:'series-fluency',value:x=>x.metrics?.fluency??x.score}]);chart.setAttribute('aria-label',ui(`最近 ${entries.length} 次練習，最新 ${latest} 分，平均 ${average} 分`,`Last ${entries.length} practices: latest ${latest}, average ${average}`));}

function changePracticeLanguage(language,{announce=false,persistLanguage=true}={}){
  if(!CONFIG.languages[language])return;
  state.language=language;
  if(persistLanguage)localStorage.setItem(UI_LANGUAGE_KEY,state.language);
  $('#languageSelect').value=state.language;
  I18n.setLocale(state.language);
  window.tableTopicsCloud?.refreshUi?.();
  if(state.isRecording)pauseRecording();
  updateTodayLabel();renderSuggestions();updateStats();renderHistory();renderCalendar();renderReviewPage();renderGuide();applyUiLanguage();
  if(announce)toast(ui('練習語言已切換','Practice language changed'));
}

function startPracticeFlow(mode,options={}){
  if(mode==='review'){goToView('review');return;}
  const practiceMode=mode==='manuscript'?'manuscript':'question',language=options.language||state.language,languageChanged=language!==state.language;
  changePracticeLanguage(language);setPracticeMode(practiceMode);
  if(options.resetDraft&&languageChanged){
    state.modeDrafts.question={topic:'',questions:[],index:0,text:''};state.topic='';state.questions=[];state.index=0;
    $('#topicInput').value='';$('#transcript').value='';$('#practicePanel').classList.add('hidden');updateCharCount();
  }
  goToView('practice');
}

function filteredHistory(language = state.calendarLanguage) {
  const saved = practiceRepository.getReadOnlySnapshot();
  return PracticeStats.filteredHistory(saved.history, language);
}
function renderCalendar(){if(!$('#calendarGrid'))return;const entries=filteredHistory();const {current,longest}=calculateStreaks();const monthStart=state.calendarMonth;const monthKey=`${monthStart.getFullYear()}-${String(monthStart.getMonth()+1).padStart(2,'0')}`;const monthEntries=entries.filter(x=>x.date.startsWith(monthKey));const activeDays=new Set(monthEntries.map(x=>x.date)).size;const avg=monthEntries.length?Math.round(monthEntries.reduce((s,x)=>s+(finiteNumber(x.score)),0)/monthEntries.length):0;$('#calendarStats').innerHTML=[[ui('本月練習','This month'),monthEntries.length],[ui('有效天數','Active days'),activeDays],[ui('目前連續','Current streak'),current],[ui('最長連續','Best streak'),longest]].map(([n,v])=>`<article class="stat-card"><b>${typeof v==='number'?finiteNumber(v):escapeHtml(v)}</b><span>${escapeHtml(n)}</span></article>`).join('');$('#calendarMonthLabel').textContent=new Intl.DateTimeFormat(state.language,{year:'numeric',month:'long'}).format(monthStart);const first=new Date(monthStart);const mondayOffset=(first.getDay()+6)%7;const gridStart=new Date(first);gridStart.setDate(first.getDate()-mondayOffset);const counts={};entries.forEach(x=>counts[x.date]=(counts[x.date]||0)+1);$('#calendarGrid').innerHTML=Array.from({length:42},(_,i)=>{const d=new Date(gridStart);d.setDate(gridStart.getDate()+i);const key=localDateKey(d),count=counts[key]||0;const heat=count?`heat-${Math.min(4,count)}`:'';return `<button class="calendar-day ${d.getMonth()!==monthStart.getMonth()?'outside':''} ${key===localDateKey()?'today':''} ${heat}" data-date="${key}"><span>${d.getDate()}</span>${count?`<span class="day-count">${count}</span>`:''}</button>`}).join('');$('#calendarGrid').querySelectorAll('[data-date]').forEach(b=>b.onclick=()=>openDayDetail(b.dataset.date,b));}
function openDayDetail(date, button) {
  const saved = practiceRepository.getReadOnlySnapshot();
  document.querySelectorAll('.calendar-day').forEach(x => x.classList.remove('selected'));
  button.classList.add('selected');
  const entries = saved.history.filter(x => x.date === date && (state.calendarLanguage === 'all' || x.language === state.calendarLanguage));
  const zh = entries.filter(x => x.language === 'zh-TW').length,
    en = entries.filter(x => x.language === 'en-US').length;
  $('#dayDetailTitle').textContent = new Intl.DateTimeFormat(state.language, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long'
  }).format(new Date(`${date}T12:00:00`));
  $('#dayDetailContent').innerHTML = `\
<div class="day-language-summary"><span class="language-count">中文 \
${zh}\
</span><span class="language-count">English \
${en}\
</span></div><div class="day-practice-list">\
${entries.length ? entries.map(x => `\
<article class="day-practice" data-history-id="\
${escapeHtml(safeDataId(x.id))}\
"><h4>\
${escapeHtml(x.topic)}\
</h4><p>\
${escapeHtml(x.question)}\
 · \
${finiteNumber(x.score)}\
/100</p></article>\
`).join('') : `<p class="empty">${ui('這一天沒有練習紀錄。', 'No practice recorded on this day.')}</p>`}\
</div>\
`;
  $('#dayDetailPanel').classList.remove('hidden');
  $('#dayDetailContent').querySelectorAll('[data-history-id]').forEach(el => el.onclick = () => {
    const i = saved.history.findIndex(x => x.id === el.dataset.historyId);
    openHistoryDetail(i);
  });
}

function dueCards() {
  const saved = practiceRepository.getReadOnlySnapshot();
  return ReviewCards.dueCards(saved.reviewCards, state.reviewLanguage, () => Date.now());
}
function updateReviewBadge() {
  const saved = practiceRepository.getReadOnlySnapshot();
  const count = saved.reviewCards.filter(c => c.status === 'active' && new Date(c.dueAt).getTime() <= Date.now()).length;
  $('#dueReviewCount').textContent = count;
  $('#homeDueReviewCount').textContent = count;
  $('#mobileDueCount').textContent = count;
  $('#mobileDueCount').style.display = count ? 'grid' : 'none';
}
function renderReviewGrammar(card){if(!card.grammarIssue&&!card.grammarExplanation&&!card.grammarRule&&!card.grammarExample)return '';return `<div class="review-grammar-note"><h4>${card.isGrammarCorrect?'✓ Grammar correct':'📘 Original grammar note'}</h4>${card.grammarIssue?`<p><b>What was wrong:</b> ${escapeHtml(card.grammarIssue)}</p>`:''}${card.grammarExplanation?`<p><b>Why:</b> ${escapeHtml(card.grammarExplanation)}</p>`:''}${card.grammarRule?`<p><b>Rule:</b> ${escapeHtml(card.grammarRule)}</p>`:''}${card.grammarExample?`<p><b>Example:</b> ${escapeHtml(card.grammarExample)}</p>`:''}</div>`;}
function renderReviewPage() {
  const saved = practiceRepository.getReadOnlySnapshot();
  if (!$('#reviewSession')) return;
  const due = dueCards();
  const completedToday = saved.reviewEvents.filter(e => localDateKey(e.reviewedAt) === localDateKey()).length;
  $('#reviewSummary').innerHTML = [[t('review.dueToday'), due.length], [t('review.completedToday'), completedToday], [t('review.totalCards'),
 saved.reviewCards.filter(c => c.status === 'active').length]].map(([n,
 v]) => `<article class="stat-card"><b>${typeof v === 'number' ? finiteNumber(v) : escapeHtml(v)}</b><span>${escapeHtml(n)}</span></article>`).join('');
  const card = due[0];
  if (!card) {
    $('#reviewSession').innerHTML = `<div class="review-empty"><div style="font-size:42px">✓</div><h2>${t('review.doneToday')}</h2><p>${t('review.newCards')}</p></div>`;
  } else {
    $('#reviewSession').innerHTML = `\
<div class="review-card-header"><span>\
${escapeHtml(card.topic || t('review.speakingPractice'))}\
</span><span>\
${due.length}\
 \
${t('review.dueUnit')}\
</span></div><p>\
${escapeHtml(card.question || '')}\
</p><div class="review-prompt">\
${escapeHtml(card.before)}\
</div>\
${ReviewCardPresentation.translationMetaHtml(card, translationPresentationLabels())}\
${state.reviewRevealed ? `\
<div class="review-answer"><small>\
${t('review.suggested')}\
</small><p>\
${escapeHtml(card.after)}\
</p></div>\
${ReviewCardPresentation.translationNoteHtml(card, translationPresentationLabels())}\
${renderReviewGrammar(card)}\
<div class="rating-row"><button class="rating-button rating-again" data-rating="again">\
${t('review.again')}\
<small>10 min</small></button><button class="rating-button rating-hard" data-rating="hard">\
${t('review.hard')}\
<small>1+ day</small></button><button class="rating-button rating-good" data-rating="good">\
${t('review.good')}\
<small>1–3 days</small></button><button class="rating-button rating-easy" data-rating="easy">\
${t('review.easy')}\
<small>4+ days</small></button></div>\
` : `<button class="primary reveal-button" id="revealAnswerButton">${t('review.reveal')}</button>`}\
\
`;
    if (state.reviewRevealed) $('#reviewSession').querySelectorAll('[data-rating]').forEach(b => b.onclick = () => rateReview(card, b.dataset.rating));else $('#revealAnswerButton').onclick = () => {
      state.reviewRevealed = true;
      renderReviewPage();
    };
  }
  renderReviewLibrary();
}
function rateReview(card, rating) {
  practiceRepository.legacy.withDraft(saved => {
    const current = saved.reviewCards.find(item => item.id === card.id);
    if (!current) return;
    const before = ReviewCards.rateReview(current, rating, () => Date.now());
    saved.reviewEvents.push({
      id: makeId('review'),
      cardId: current.id,
      rating,
      reviewedAt: current.lastReviewedAt,
      previousIntervalDays: before,
      nextDueAt: current.dueAt
    });
  });
  state.reviewRevealed = false;
  updateReviewBadge();
  renderReviewPage();
}
function reviewStatusLabel(status){return ReviewCards.reviewStatusLabel(status,ui);}
function safeDateText(value,includeTime=false){if(!value)return ui('尚無','None');const date=new Date(value);if(Number.isNaN(date.getTime()))return ui('尚無','None');return new Intl.DateTimeFormat(state.language,includeTime?{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}:{year:'numeric',month:'short',day:'numeric'}).format(date);}
function cardMastery(card){return ReviewCards.cardMastery(card);}
function reviewLanguageNames() {
  return {
    'zh-TW': t('translation.language.zhTW'), 'en-US': t('translation.language.enUS'),
    'ja-JP': t('translation.language.jaJP'), ar: t('translation.language.ar'),
  };
}
function translationPresentationLabels() {
  return {
    languageLabel: code => ReviewCardPresentation.languageLabel(code, reviewLanguageNames()),
    styleLabel: style => t(`translation.style.${style}`), noteLabel: t('translation.note'),
  };
}
function filteredLibraryCards() {
  const saved = practiceRepository.getReadOnlySnapshot();
  return ReviewCards.filteredLibraryCards(saved.reviewCards, state);
}
function cardReviewTimeline(card) {
  const saved = practiceRepository.getReadOnlySnapshot();
  const events = saved.reviewEvents.filter(event => event.cardId === card.id).sort((a, b) => new Date(b.reviewedAt) - new Date(a.reviewedAt));
  return events.length ? `\
<ol class="library-timeline">\
${events.map(event => `\
<li><time>\
${escapeHtml(safeDateText(event.reviewedAt, true))}\
</time><b>\
${escapeHtml(event.rating || '')}\
</b><span>\
${ui('下次', 'Next')}\
: \
${escapeHtml(safeDateText(event.nextDueAt))}\
</span></li>\
`).join('')}\
</ol>\
` : `<p class="empty">${ui('尚未進行複習。', 'No review history yet.')}</p>`;
}
function renderLibraryCard(card) {
  const selected = state.librarySelected.has(card.id);
  const language = ReviewCardPresentation.languageLabel(card.language, reviewLanguageNames());
  const sourceLabel = ReviewCardPresentation.translationSourceLabel(card, t('translation.source'));
  const cardLabel = card.sourceType === 'translation'
    ? t(`translation.style.${card.translationStyle}`) : card.label || card.topic || ui('未命名卡片', 'Untitled card');
  const note = card.translationNote
    ? `<div class="translation-library-note"><h4>${escapeHtml(t('translation.note'))}</h4><p>${escapeHtml(card.translationNote)}</p></div>`
    : '';
  const actions = card.status === 'trashed'
    ? `<button type="button" data-library-restore="${escapeHtml(safeDataId(card.id))}">${ui('復原', 'Restore')}</button>
      <button type="button" class="danger-text" data-library-delete="${escapeHtml(safeDataId(card.id))}">${ui('永久刪除', 'Delete permanently')}</button>`
    : `<button type="button" data-library-edit="${escapeHtml(safeDataId(card.id))}">${ui('編輯', 'Edit')}</button>
      <button type="button" data-library-toggle-status="${escapeHtml(safeDataId(card.id))}">${card.status === 'archived' ? ui('重新啟用', 'Activate') : ui('封存', 'Archive')}</button>
      <button type="button" class="danger-text" data-library-trash="${escapeHtml(safeDataId(card.id))}">${ui('移到垃圾桶', 'Move to trash')}</button>`;
  return `<article class="library-card-rich ${selected ? 'selected' : ''}">
    <div class="library-card-select"><input type="checkbox" data-library-select="${escapeHtml(safeDataId(card.id))}"
      ${selected ? 'checked' : ''} aria-label="${escapeHtml(ui('選取卡片', 'Select card'))}"></div>
    <div class="library-card-main">
      <div class="library-card-head"><div>
        <span class="library-status status-${safeClass(card.status, ['active', 'archived', 'trashed'], 'active')}">${reviewStatusLabel(card.status)}</span>
        <strong>${escapeHtml(cardLabel)}</strong> ${sourceLabel}
      </div><span class="language-count">${escapeHtml(language)}</span></div>
      <div class="library-sentence-pair">
        <p><small>${ui('原句', 'Before')}</small>${escapeHtml(card.before || '')}</p>
        <p><small>${ui('改善句', 'After')}</small>${escapeHtml(card.after || '')}</p>
      </div>
      ${card.tags?.length ? `<div class="library-tags">${card.tags.map(tag =>
    `<span>${escapeHtml(tag)}</span>`).join('')}</div>` : ''}
      <div class="library-card-meta">
        <span>${ui('加入', 'Added')} ${escapeHtml(safeDateText(card.createdAt))}</span>
        <span>${ui('下次複習', 'Next review')} ${escapeHtml(safeDateText(card.dueAt))}</span>
        <span>${ui('最後複習', 'Last reviewed')} ${escapeHtml(safeDateText(card.lastReviewedAt))}</span>
        <span>${ui('熟練度', 'Mastery')} ${finiteNumber(cardMastery(card))}%</span>
        ${card.sourceType === 'script' ? `<span>${card.sourceDeleted
    ? ui('講稿來源已刪除', 'Manuscript source deleted') : ui('來自講稿', 'From manuscript')}</span>` : ''}
      </div>
      <details class="library-card-details">
        <summary>${ui('查看完整內容與複習紀錄', 'View details and review history')}</summary>
        <div class="library-detail-grid">
          <div><h4>${ui('來源題目', 'Source question')}</h4>
            <p>${escapeHtml(card.question || ui('沒有保存題目', 'No saved question'))}</p></div>
          ${note}
          <div><h4>${ui('排程資料', 'Schedule')}</h4>
            <p>${ui('間隔', 'Interval')}: ${finiteNumber(card.intervalDays || 0)}
              ${ui('天', 'days')} · ${ui('複習次數', 'Reviews')}: ${finiteNumber(card.repetitions || 0)} ·
              ${ui('失誤', 'Lapses')}: ${finiteNumber(card.lapses || 0)}</p></div>
          <div class="full-detail"><h4>${ui('複習時間軸', 'Review timeline')}</h4>
            ${cardReviewTimeline(card)}</div>
        </div>
      </details>
      <div class="library-card-actions">${actions}</div>
    </div>
  </article>`;
}
function renderReviewLibrary(){const cards=filteredLibraryCards(),pages=Math.max(1,Math.ceil(cards.length/state.libraryPageSize));state.libraryPage=Math.min(state.libraryPage,pages);const start=(state.libraryPage-1)*state.libraryPageSize,pageCards=cards.slice(start,start+state.libraryPageSize),trashMode=state.libraryStatus==='trashed';$('#libraryResultCount').textContent=ui(`共 ${cards.length} 張`,` ${cards.length} cards`);$('#reviewLibrary').innerHTML=pageCards.length?pageCards.map(renderLibraryCard).join(''):`<p class="empty library-empty">${ui('找不到符合條件的複習卡。','No review cards match these filters.')}</p>`;$('#libraryPagination').innerHTML=pages>1?`<button type="button" data-library-page="${finiteNumber(Math.max(1,state.libraryPage-1))}" ${state.libraryPage===1?'disabled':''}>←</button><span>${finiteNumber(state.libraryPage)} / ${finiteNumber(pages)}</span><button type="button" data-library-page="${finiteNumber(Math.min(pages,state.libraryPage+1))}" ${state.libraryPage===pages?'disabled':''}>→</button>`:'';document.querySelectorAll('.library-live-action').forEach(element=>element.classList.toggle('hidden',trashMode));document.querySelectorAll('.library-trash-action').forEach(element=>element.classList.toggle('hidden',!trashMode));$('#emptyTrashButton').classList.toggle('hidden',!trashMode||!cards.length);bindLibraryActions(pageCards);updateLibrarySelection(pageCards);}
function bindLibraryActions(pageCards) {
  $('#reviewLibrary').querySelectorAll('[data-library-select]').forEach(input => input.onchange = () => {
    input.checked ? state.librarySelected.add(input.dataset.librarySelect) : state.librarySelected.delete(input.dataset.librarySelect);
    renderReviewLibrary();
  });
  $('#reviewLibrary').querySelectorAll('[data-library-edit]').forEach(button => button.onclick = () => openLibraryEditor(button.dataset.libraryEdit));
  $('#reviewLibrary').querySelectorAll('[data-library-trash]').forEach(button => button.onclick = () => trashReviewCards([button.dataset.libraryTrash]));
  $('#reviewLibrary').querySelectorAll('[data-library-restore]').forEach(button => button.onclick = () => restoreReviewCards([button.dataset.libraryRestore]));
  $('#reviewLibrary').querySelectorAll('[data-library-delete]').forEach(button => button.onclick = () => permanentlyDeleteCards([button.dataset.libraryDelete]));
  $('#reviewLibrary').querySelectorAll('[data-open-source-script]').forEach(button => button.onclick = () => {
    state.scriptStatus = 'active';
    $('#scriptStatusFilter').value = 'active';
    goToView('script');
    openScript(button.dataset.openSourceScript);
  });
  $('#reviewLibrary').querySelectorAll('[data-library-toggle-status]').forEach(button => button.onclick = () => {
    practiceRepository.legacy.withDraft(saved => {
      const card = saved.reviewCards.find(item => item.id === button.dataset.libraryToggleStatus);
      if (card) {
        card.status = card.status === 'archived' ? 'active' : 'archived';
        card.updatedAt = new Date().toISOString();
      }
    });
    renderReviewPage();
  });
  $('#libraryPagination').querySelectorAll('[data-library-page]').forEach(button => button.onclick = () => {
    state.libraryPage = Number(button.dataset.libraryPage);
    renderReviewLibrary();
  });
}
function updateLibrarySelection(pageCards=filteredLibraryCards().slice((state.libraryPage-1)*state.libraryPageSize,state.libraryPage*state.libraryPageSize)){const selected=state.librarySelected.size;$('#librarySelectedCount').textContent=ui(`已選 ${selected} 張`,`${selected} selected`);$('#librarySelectPage').checked=pageCards.length>0&&pageCards.every(card=>state.librarySelected.has(card.id));$('#librarySelectPage').indeterminate=pageCards.some(card=>state.librarySelected.has(card.id))&&!$('#librarySelectPage').checked;document.querySelectorAll('#libraryBulkbar button:not(#emptyTrashButton)').forEach(button=>button.disabled=!selected);}
function trashReviewCards(ids) {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const cards = saved.reviewCards.filter(card => ids.includes(card.id) && card.status !== 'trashed');
    if (!cards.length) return;
    cards.forEach(card => {
      card.previousStatus = card.status;
      card.status = 'trashed';
      card.deletedAt = new Date().toISOString();
      card.updatedAt = card.deletedAt;
      state.librarySelected.delete(card.id);
    });
    return true;
  });
  if (!outcome) return;
  state.reviewRevealed = false;
  updateReviewBadge();
  renderReviewPage();
  toast(ui('已移到垃圾桶', 'Moved to trash'));
}
function restoreReviewCards(ids) {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    saved.reviewCards.filter(card => ids.includes(card.id) && card.status === 'trashed').forEach(card => {
      card.status = ['active', 'archived'].includes(card.previousStatus) ? card.previousStatus : 'active';
      delete card.deletedAt;
      delete card.previousStatus;
      card.updatedAt = new Date().toISOString();
      state.librarySelected.delete(card.id);
    });
    return true;
  });
  if (!outcome) return;
  updateReviewBadge();
  renderReviewPage();
  toast(ui('複習卡已復原', 'Review cards restored'));
}
function permanentlyDeleteCards(ids) {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    if (!ids.length || !confirm(ui(`確定永久刪除 ${ids.length} 張卡片及相關複習紀錄嗎？此操作無法復原。`, `Permanently delete ${ids.length} cards and their review history? This cannot be undone.`))) return;
    saved.reviewCards = saved.reviewCards.filter(card => !ids.includes(card.id));
    saved.reviewEvents = saved.reviewEvents.filter(event => !ids.includes(event.cardId));
    ids.forEach(id => state.librarySelected.delete(id));
    return true;
  });
  if (!outcome) return;
  state.reviewRevealed = false;
  updateReviewBadge();
  renderReviewPage();
  toast(ui('已永久刪除', 'Permanently deleted'));
}
function openLibraryEditor(id) {
  const saved = practiceRepository.getReadOnlySnapshot();
  const card = saved.reviewCards.find(item => item.id === id);
  if (!card || card.status === 'trashed') return;
  $('#libraryEditLanguage').innerHTML = ReviewCardPresentation.languageOptions(card.language, reviewLanguageNames());
  $('#libraryEditId').value = card.id;
  $('#libraryEditLabel').value = card.label || '';
  $('#libraryEditLanguage').value = card.language || 'zh-TW';
  $('#libraryEditTopic').value = card.topic || '';
  $('#libraryEditTags').value = (card.tags || []).join(', ');
  $('#libraryEditBefore').value = card.before || '';
  $('#libraryEditAfter').value = card.after || '';
  $('#libraryEditGrammarIssue').value = card.grammarIssue || '';
  $('#libraryEditGrammarExplanation').value = card.grammarExplanation || '';
  $('#libraryEditGrammarRule').value = card.grammarRule || '';
  $('#libraryEditGrammarExample').value = card.grammarExample || '';
  $('#libraryEditStatus').value = card.status === 'archived' ? 'archived' : 'active';
  const due = new Date(card.dueAt || Date.now());
  $('#libraryEditDueAt').value = new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  $('#libraryEditDialog').showModal();
}
function saveLibraryEditor() {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const card = saved.reviewCards.find(item => item.id === $('#libraryEditId').value);
    if (!card) return;
    const before = $('#libraryEditBefore').value.trim(),
      after = $('#libraryEditAfter').value.trim(),
      due = new Date($('#libraryEditDueAt').value);
    if (!before || !after || Number.isNaN(due.getTime())) return toast(ui('請完成原句、改善句與複習日期', 'Complete the original sentence, improved sentence, and review date'));
    card.label = $('#libraryEditLabel').value.trim();
    card.language = $('#libraryEditLanguage').value;
    card.topic = $('#libraryEditTopic').value.trim();
    card.tags = [...new Set($('#libraryEditTags').value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean))];
    card.before = before;
    card.after = after;
    card.grammarIssue = $('#libraryEditGrammarIssue').value.trim();
    card.grammarExplanation = $('#libraryEditGrammarExplanation').value.trim();
    card.grammarRule = $('#libraryEditGrammarRule').value.trim();
    card.grammarExample = $('#libraryEditGrammarExample').value.trim();
    card.status = $('#libraryEditStatus').value;
    card.dueAt = due.toISOString();
    card.updatedAt = new Date().toISOString();
    return {
      card
    };
  });
  if (!outcome) return;
  const {
    card
  } = outcome;
  $('#libraryEditDialog').close();
  updateReviewBadge();
  renderReviewPage();
  toast(ui('複習卡已更新', 'Review card updated'));
}
function bulkSetStatus(status) {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const ids = [...state.librarySelected];
    ReviewCards.bulkSetStatus(saved.reviewCards, ids, status, () => Date.now());
    state.librarySelected.clear();
    return true;
  });
  if (!outcome) return;
  updateReviewBadge();
  renderReviewPage();
}
function bulkSetDueDate() {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const value = $('#bulkDueDateInput').value;
    if (!value) return toast(ui('請先選擇日期', 'Choose a date first'));
    ReviewCards.bulkSetDueDate(saved.reviewCards, state.librarySelected, value, () => Date.now());
    state.librarySelected.clear();
    return true;
  });
  if (!outcome) return;
  updateReviewBadge();
  renderReviewPage();
  toast(ui('下次複習日期已更新', 'Next review date updated'));
}
function initReviewLibrary(){const refresh=()=>{state.libraryPage=1;state.librarySelected.clear();renderReviewLibrary();};$('#librarySearchInput').oninput=e=>{state.librarySearch=e.target.value;refresh();};$('#libraryStatusFilter').onchange=e=>{state.libraryStatus=e.target.value;refresh();};$('#libraryDateType').onchange=e=>{state.libraryDateType=e.target.value;refresh();};$('#libraryDateFrom').onchange=e=>{state.libraryDateFrom=e.target.value;refresh();};$('#libraryDateTo').onchange=e=>{state.libraryDateTo=e.target.value;refresh();};$('#librarySortSelect').onchange=e=>{state.librarySort=e.target.value;refresh();};$('#libraryResetButton').onclick=()=>{$('#librarySearchInput').value='';$('#libraryStatusFilter').value='active';$('#libraryDateType').value='createdAt';$('#libraryDateFrom').value='';$('#libraryDateTo').value='';$('#librarySortSelect').value='dueAsc';Object.assign(state,{librarySearch:'',libraryStatus:'active',libraryDateType:'createdAt',libraryDateFrom:'',libraryDateTo:'',librarySort:'dueAsc'});refresh();};$('#librarySelectPage').onchange=e=>{const cards=filteredLibraryCards().slice((state.libraryPage-1)*state.libraryPageSize,state.libraryPage*state.libraryPageSize);cards.forEach(card=>e.target.checked?state.librarySelected.add(card.id):state.librarySelected.delete(card.id));renderReviewLibrary();};$('#bulkActivateButton').onclick=()=>bulkSetStatus('active');$('#bulkArchiveButton').onclick=()=>bulkSetStatus('archived');$('#bulkTrashButton').onclick=()=>trashReviewCards([...state.librarySelected]);$('#bulkDueButton').onclick=bulkSetDueDate;$('#bulkRestoreButton').onclick=()=>restoreReviewCards([...state.librarySelected]);$('#bulkDeleteButton').onclick=()=>permanentlyDeleteCards([...state.librarySelected]);$('#emptyTrashButton').onclick=()=>permanentlyDeleteCards(filteredLibraryCards().map(card=>card.id));$('#libraryEditSaveButton').onclick=saveLibraryEditor;}

function currentScript() {
  const saved = practiceRepository.getReadOnlySnapshot();
  return saved.scripts.find(script => script.id === state.currentScriptId);
}
function makeScriptParagraph(text=''){const now=new Date().toISOString();return {id:makeId('paragraph'),text,createdAt:now,updatedAt:now,versions:[{id:makeId('version'),text,source:'original',createdAt:now}],analyses:[]};}
function newScript() {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const now = new Date().toISOString(),
      script = {
        id: makeId('script'),
        title: ui('未命名講稿', 'Untitled manuscript'),
        topic: '',
        purpose: '',
        audience: '',
        tone: '',
        targetMinutes: 5,
        language: state.language,
        tags: [],
        status: 'active',
        createdAt: now,
        updatedAt: now,
        paragraphs: [makeScriptParagraph()],
        fullReviews: []
      };
    saved.scripts.unshift(script);
    state.currentScriptId = script.id;
    state.scriptStatus = 'active';
    $('#scriptStatusFilter').value = 'active';
    return {
      script
    };
  });
  if (!outcome) return;
  const {
    script
  } = outcome;
  openScript(script.id);
  requestAnimationFrame(() => $('#scriptParagraphList textarea')?.focus());
}
function ensureScriptWorkspace() {
  const current = currentScript();
  if (current && current.status !== 'trashed') {
    openScript(current.id);
    return;
  }
  const recent = practiceRepository.getReadOnlySnapshot().scripts.filter(script => script.status === 'active').sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0];
  if (recent) {
    state.scriptStatus = 'active';
    $('#scriptStatusFilter').value = 'active';
    if (!recent.paragraphs?.length) {
      practiceRepository.legacy.withDraft(saved => {
        const script = saved.scripts.find(item => item.id === recent.id);
        script.paragraphs = [makeScriptParagraph()];
        script.updatedAt = new Date().toISOString();
      });
    }
    openScript(recent.id);
    return;
  }
  newScript();
}
function filteredScripts() {
  const saved = practiceRepository.getReadOnlySnapshot();
  const query = state.scriptSearch.toLowerCase();
  return saved.scripts.filter(script => script.status === state.scriptStatus && (!query || [script.title, script.topic, script.purpose,
 ...(script.tags || [])].join(' ').toLowerCase().includes(query))).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}
function renderScriptProjects(){const scripts=filteredScripts();$('#scriptProjectList').innerHTML=scripts.length?scripts.map(script=>`<article class="script-project-item ${script.id===state.currentScriptId?'active':''}" data-script-open="${escapeHtml(safeDataId(script.id))}"><div><strong>${escapeHtml(script.title||ui('未命名講稿','Untitled manuscript'))}</strong><small>${escapeHtml(script.topic||ui('尚未設定主題','No topic yet'))}</small><time>${escapeHtml(safeDateText(script.updatedAt))}</time></div>${script.status==='trashed'?`<span><button data-script-restore="${escapeHtml(safeDataId(script.id))}">${ui('復原','Restore')}</button><button class="danger-text" data-script-delete="${escapeHtml(safeDataId(script.id))}">${ui('永久刪除','Delete permanently')}</button></span>`:''}</article>`).join(''):`<p class="empty">${ui('這個分類還沒有講稿。','No manuscripts in this category.')}</p>`;$('#scriptProjectList').querySelectorAll('[data-script-open]').forEach(item=>item.onclick=e=>{if(e.target.closest('button'))return;openScript(item.dataset.scriptOpen);});$('#scriptProjectList').querySelectorAll('[data-script-restore]').forEach(button=>button.onclick=()=>setScriptStatus(button.dataset.scriptRestore,'active'));$('#scriptProjectList').querySelectorAll('[data-script-delete]').forEach(button=>button.onclick=()=>deleteScriptPermanently(button.dataset.scriptDelete));}
function openScript(id) {
  const saved = practiceRepository.getReadOnlySnapshot();
  const script = saved.scripts.find(item => item.id === id);
  if (!script) return;
  state.currentScriptId = id;
  $('#scriptEmptyState').classList.add('hidden');
  $('#scriptEditor').classList.remove('hidden');
  $('#scriptEditorTitle').textContent = script.title;
  $('#scriptTitleInput').value = script.title || '';
  $('#scriptLanguageInput').value = script.language || 'zh-TW';
  $('#scriptTopicInput').value = script.topic || '';
  $('#scriptPurposeInput').value = script.purpose || '';
  $('#scriptAudienceInput').value = script.audience || '';
  $('#scriptToneInput').value = script.tone || '';
  $('#scriptMinutesInput').value = script.targetMinutes || 5;
  $('#scriptTagsInput').value = (script.tags || []).join(', ');
  $('#archiveScriptButton').textContent = script.status === 'archived' ? ui('重新啟用', 'Activate') : ui('封存', 'Archive');
  $('#archiveScriptButton').classList.toggle('hidden', script.status === 'trashed');
  $('#trashScriptButton').classList.toggle('hidden', script.status === 'trashed');
  renderScriptProjects();
  renderScriptParagraphs();
  renderFullScriptReview(script.fullReviews?.at(-1));
}
function saveScriptBrief() {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const currentScript = () => saved.scripts.find(script => script.id === state.currentScriptId);
    const script = currentScript();
    if (!script) return;
    script.title = $('#scriptTitleInput').value.trim() || ui('未命名講稿', 'Untitled manuscript');
    script.language = $('#scriptLanguageInput').value;
    script.topic = $('#scriptTopicInput').value.trim();
    script.purpose = $('#scriptPurposeInput').value.trim();
    script.audience = $('#scriptAudienceInput').value.trim();
    script.tone = $('#scriptToneInput').value.trim();
    script.targetMinutes = Math.max(1, Number($('#scriptMinutesInput').value) || 5);
    script.tags = [...new Set($('#scriptTagsInput').value.split(/[,，]/).map(x => x.trim()).filter(Boolean))];
    script.updatedAt = new Date().toISOString();
    $('#scriptEditorTitle').textContent = script.title;
    return true;
  });
  if (!outcome) return;
  $('#scriptSaveState').textContent = ui('已自動儲存', 'Autosaved');
}
function addScriptParagraph(text = '') {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const currentScript = () => saved.scripts.find(script => script.id === state.currentScriptId);
    const script = currentScript();
    if (!script) return;
    script.paragraphs.push(makeScriptParagraph(text));
    script.updatedAt = new Date().toISOString();
    return {
      script
    };
  });
  if (!outcome) return;
  const {
    script
  } = outcome;
  renderScriptParagraphs();
  requestAnimationFrame(() => $('#scriptParagraphList .script-paragraph:last-child textarea')?.focus());
}
function paragraphById(id){return currentScript()?.paragraphs.find(p=>p.id===id);}
function renderScriptComparison(script, paragraph, analysis, item, index) {
  const saved = practiceRepository.getReadOnlySnapshot();
  const id = `script:${script.id}:${paragraph.id}:${analysis.id}:${index}`,
    added = saved.reviewCards.some(card => card.id === id && card.status !== 'trashed');
  return `\
<article class="script-comparison"><label><input type="checkbox" data-script-review="\
${index}\
" data-analysis="\
${escapeHtml(safeDataId(analysis.id))}\
" data-paragraph="\
${escapeHtml(safeDataId(paragraph.id))}\
" \
${added ? 'checked' : ''}\
> \
${ui('加入複習', 'Add to review')}\
</label><p><small>\
${ui('原句', 'Before')}\
</small>\
${escapeHtml(item.before || '')}\
</p><p><small>\
${ui('改善句', 'After')}\
</small>\
${escapeHtml(item.after || '')}\
</p>\
${item.grammarIssue || item.grammarExplanation ? `\
<div class="script-grammar"><b>\
${ui('文法說明', 'Grammar')}\
</b><span>\
${escapeHtml(item.grammarIssue || '')}\
</span><span>\
${escapeHtml(item.grammarExplanation || '')}\
</span>\
${item.grammarRule ? `<span><b>${ui('規則', 'Rule')}:</b> ${escapeHtml(item.grammarRule)}</span>` : ''}\
\
${item.grammarExample ? `<span><b>${ui('例句', 'Example')}:</b> ${escapeHtml(item.grammarExample)}</span>` : ''}\
</div>\
` : ''}\
</article>\
`;
}
function renderScriptAnalysis(script,paragraph){const analysis=paragraph.analyses?.at(-1);if(!analysis)return '';return `<section class="script-analysis"><div class="script-analysis-head"><h4>AI ${ui('改善建議','suggestions')}</h4><span>${escapeHtml(safeDateText(analysis.createdAt,true))}</span></div><p>${escapeHtml(analysis.overview||'')}</p><div class="script-suggestions">${(analysis.suggestions||[]).map((suggestion,index)=>`<article><div><b>${escapeHtml(suggestion.label||`Version ${index+1}`)}</b><span>${escapeHtml(suggestion.style||'')}</span></div><p>${escapeHtml(suggestion.text||'')}</p><small>${escapeHtml(suggestion.rationale||'')}</small><button type="button" data-apply-script-version="${index}" data-analysis="${escapeHtml(safeDataId(analysis.id))}" data-paragraph="${escapeHtml(safeDataId(paragraph.id))}">${ui('套用這個版本','Apply this version')}</button></article>`).join('')}</div>${analysis.comparisons?.length?`<details class="script-sentence-review"><summary>${ui('逐句改善與文法','Sentence improvements and grammar')}</summary>${analysis.comparisons.map((item,index)=>renderScriptComparison(script,paragraph,analysis,item,index)).join('')}</details>`:''}${analysis._rawResponse?`<details class="raw-agent-response"><summary>${ui('查看 Agent 原始回覆','View raw Agent response')}</summary><pre>${escapeHtml(analysis._rawResponse)}</pre></details>`:''}</section>`;}
function renderScriptParagraphs(){const script=currentScript();if(!script)return;$('#scriptParagraphList').innerHTML=script.paragraphs.length?script.paragraphs.map((paragraph,index)=>`<article class="script-paragraph" data-paragraph-id="${escapeHtml(safeDataId(paragraph.id))}"><header><span>${ui('段落','Paragraph')} ${index+1}</span><div><button data-script-move="up" ${index===0?'disabled':''}>↑</button><button data-script-move="down" ${index===script.paragraphs.length-1?'disabled':''}>↓</button><button data-script-duplicate>⧉</button><button class="danger-text" data-script-remove>×</button></div></header><textarea rows="7" placeholder="${ui('輸入或錄下這一段講稿…','Type or record this paragraph…')}">${escapeHtml(paragraph.text)}</textarea><div class="script-paragraph-actions"><button type="button" data-script-record>${state.scriptRecordingParagraphId===paragraph.id?ui('停止並轉錄','Stop and transcribe'):ui('錄製這一段','Record this paragraph')}</button><button class="primary" type="button" data-script-analyze>${ui('AI 改善這一段','Improve with AI')}</button></div>${paragraph.versions?.length>1?`<details class="script-version-history"><summary>${ui('版本歷史','Version history')} (${paragraph.versions.length})</summary>${paragraph.versions.map(version=>`<div><time>${escapeHtml(safeDateText(version.createdAt,true))}</time><span>${escapeHtml(version.text.slice(0,100))}</span><button data-restore-script-version="${escapeHtml(safeDataId(version.id))}">${ui('還原','Restore')}</button></div>`).join('')}</details>`:''}${renderScriptAnalysis(script,paragraph)}</article>`).join(''):`<div class="script-empty-paragraphs"><p>${ui('還沒有段落，先新增第一段。','No paragraphs yet. Add the first one.')}</p></div>`;bindScriptParagraphActions();applyUiLanguage();}
function bindScriptParagraphActions() {
  const script = currentScript();
  if (!script) return;
  const scriptId = script.id;
  $('#scriptParagraphList').querySelectorAll('.script-paragraph').forEach(card => {
    const id = card.dataset.paragraphId,
      textarea = card.querySelector('textarea');
    const edit = callback => practiceRepository.legacy.withDraft(saved => {
      const current = saved.scripts.find(item => item.id === scriptId);
      const paragraph = current?.paragraphs.find(item => item.id === id);
      if (current && paragraph) callback(current, paragraph);
    });
    textarea.oninput = () => {
      edit((current, paragraph) => {
        paragraph.text = textarea.value;
        paragraph.updatedAt = new Date().toISOString();
        current.updatedAt = paragraph.updatedAt;
      });
      $('#scriptSaveState').textContent = ui('已自動儲存', 'Autosaved');
    };
    card.querySelector('[data-script-analyze]').onclick = () => analyzeScriptParagraph(id, card.querySelector('[data-script-analyze]'));
    card.querySelector('[data-script-record]').onclick = () => toggleScriptRecording(id);
    card.querySelector('[data-script-remove]').onclick = () => {
      if (confirm(ui('確定刪除這個段落嗎？', 'Delete this paragraph?'))) {
        edit(current => {
          current.paragraphs = current.paragraphs.filter(p => p.id !== id);
        });
        renderScriptParagraphs();
      }
    };
    card.querySelector('[data-script-duplicate]').onclick = () => {
      edit((current, paragraph) => {
        const index = current.paragraphs.findIndex(p => p.id === id);
        current.paragraphs.splice(index + 1, 0, makeScriptParagraph(paragraph.text));
      });
      renderScriptParagraphs();
    };
    card.querySelectorAll('[data-script-move]').forEach(button => button.onclick = () => {
      edit(current => {
        const index = current.paragraphs.findIndex(p => p.id === id),
          target = button.dataset.scriptMove === 'up' ? index - 1 : index + 1;
        if (target < 0 || target >= current.paragraphs.length) return;
        [current.paragraphs[index], current.paragraphs[target]] = [current.paragraphs[target], current.paragraphs[index]];
      });
      renderScriptParagraphs();
    });
    card.querySelectorAll('[data-apply-script-version]').forEach(button => button.onclick = () => applyScriptSuggestion(id, button.dataset.analysis, Number(button.dataset.applyScriptVersion)));
    card.querySelectorAll('[data-restore-script-version]').forEach(button => button.onclick = () => restoreScriptVersion(id, button.dataset.restoreScriptVersion));
    card.querySelectorAll('[data-script-review]').forEach(input => input.onchange = () => toggleScriptReviewCard(id, input.dataset.analysis, Number(input.dataset.scriptReview), input));
  });
}
async function analyzeScriptParagraph(id, button) {
  const script = currentScript(),
    paragraph = paragraphById(id);
  if (!paragraph?.text.trim()) return toast(ui('請先輸入段落內容', 'Enter paragraph text first'));
  const scriptId = script.id,
    sourceText = paragraph.text,
    count = Math.max(1, Math.min(5, Number($('#scriptSuggestionCount').value) || 3));
  const context = practiceScriptActions.capture(scriptId, id);
  practiceRepository.legacy.withDraft(saved => {
    const current = saved.scripts.find(item => item.id === scriptId)?.paragraphs.find(item => item.id === id);
    if (current && !current.versions.some(version => version.text === sourceText)) current.versions.push({
      id: makeId('version'),
      text: sourceText,
      source: 'manual',
      createdAt: new Date().toISOString()
    });
  });
  button.disabled = true;
  button.textContent = ui('AI 分析中⋯', 'AI is analyzing…');
  try {
    const result = await analyzeScriptParagraphAI(script, paragraph, count);
    const savedResult = practiceScriptActions.saveAnalysis(context, result, sourceText);
    if (savedResult) renderScriptParagraphs();
  } catch (error) {
    if (practiceScriptActions.discardIfStale(context)) return;
    toast(`${ui('講稿分析失敗', 'Manuscript analysis failed')}: ${error.message}`);
  } finally {
    button.disabled = false;
    button.textContent = ui('AI 改善這一段', 'Improve with AI');
  }
}
function applyScriptSuggestion(paragraphId, analysisId, index) {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const currentScript = () => saved.scripts.find(script => script.id === state.currentScriptId);
    const paragraphById = id => currentScript()?.paragraphs.find(p => p.id === id);
    const script = currentScript(),
      paragraph = paragraphById(paragraphId),
      analysis = paragraph?.analyses.find(a => a.id === analysisId),
      suggestion = analysis?.suggestions?.[index];
    if (!suggestion) return;
    const now = new Date().toISOString();
    paragraph.text = suggestion.text;
    paragraph.updatedAt = now;
    paragraph.versions.push({
      id: makeId('version'),
      text: suggestion.text,
      source: 'ai',
      style: suggestion.style,
      analysisId,
      createdAt: now
    });
    script.updatedAt = now;
    return true;
  });
  if (!outcome) return;
  renderScriptParagraphs();
  toast(ui('已套用並保留版本歷史', 'Applied and saved in version history'));
}
function restoreScriptVersion(paragraphId, versionId) {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const currentScript = () => saved.scripts.find(script => script.id === state.currentScriptId);
    const paragraphById = id => currentScript()?.paragraphs.find(p => p.id === id);
    const script = currentScript(),
      paragraph = paragraphById(paragraphId),
      version = paragraph?.versions.find(v => v.id === versionId);
    if (!version) return;
    const now = new Date().toISOString();
    paragraph.text = version.text;
    paragraph.versions.push({
      id: makeId('version'),
      text: version.text,
      source: 'restore',
      restoredFrom: versionId,
      createdAt: now
    });
    paragraph.updatedAt = now;
    script.updatedAt = now;
    return true;
  });
  if (!outcome) return;
  renderScriptParagraphs();
}
function toggleScriptReviewCard(paragraphId, analysisId, index, input) {
  const saved = practiceRepository.getReadOnlySnapshot();
  const script = currentScript(),
    paragraph = paragraphById(paragraphId),
    analysis = paragraph?.analyses.find(a => a.id === analysisId),
    pair = analysis?.comparisons?.[index],
    id = `script:${script.id}:${paragraphId}:${analysisId}:${index}`,
    existing = saved.reviewCards.find(card => card.id === id);
  if (input.checked && existing?.status === 'trashed') {
    restoreReviewCards([id]);
    return;
  }
  if (input.checked && !existing && pair) {
    const outcome = practiceRepository.legacy.withDraft(saved => {
      const now = new Date().toISOString();
      saved.reviewCards.push({
        id,
        sourceType: 'script',
        sourceScriptId: script.id,
        sourceParagraphId: paragraphId,
        sourceAnalysisId: analysisId,
        language: script.language,
        topic: script.topic,
        question: script.title,
        label: pair.label || ui('講稿句子', 'Manuscript sentence'),
        before: pair.before || '',
        after: pair.after || '',
        isGrammarCorrect: pair.isGrammarCorrect,
        grammarIssue: pair.grammarIssue || '',
        grammarExplanation: pair.grammarExplanation || '',
        grammarRule: pair.grammarRule || '',
        grammarExample: pair.grammarExample || '',
        tags: [...(script.tags || []), 'script'],
        createdAt: now,
        updatedAt: now,
        dueAt: now,
        intervalDays: 0,
        easeFactor: 2.3,
        repetitions: 0,
        lapses: 0,
        status: 'active'
      });
      return true;
    });
    if (!outcome) return;
    updateReviewBadge();
    toast(ui('已加入複習', 'Added to review'));
  }
  if (!input.checked && existing) trashReviewCards([id]);
}
async function runFullScriptReview() {
  const script = currentScript();
  if (!script || !script.paragraphs.some(p => p.text.trim())) return toast(ui('請先撰寫講稿內容', 'Write some manuscript content first'));
  const scriptId = script.id,
    button = $('#fullScriptReviewButton');
  const context = practiceScriptActions.capture(scriptId, null);
  button.disabled = true;
  button.textContent = ui('全文檢查中⋯', 'Reviewing full manuscript…');
  try {
    const result = await reviewWholeScriptAI(script);
    const savedResult = practiceScriptActions.saveReview(context, result);
    if (savedResult) renderFullScriptReview(result);
  } catch (error) {
    if (practiceScriptActions.discardIfStale(context)) return;
    toast(`${ui('全文檢查失敗', 'Full review failed')}: ${error.message}`);
  } finally {
    button.disabled = false;
    button.textContent = ui('全文 AI 檢查', 'Full AI review');
  }
}
function renderFullScriptReview(result){if(!result){$('#fullScriptReviewResult').classList.add('hidden');return;}$('#fullScriptReviewResult').classList.remove('hidden');$('#fullScriptReviewResult').innerHTML=`<h3>${ui('全文檢查報告','Full manuscript review')}</h3><p>${escapeHtml(result.summary||'')}</p><div>${[['段落銜接','Transitions',result.transitions],['重複內容','Repetition',result.repetition],['語氣一致','Tone',result.tone],['開場','Opening',result.opening],['結尾','Closing',result.closing]].filter(x=>x[2]).map(([zh,en,value])=>`<article><h4>${ui(zh,en)}</h4><p>${escapeHtml(value)}</p></article>`).join('')}</div>${Array.isArray(result.recommendations)?`<ol>${result.recommendations.map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ol>`:''}`;}
function setScriptStatus(id, status) {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    const script = saved.scripts.find(item => item.id === id);
    if (!script) return;
    script.previousStatus = script.status;
    script.status = status;
    script.updatedAt = new Date().toISOString();
    if (status !== 'trashed') {
      delete script.deletedAt;
      delete script.previousStatus;
    } else script.deletedAt = script.updatedAt;
    return true;
  });
  if (!outcome) return;
  if (state.currentScriptId === id && status === 'trashed') {
    state.currentScriptId = null;
    $('#scriptEditor').classList.add('hidden');
    $('#scriptEmptyState').classList.remove('hidden');
    renderScriptProjects();
    return;
  }
  if (state.currentScriptId === id) openScript(id);else renderScriptProjects();
}
function deleteScriptPermanently(id) {
  const outcome = practiceRepository.legacy.withDraft(saved => {
    if (!confirm(ui('永久刪除這篇講稿？相關複習卡會保留，但來源會標示為已刪除。', 'Permanently delete this manuscript? Review cards remain but their source will be marked deleted.'))) return;
    saved.scripts = saved.scripts.filter(script => script.id !== id);
    saved.reviewCards.filter(card => card.sourceScriptId === id).forEach(card => card.sourceDeleted = true);
    if (state.currentScriptId === id) state.currentScriptId = null;
    return true;
  });
  if (!outcome) return;
  renderScriptProjects();
  $('#scriptEditor').classList.add('hidden');
  $('#scriptEmptyState').classList.remove('hidden');
}
async function toggleScriptRecording(paragraphId){if(state.scriptRecorder){state.scriptRecorder.stop();return;}const project=getActiveProject();if(!project.apiKey||!project.transcriptionEndpoint||!project.transcriptionModel)return toast(ui('請先完成 Audio-to-Text API 設定','Configure the Audio-to-Text API first'));try{const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}}),chunks=[],type=['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(t=>MediaRecorder.isTypeSupported?.(t))||'';const recorder=new MediaRecorder(stream,SystemAI.recorderOptions(type));state.scriptStream=stream;state.scriptRecorder=recorder;state.scriptRecordingParagraphId=paragraphId;recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};recorder.onstop=async()=>{stream.getTracks().forEach(track=>track.stop());state.scriptRecorder=null;state.scriptStream=null;state.scriptRecordingParagraphId=null;renderScriptParagraphs();if(!chunks.length)return;await transcribeScriptParagraph(new Blob(chunks,{type:recorder.mimeType||'audio/webm'}),paragraphId,project);};recorder.start(500);renderScriptParagraphs();}catch(error){toast(`${ui('無法開始錄音','Could not start recording')}: ${error.message}`);}}
async function transcribeScriptParagraph(blob, paragraphId, project) {
  const scriptId = state.currentScriptId,
    paragraph = paragraphById(paragraphId);
  const context = practiceScriptActions.capture(scriptId, paragraphId);
  if (!paragraph) return;
  toast(ui('正在轉錄這一段⋯', 'Transcribing this paragraph…'));
  const startedAt = Date.now();
  try {
    const ext = blob.type.includes('mp4') ? 'm4a' : 'webm',
      form = new FormData();
    form.append('file', blob, `script.${ext}`);
    form.append('model', project.transcriptionModel);
    form.append('prompt', 'Preserve every spoken language exactly. Never translate. Keep mixed Chinese-English speech mixed and add natural punctuation.');
    const response = await fetch(project.transcriptionEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${project.apiKey}`
        },
        body: form
      }),
      data = await response.json().catch(() => ({}));
    const transcriptionError = data?.error?.message || `HTTP ${response.status}`;
    recordApiUsage({
      ...project,
      model: project.transcriptionModel
    }, {
      usage: data?.usage,
      status: response.ok ? 'success' : 'error',
      error: response.ok ? '' : transcriptionError,
      kind: 'transcription',
      startedAt
    });
    if (!response.ok) throw new Error(transcriptionError);
    const raw = String(data.text || data.transcript || data.output_text || '').trim(),
      text = project.smartCorrection === false ? raw : await polishTranscriptWithAgent(raw, project);
    const savedResult = practiceScriptActions.appendTranscription(context, text);
    if (!savedResult) return;
    renderScriptParagraphs();
    toast(ui('段落轉錄完成', 'Paragraph transcription complete'));
  } catch (error) {
    if (practiceScriptActions.discardIfStale(context)) return;
    toast(`${ui('轉錄失敗', 'Transcription failed')}: ${error.message}`);
  }
}
function initScriptMode(){renderScriptProjects();$('#newScriptButton').onclick=newScript;$('#scriptSearchInput').oninput=e=>{state.scriptSearch=e.target.value;renderScriptProjects();};$('#scriptStatusFilter').onchange=e=>{state.scriptStatus=e.target.value;renderScriptProjects();};['scriptTitleInput','scriptLanguageInput','scriptTopicInput','scriptPurposeInput','scriptAudienceInput','scriptToneInput','scriptMinutesInput','scriptTagsInput'].forEach(id=>{$(`#${id}`).oninput=saveScriptBrief;$(`#${id}`).onchange=()=>{saveScriptBrief();renderScriptProjects();};});$('#addScriptParagraphButton').onclick=()=>addScriptParagraph();$('#fullScriptReviewButton').onclick=runFullScriptReview;$('#archiveScriptButton').onclick=()=>{const script=currentScript();if(script)setScriptStatus(script.id,script.status==='archived'?'active':'archived');};$('#trashScriptButton').onclick=()=>{const script=currentScript();if(script&&confirm(ui('確定把這篇講稿移到垃圾桶嗎？','Move this manuscript to trash?')))setScriptStatus(script.id,'trashed');};}

function init() {
  recoveryNotice.initialize();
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
  $('#transcriptionModeQuick').onchange=e=>{const p=getActiveProject(),d=providerDefaults(p.provider);p.transcriptionMode=e.target.value;p.transcriptionModel||=d.transcriptionModel;p.transcriptionEndpoint||=d.transcriptionEndpoint;persistAISettings();$('#transcriptionModeSelect').value=e.target.value;$('#transcriptionModelInput').value=p.transcriptionModel||'';$('#transcriptionEndpointInput').value=p.transcriptionEndpoint||'';syncTranscriptionQuickPicker();toast(ui(e.target.value==='api'?'已切換為 API 高品質轉錄':'已切換為瀏覽器即時辨識',e.target.value==='api'?'API transcription enabled':'Browser live recognition enabled'));};
  $('#transcriptionModeSelect').onchange=e=>{$('#transcriptionModeQuick').value=e.target.value;};
  $('#providerSelect').addEventListener('change',e=>{const d=providerDefaults(e.target.value);if(d.transcriptionModel)$('#transcriptionModelInput').value=d.transcriptionModel;if(d.transcriptionEndpoint)$('#transcriptionEndpointInput').value=d.transcriptionEndpoint;});
  updateReviewBadge();renderCalendar();initReviewLibrary();renderReviewPage();
  navigationController = Navigation.createNavigation({ window, onNavigate: navigateTo,
    allowedViews: ['home', 'practice', 'calendar', 'review', 'trends', 'guide', 'translate'],
    hasPendingAuthCallback, onLeave: view => {
      if (view === 'translate') translateController?.invalidate();
    } });
  document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=e=>{e.preventDefault();navigationController.navigate(b.dataset.nav);});
  document.querySelectorAll('[data-practice-flow]').forEach(card=>card.onclick=()=>startPracticeFlow(card.dataset.practiceFlow));
  $('#scoreTrendsButton').onclick = () => { closeSettingsMenu(); goToView('trends'); };
  $('#trendPeriod').onchange = event => { state.trendPeriod = event.target.value; renderScoreTrends(); };
  $('#trendLanguageFilter').querySelectorAll('[data-language]').forEach(button => button.onclick = () => {
    state.trendLanguage = button.dataset.language;
    $('#trendLanguageFilter').querySelectorAll('button').forEach(item => item.classList.toggle('active', item === button));
    renderScoreTrends();
  });
  $('#streakButton').onclick=()=>goToView('calendar');$('#reviewNavButton').onclick=()=>goToView('review');
  $('#questionModeButton').onclick=()=>setPracticeMode('question');$('#manuscriptModeButton').onclick=()=>setPracticeMode('manuscript');
  $('#prevMonthButton').onclick=()=>{state.calendarMonth=new Date(state.calendarMonth.getFullYear(),state.calendarMonth.getMonth()-1,1);renderCalendar();};
  $('#nextMonthButton').onclick=()=>{state.calendarMonth=new Date(state.calendarMonth.getFullYear(),state.calendarMonth.getMonth()+1,1);renderCalendar();};
  $('#calendarLanguageFilter').querySelectorAll('[data-language]').forEach(b=>b.onclick=()=>{state.calendarLanguage=b.dataset.language;$('#calendarLanguageFilter').querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b));$('#dayDetailPanel').classList.add('hidden');renderCalendar();});
  $('#reviewLanguageFilter').querySelectorAll('[data-language]').forEach(b=>b.onclick=()=>{state.reviewLanguage=b.dataset.language;state.reviewRevealed=false;$('#reviewLanguageFilter').querySelectorAll('button').forEach(x=>x.classList.toggle('active',x===b));renderReviewPage();});
  $('#generateButton').onclick = generatePractice;
  $('#topicInput').onkeydown = e => { if (e.key === 'Enter') generatePractice(); };
  $('#randomTopicButton').onclick = () => { const topics = CONFIG.languages[state.language].topics; $('#topicInput').value = topics[Math.floor(Math.random() * topics.length)]; };
  $('#languageSelect').onchange = e => changePracticeLanguage(e.target.value,{announce:true});
  $('#resumeRecordButton').onclick = resumeRecording; $('#pauseRecordButton').onclick = pauseRecording; $('#restartRecordButton').onclick = resetRecording; $('#clearAnswerButton').onclick = clearAnswer;
  $('#transcript').oninput = updateCharCount;$('#manuscriptTitleInput').oninput=e=>{state.modeDrafts.manuscript.title=e.target.value;}; $('#analyzeButton').onclick = analyzeAnswer; updateRecorderControls();
  $('#retryButton').onclick = () => { $('#feedbackPanel').classList.add('hidden'); $('#transcript').value = ''; updateCharCount(); $('#practicePanel').scrollIntoView({behavior:'smooth'}); };
  $('#nextButton').onclick = nextQuestion;
  $('#regenerateButton').onclick = async e => { e.preventDefault(); const button=$('#regenerateButton'); const card=$('.question-card'); if(button.disabled)return; button.disabled=true;card.classList.add('is-loading');pauseRecording();try{const newQuestion=(await aiProvider.generateQuestions(state.topic,state.language,1))[0];state.questions[state.index]=newQuestion;showQuestion();$('#feedbackPanel').classList.add('hidden');requestAnimationFrame(()=>$('#practicePanel').scrollIntoView({behavior:'smooth',block:'start'}));toast('已換一個新題目，錄音已重置');}catch(err){toast(`換題失敗：${err.message}`);}finally{button.disabled=false;card.classList.remove('is-loading');} };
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
