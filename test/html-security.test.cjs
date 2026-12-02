const assert = require('node:assert/strict');
const { test } = require('node:test');
const { app, Element } = require('./helpers/frontend.cjs');
const Byok = require('../public/byok.js');
const SystemAI = require('../public/system-ai.js');
const HtmlUtils = require('../public/html-utils.js');
const CoachParsing = require('../public/coach-parsing.js');
const parser = import('parse5');
const attack = '<img src=x onerror=alert(1)> " onmouseover="x';
const date = '2026-11-10T04:00:00.000Z';

async function safeHtml(html) {
  const { parseFragment } = await parser;
  const root = parseFragment(html);
  function walk(node) {
    assert.ok(!['img', 'script', 'iframe', 'object', 'embed', 'style', 'base', 'link', 'meta'].includes(node.tagName), `Unsafe tag ${node.tagName}`);
    for (const attribute of node.attrs || []) {
      assert.ok(!/^on/i.test(attribute.name), `Executable attribute ${attribute.name}`);
      if (['href', 'src', 'xlink:href', 'action', 'formaction'].includes(attribute.name)) {
        assert.ok(attribute.value === '' || /^(?:https?:|#)/i.test(attribute.value), `Unsafe URL ${attribute.value}`);
      }
      if (attribute.name.startsWith('data-')) assert.match(attribute.value, /^[\p{L}\p{N}_.:\- ]*$/u);
      if (attribute.name === 'class') assert.ok(!attribute.value.includes('malicious-class'));
    }
    for (const child of node.childNodes || []) walk(child);
    if (node.content) walk(node.content);
  }
  walk(root);
  return root;
}

function fixture(storageEntries) {
  const b = app({ signedIn: false, now: date, storageEntries });
  b.nodes.set('#historyCoachReport', new Element());
  b.nodes.set('#revealAnswerButton', new Element());
  for (const id of ['scriptProjectList', 'scriptParagraphList', 'fullScriptReviewResult']) b.nodes.set(`#${id}`, new Element());
  b.context.payload = attack;
  b.run('reviewController.initialize(); reviewController.render();');
  return b;
}

function setLibraryStatus(b, value) {
  const filter = b.get('#libraryStatusFilter');
  filter.value = value;
  for (const listener of filter.listeners.get('change') || []) listener({ target: filter });
}

function createByok(b) {
  const projects = b.run('aiSettings.projects');
  return Byok.create({ enabled: true, document: b.context.document,
    fetch: (...args) => b.context.fetch(...args), repository: b.run('practiceRepository'),
    getProjects: () => projects, getProject: id => projects.find(project => project.id === id),
    getActiveProjectId: () => projects[0]?.id,
    getActiveProject: () => projects.find(project => project.id === projects[0]?.id),
    getManagedProject: provider => ({ id: `managed_${provider}`, provider }),
    updateProject: (id, changes) => Object.assign(projects.find(project => project.id === id), changes),
    createProject: project => projects.push(project),
    deleteProject: id => { for (let i = projects.length - 1; i >= 0; i--) if (projects[i].id === id) projects.splice(i, 1); },
    setActiveProject: id => { projects.activeId = id; }, persistSettings() {},
    getLocale: () => 'en-US', t: (...args) => b.context.I18n.translate(...args),
    ui: (_, english) => english, escapeHtml: HtmlUtils.escapeHtml,
    safeUrl: HtmlUtils.safeUrl, finiteNumber: (value, fallback = 0) => {
      const number = Number(value); return Number.isFinite(number) ? number : fallback;
    }, makeId: () => 'usage-test',
    callSystemText: async () => '', renderSystemUsageDashboard() {},
    renderManagedProjectSettings() {}, selectProvider: SystemAI.selectProvider,
    interpretResponse: SystemAI.interpretResponse,
    normalizeApiUsage: CoachParsing.normalizeApiUsage,
    defaultPrompts: { zh: 'Chinese coach prompt', en: 'English coach prompt' },
    setTranscribing() {}, updateRecorderControls() {}, polishTranscript: async text => text,
    toast() {} });
}

test('history, detail and day views encode stored fields and format only finite scores', async () => {
  const b = fixture();
  b.run("practiceRepository.legacy.withDraft(saved => {saved.history=[{id:payload,topic:payload,question:payload,answer:payload,date:payloa\
d,score:payload,metrics:{structure:payload,detail:\"Infinity\",fluency:payload,_rawResponse:payload}}];}); renderHistory(); practiceController.openHistoryDetail(0);");
  await safeHtml(b.get('#historyList').innerHTML);
  await safeHtml(b.get('#historyDetailContent').innerHTML);
  await safeHtml(b.get('#historyCoachReport').innerHTML);
  b.run(`practiceRepository.legacy.withDraft(saved => {saved.history[0].date='2026-11-10';});`+
    ` practiceStatsController.openDayDetail('2026-11-10', {classList:{add(){}}});`);
  await safeHtml(b.get('#dayDetailContent').innerHTML);
  assert.ok(!b.get('#historyDetailContent').innerHTML.includes('Infinity'));
});

test('AI report notes remain quoted text and malformed numeric output cannot create markup', async () => {
  const b = fixture();
  b.run('practiceController.presentReport({summary:payload,rewritten:payload,overall:payload,improvements:[{title:payload,detail:payload}],comparisons:[{b\
efore:payload,after:payload}],scoreDetails:[{name:payload,before:72,after:90,beforeNote:payload,afterNote:payload}]});');
  await safeHtml(b.get('#coachReport').innerHTML);
  assert.ok(b.get('#coachReport').innerHTML.includes('&quot; onmouseover=&quot;x'));
});

test('review cards whitelist status classes and identifiers and normalize schedule numbers', async () => {
  const b = fixture();
  b.run("practiceRepository.legacy.withDraft(saved => {saved.reviewCards=[{id:payload,status:payload,language:\"en-US\",label:payload,topic\
:payload,question:payload,before:payload,after:payload,tags:[payload],intervalDays:payload,repetitions:\"Infinity\",lapses:payload\
,grammarIssue:payload,grammarExplanation:payload,grammarRule:payload,grammarExample:payload,sourceType:\"script\",sourceScriptId:p\
ayload}];});");
  setLibraryStatus(b, 'all');
  b.run('reviewController.render();');
  await safeHtml(b.get('#reviewLibrary').innerHTML);
  assert.ok(!/\b(?:Infinity|NaN)\b/.test(b.get('#reviewLibrary').innerHTML));
  b.run("practiceRepository.legacy.withDraft(saved => {saved.reviewCards[0].status=\"active malicious-class\";}); reviewController.render();");
  await safeHtml(b.get('#reviewLibrary').innerHTML);
});

test('BYOK API usage and project renderers reject unsafe data through the module interface', async () => {
  const b = fixture(), byok = createByok(b), projects = b.run('aiSettings.projects');
  b.run(`\
practiceRepository.legacy.withDraft(saved => {saved.apiUsage=[{createdAt:'\
${date}\
',projectName:payload,model:payload,provider:payload,status:payload,error:payload,inputTokens:'Infinity',outputTokens:payload,inpu\
tRate:'Infinity',outputRate:payload,estimatedCost:'Infinity',priced:true}];});\
`);
  b.get('#apiUsagePeriod').value = 'all'; b.get('#apiUsageKind').value = 'all';
  byok.renderApiUsageDashboard();
  await safeHtml(b.get('#apiUsageList').innerHTML);
  assert.ok(!/\b(?:Infinity|NaN)\b/.test(b.get('#apiUsageList').innerHTML));
  b.run("practiceRepository.legacy.withDraft(saved => {saved.apiUsage[0].status=\"success malicious-class\";});");
  byok.renderApiUsageDashboard();
  await safeHtml(b.get('#apiUsageList').innerHTML);
  projects[0].id = attack; projects[0].name = attack;
  byok.renderProjectSettings();
  await safeHtml(b.get('#projectSelect').innerHTML);
});

test('custom model input is rendered as text through the BYOK module interface', async () => {
  const b = fixture(), byok = createByok(b);
  b.get('#modelSelect').value = '__custom__';
  b.get('#modelInput').value = attack;
  byok.applySelectedModelPricing();
  await safeHtml(b.get('#modelPricingHint').innerHTML);
  assert.equal(b.get('#modelPricingHint').textContent.includes(attack), false);
});

test('trend SVGs encode dates and accept only finite numbers and allowlisted series classes', async () => {
  const b = fixture();
  b.run("practiceRepository.legacy.withDraft(saved => {saved.history=[{date:payload,score:\"Infinity\",metrics:{structure:payload,detail:\"\
Infinity\",fluency:payload}}];}); state.trendPeriod=\"all\"; renderScoreTrends();");
  for (const id of ['scoreTrendChart', 'metricTrendChart', 'trendSummary']) {
    await safeHtml(b.get(`#${id}`).innerHTML);
    assert.ok(!/\b(?:Infinity|NaN)\b/.test(b.get(`#${id}`).innerHTML));
  }
  await safeHtml(b.run('PracticeStats.trendSvg(saved.history,[{label:payload,className:"series-overall malicious-class",value:()=>payload}])'));
});

test('malicious backup data remains inert after import and a fresh app reload', async () => {
  const b = fixture();
  const backup = { format: 'table-topics-practice-backup', data: { language: 'en-US',
    practice: { history: [{ id: attack, date: '2026-11-10', topic: attack, question: attack, answer: attack, score: 50 }],
      reviewCards: [{ id: attack, status: 'active', before: attack, after: attack, language: 'en-US',
        dueAt: '2026-11-10T00:00:00Z', intervalDays: 0 }] },
    aiSettings: { activeId: 'builtin', projects: [{ id: 'builtin', provider: 'builtin', name: attack }] } } };
  b.context.backupFile = { text: async () => JSON.stringify(backup) };
  b.context.confirm = () => true;
  b.window.tableTopicsCloud.replaceData = async () => true;
  await b.run('importBackupFile(backupFile)');
  assert.equal(JSON.parse(b.storage.get('tableTopicsPractice.v1')).history[0].answer, attack);
  const reloaded = fixture(b.storage);
  reloaded.run('renderHistory();reviewController.render();');
  await safeHtml(reloaded.get('#historyList').innerHTML);
  await safeHtml(reloaded.get('#reviewLibrary').innerHTML);
});

test('normal history markup, card identifiers, note text and pricing links retain their display', async () => {
  const b = fixture(), byok = createByok(b);
  b.run("practiceRepository.legacy.withDraft(saved => {saved.history=[{id:\"practice_1\",topic:\"Gardens\",question:\"Why?\",date:\"2026-11\
-10\",score:85}];});renderHistory();");
  assert.equal(b.get('#historyList').innerHTML, '<article class="history-item" data-history-index="0" tabindex="0" role="button"><div class="history-score">85</div><div><h4>Gardens</h4><p>Why?</p></div><time>2026-11-10</time></article>');
  b.run('practiceRepository.legacy.withDraft(saved => {saved.reviewCards=[{id:"practice_1:0",status:"archived",before:"I agree.",after:"I fully agree.",intervalDays:3,repetitions:2,lapses:0}];});');
  setLibraryStatus(b, 'all');
  b.run('reviewController.render();');
  const html = b.get('#reviewLibrary').innerHTML;
  await safeHtml(html);
  assert.ok(html.includes('data-library-edit="practice_1:0"'));
  assert.ok(html.includes('library-status status-archived'));
  b.context.note = 'Speaker\'s "opening"';
  b.run('practiceController.presentReport({scoreDetails:[{before:70,after:90,beforeNote:note}]});');
  const root = await safeHtml(b.get('#coachReport').innerHTML);
  const titles = [];
  (function walk(node) { for (const attr of node.attrs || []) if (attr.name === 'title') titles.push(attr.value); for (const child of node.childNodes || []) walk(child); })(root);
  assert.ok(titles.includes('Speaker\'s "opening"'));
  b.get('#modelSelect').value = 'gpt-5.4-mini'; byok.applySelectedModelPricing();
  await safeHtml(b.get('#modelPricingHint').innerHTML);
  assert.ok(b.get('#modelPricingHint').innerHTML.includes('href="https://developers.openai.com/'));
});

test('system usage continues to create literal text nodes and renders only finite amounts', () => {
  const b = fixture();
  b.get('#apiUsagePeriod').value = 'all';
  b.run(`\
practiceRepository.legacy.withDraft(saved => {saved.apiUsage=[{createdAt:'\
${date}\
',projectName:payload,model:payload,provider:'system',kind:'transcription',inputTokens:'Infinity',outputTokens:payload,estimatedCo\
st:'Infinity',status:'error'}];});renderApiUsageDashboard();\
`);
  const row = b.get('#apiUsageList').children[0];
  assert.equal(row.htmlWrites, 0);
  assert.equal(row.children[1].textContent, attack);
  assert.equal(row.children[4].textContent, 'US$0.000000');
});