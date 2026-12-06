/* Re-enable by setting ENABLE_BYOK=true in public/app.js after reviewing the provider UI. */
/* Configure provider, API key, endpoint and model; API transcription needs its own model and endpoint. */
/* Verify with npm test, npx playwright test, test/byok.test.cjs and test/html-security.test.cjs. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Byok = factory();
})(globalThis, function () {
  const OPENAI_PRICING_URL = 'https://developers.openai.com/api/docs/pricing?latest-pricing=batch';
  const CLAUDE_PRICING_URL = 'https://platform.claude.com/docs/en/about-claude/pricing';
  const MODEL_OPTIONS = {
    builtin: [['', '內建教練（不需模型）']],
    openai: [
      ['gpt-5.6-sol', 'GPT-5.6 Sol'], ['gpt-5.6-terra', 'GPT-5.6 Terra'],
      ['gpt-5.6-luna', 'GPT-5.6 Luna'], ['gpt-5.4', 'GPT-5.4'],
      ['gpt-5.4-mini', 'GPT-5.4 mini'], ['gpt-5.4-nano', 'GPT-5.4 nano'],
      ['gpt-5.2', 'GPT-5.2'], ['gpt-5.1', 'GPT-5.1'], ['gpt-5', 'GPT-5'],
      ['gpt-5-mini', 'GPT-5 mini'], ['gpt-5-nano', 'GPT-5 nano'],
      ['gpt-4.1', 'GPT-4.1'], ['gpt-4.1-mini', 'GPT-4.1 mini'],
      ['gpt-4.1-nano', 'GPT-4.1 nano'], ['gpt-4o', 'GPT-4o'],
      ['gpt-4o-mini', 'GPT-4o mini'], ['o3', 'o3'], ['o4-mini', 'o4-mini']
    ],
    anthropic: [
      ['claude-opus-4-6', 'Claude Opus 4.6'],
      ['claude-sonnet-4-6', 'Claude Sonnet 4.6'],
      ['claude-opus-4-5', 'Claude Opus 4.5'],
      ['claude-sonnet-4-5', 'Claude Sonnet 4.5'],
      ['claude-haiku-4-5', 'Claude Haiku 4.5'],
      ['claude-opus-4-1', 'Claude Opus 4.1'],
      ['claude-opus-4-0', 'Claude Opus 4'], ['claude-sonnet-4-0', 'Claude Sonnet 4'],
      ['claude-3-7-sonnet-latest', 'Claude Sonnet 3.7'],
      ['claude-3-5-haiku-latest', 'Claude Haiku 3.5'],
      ['claude-3-haiku-20240307', 'Claude Haiku 3']
    ],
    compatible: [
      ['openai/gpt-4.1', 'GitHub Models · GPT-4.1'],
      ['openai/gpt-4.1-mini', 'GitHub Models · GPT-4.1 mini'],
      ['meta/llama-4-scout-17b-16e-instruct', 'GitHub Models · Llama 4 Scout']
    ]
  };
  const MODEL_PRICING = {
    'gpt-5.6-sol': { input: 5, cachedInput: .5, cacheWrite: 6.25, output: 30,
      longContext: { input: 10, cachedInput: 1, cacheWrite: 12.5, output: 45 },
      provider: 'OpenAI', url: OPENAI_PRICING_URL, note: 'Standard · Short context' },
    'gpt-5.6-terra': { input: 2, cachedInput: .2, cacheWrite: 2.5, output: 12,
      longContext: { input: 4, cachedInput: .4, cacheWrite: 5, output: 18 },
      provider: 'OpenAI', url: OPENAI_PRICING_URL, note: 'Standard · Short context' },
    'gpt-5.6-luna': { input: .2, cachedInput: .02, cacheWrite: .25, output: 1.2,
      longContext: { input: .4, cachedInput: .04, cacheWrite: .5, output: 1.8 },
      provider: 'OpenAI', url: OPENAI_PRICING_URL, note: 'Standard · Short context' },
    'gpt-5.4': { input: 2.5, output: 15, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-5.4-mini': { input: .75, output: 4.5, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-5.4-nano': { input: .2, output: 1.25, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-5.2': { input: 1.75, output: 14, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-5.1': { input: 1.25, output: 10, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-5': { input: 1.25, output: 10, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-5-mini': { input: .25, output: 2, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-5-nano': { input: .05, output: .4, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-4.1': { input: 2, output: 8, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-4.1-mini': { input: .4, output: 1.6, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-4.1-nano': { input: .1, output: .4, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-4o': { input: 2.5, output: 10, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'gpt-4o-mini': { input: .15, output: .6, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    o3: { input: 2, output: 8, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'o4-mini': { input: 1.1, output: 4.4, provider: 'OpenAI', url: OPENAI_PRICING_URL },
    'claude-opus-4-6': { input: 5, output: 25, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-sonnet-4-6': { input: 3, output: 15, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-opus-4-5': { input: 5, output: 25, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-sonnet-4-5': { input: 3, output: 15, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-haiku-4-5': { input: 1, output: 5, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-opus-4-1': { input: 15, output: 75, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-opus-4-0': { input: 15, output: 75, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-sonnet-4-0': { input: 3, output: 15, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-3-7-sonnet-latest': { input: 3, output: 15, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-3-5-haiku-latest': { input: .8, output: 4, provider: 'Anthropic', url: CLAUDE_PRICING_URL },
    'claude-3-haiku-20240307': { input: .25, output: 1.25, provider: 'Anthropic', url: CLAUDE_PRICING_URL }
  };

  function create({ enabled = false, document, fetch, repository, getProjects, getProject, getActiveProjectId,
    getActiveProject, getManagedProject, updateProject, createProject, deleteProject,
    setActiveProject, persistSettings, getLocale, t, ui, escapeHtml, safeUrl,
    finiteNumber, makeId, callSystemText, renderSystemUsageDashboard,
    renderManagedProjectSettings, saveManagedProject, selectProvider, interpretResponse,
    normalizeApiUsage, defaultPrompts,
    polishTranscript, toast }) {
    const $ = selector => document.querySelector(selector);
    const providerDefaults = provider => provider === 'openai'
      ? { model: 'gpt-5.4-mini', endpoint: 'https://api.openai.com/v1/responses',
        transcriptionModel: 'gpt-4o-mini-transcribe',
        transcriptionEndpoint: 'https://api.openai.com/v1/audio/transcriptions' }
      : provider === 'anthropic'
        ? { model: 'claude-sonnet-4-5', endpoint: 'https://api.anthropic.com/v1/messages',
          transcriptionModel: '', transcriptionEndpoint: '' }
        : provider === 'compatible'
          ? { model: 'openai/gpt-4.1',
            endpoint: 'https://models.github.ai/inference/chat/completions',
            transcriptionModel: 'whisper-1', transcriptionEndpoint: '' }
          : { model: '', endpoint: '', transcriptionModel: '', transcriptionEndpoint: '' };

    function selectedModel() {
      return $('#modelSelect').value === '__custom__'
        ? $('#modelInput').value.trim() : $('#modelSelect').value;
    }
    function populateModelSelect(provider, currentModel = '') {
      const select = $('#modelSelect'), options = MODEL_OPTIONS[provider] || [];
      select.innerHTML = options.map(([value, label]) =>
        `<option value="${escapeHtml(value)}">${escapeHtml(label)} · ${escapeHtml(value || ui('免設定', 'No model required'))}</option>`).join('') +
        `<option value="__custom__">${ui('其他／自訂模型…', 'Other / custom model…')}</option>`;
      const known = options.some(([value]) => value === currentModel);
      select.value = known ? currentModel : '__custom__';
      $('#modelInput').classList.toggle('hidden', known);
      $('#modelInput').value = known ? '' : currentModel;
    }
    function applySelectedModelPricing({ preserveExisting = false } = {}) {
      const model = selectedModel(), pricing = MODEL_PRICING[model];
      const input = $('#costInputRate'), output = $('#costOutputRate'), hint = $('#modelPricingHint');
      if (pricing) {
        if (!preserveExisting || (!Number(input.value) && !Number(output.value))) {
          input.value = pricing.input; output.value = pricing.output;
        }
        hint.innerHTML = `${ui('已自動填入', 'Auto-filled from')} ${escapeHtml(pricing.provider)}` +
          `${pricing.note ? ` · ${escapeHtml(pricing.note)}` : ''} · ` +
          `<a href="${escapeHtml(safeUrl(pricing.url))}" target="_blank" rel="noopener">` +
          `${ui('查看官方計價', 'Official pricing')}</a> · ${ui('仍可自行修改', 'You can edit these rates')}`;
      } else {
        if (!preserveExisting) { input.value = ''; output.value = ''; }
        hint.textContent = model
          ? ui('這個模型沒有可驗證的預設費率，請依供應商最新計價自行填寫。',
            'No verified preset is available for this model. Enter the provider’s latest rates.')
          : ui('內建教練不會產生 API 費用。', 'The built-in coach has no API cost.');
      }
      renderApiUsageDashboard();
    }
    function filteredApiUsage() {
      const period = $('#apiUsagePeriod')?.value || 'month';
      const kind = $('#apiUsageKind')?.value || 'all', now = Date.now();
      const month = new Date().toISOString().slice(0, 7);
      return (repository.getReadOnlySnapshot().apiUsage || []).filter(item => {
        if (kind !== 'all' && (kind === 'agent'
          ? item.kind === 'transcription' : item.kind !== kind)) return false;
        if (period === 'month') return item.createdAt?.startsWith(month);
        if (period === 'all') return true;
        return now - new Date(item.createdAt).getTime() <= Number(period) * 86400000;
      });
    }
    function formatTokenCount(value) {
      return new Intl.NumberFormat(getLocale()).format(finiteNumber(value));
    }
    function renderApiUsageDashboard() {
      if (!enabled) return renderSystemUsageDashboard();
      if (!$('#apiUsageList')) return;
      const all = repository.getReadOnlySnapshot().apiUsage || [];
      const usage = filteredApiUsage(), month = new Date().toISOString().slice(0, 7);
      const monthCost = all.filter(item => item.createdAt?.startsWith(month)
        ).reduce((total, item) => total + finiteNumber(item.estimatedCost), 0);
      const sum = key => usage.reduce((total, item) => total + finiteNumber(item[key]), 0);
      $('#apiUsageCalls').textContent = formatTokenCount(usage.length);
      $('#apiUsageInputTokens').textContent = formatTokenCount(sum('inputTokens'));
      $('#apiUsageOutputTokens').textContent = formatTokenCount(sum('outputTokens'));
      $('#apiUsageTotalCost').textContent = `US$${finiteNumber(sum('estimatedCost')).toFixed(6)}`;
      $('#headerApiCost').textContent = `US$${finiteNumber(monthCost).toFixed(4)}`;
      $('#apiUsageList').innerHTML = usage.length ? usage.map(renderUsageRow).join('')
        : `<tr><td colspan="6" class="empty">${ui('這段期間沒有 API 呼叫紀錄。', 'No API calls in this period.')}</td></tr>`;
    }
    function renderUsageRow(item) {
      const inputCost = finiteNumber(item.inputTokens) / 1e6 * finiteNumber(item.inputRate);
      const outputCost = finiteNumber(item.outputTokens) / 1e6 * finiteNumber(item.outputRate);
      const priced = item.priced || item.inputRate || item.outputRate;
      const cost = value => priced ? `US$${finiteNumber(value).toFixed(6)}` : ui('無費率', 'No rate');
      return `<tr><td><strong>${escapeHtml(new Date(item.createdAt).toLocaleString(getLocale()))}</strong>` +
        `<small>${escapeHtml(item.projectName || '')} · ${item.kind === 'transcription'
          ? ui('語音轉文字', 'Transcription') : ui('文字 Agent', 'Text agent')}</small></td>` +
        `<td><strong>${escapeHtml(item.model || item.provider || 'API')}</strong>` +
        `<small>${escapeHtml(item.provider || '')}</small></td>` +
        `<td><b>${cost(inputCost)}</b><small>${formatTokenCount(item.inputTokens)} tokens · US$` +
        `${finiteNumber(item.inputRate).toFixed(2)}/1M</small></td>` +
        `<td><b>${cost(outputCost)}</b><small>${formatTokenCount(item.outputTokens)} tokens · US$` +
        `${finiteNumber(item.outputRate).toFixed(2)}/1M</small></td>` +
        `<td class="api-ledger-total">${cost(finiteNumber(item.estimatedCost))}</td>` +
        `<td><span class="api-ledger-state ${['success', 'error'].includes(item.status)
          ? item.status : 'error'}">${item.status === 'success' ? ui('成功', 'Success')
          : ui('失敗', 'Failed')}</span>${item.error ? `<small class="api-call-error" ` +
          `title="${escapeHtml(item.error)}">${escapeHtml(item.error)}</small>` : ''}</td></tr>`;
    }
    function recordApiUsage(project, { usage = {}, status = 'success', error = '',
      kind = 'agent', startedAt = Date.now() } = {}) {
      const tokens = normalizeApiUsage(usage);
      const inputRate = Math.max(0, Number(project.inputTokenRate) || 0);
      const outputRate = Math.max(0, Number(project.outputTokenRate) || 0);
      const estimatedCost = tokens.inputTokens / 1e6 * inputRate + tokens.outputTokens / 1e6 * outputRate;
      repository.appendUsage({ id: makeId('usage'), createdAt: new Date().toISOString(),
        projectId: project.id || '', projectName: project.name || '', provider: project.provider || '',
        model: project.model || '', kind, status, error: String(error || ''), ...tokens,
        inputRate, outputRate, estimatedCost, priced: Boolean(inputRate || outputRate),
        durationMs: Date.now() - startedAt });
      renderApiUsageDashboard();
    }
    async function callAgent(instruction, project, kind = 'agent', creditExhausted = false) {
      if (project.provider === 'system') return callSystemText(instruction, project, kind);
      if (!enabled) {
        throw Object.assign(new Error(t('systemAi.signInHint')),
          interpretResponse(creditExhausted ? 402 : 401));
      }
      if (!project.apiKey || !project.endpoint || !project.model) {
        throw new Error('Please configure an API key, endpoint, and model.');
      }
      const system = `${project.prompt || ui(defaultPrompts.zh, defaultPrompts.en)}` +
        `\n${ui('請依照要求的格式回覆，不要使用 Markdown 程式碼區塊。',
          'Follow the requested output format exactly. Do not use Markdown code fences.')}`;
      const startedAt = Date.now();
      let response, data, recorded = false;
      try {
        response = await requestProvider(project, system, instruction);
        data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const message = data?.error?.message || data?.message || `API error ${response.status}`;
          recordApiUsage(project, { usage: data?.usage, status: 'error', error: message, startedAt });
          recorded = true;
          throw new Error(message);
        }
        recordApiUsage(project, { usage: data?.usage, status: 'success', startedAt });
        recorded = true;
        return responseText(project.provider, data);
      } catch (error) {
        if (!recorded) recordApiUsage(project, { status: 'error', error: error.message, startedAt });
        throw error;
      }
    }
    function requestProvider(project, system, instruction) {
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${project.apiKey}` };
      if (project.provider === 'openai') {
        return fetch(project.endpoint, { method: 'POST', headers,
          body: JSON.stringify({ model: project.model, instructions: system, input: instruction }) });
      }
      if (project.provider === 'anthropic') {
        return fetch(project.endpoint, { method: 'POST', headers: {
          'Content-Type': 'application/json', 'x-api-key': project.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true' },
          body: JSON.stringify({ model: project.model, max_tokens: 5000, system,
            messages: [{ role: 'user', content: instruction }] }) });
      }
      return fetch(project.endpoint, { method: 'POST', headers,
        body: JSON.stringify({ model: project.model,
          messages: [{ role: 'system', content: system }, { role: 'user', content: instruction }],
          temperature: .7 }) });
    }
    function responseText(provider, data) {
      if (provider === 'openai') return data.output_text || data.output?.flatMap(item =>
        item.content || []).map(item => item.text).filter(Boolean).join('') || '';
      if (provider === 'anthropic') return data.content?.map(item => item.text || '').join('') || '';
      return data.choices?.[0]?.message?.content || '';
    }
    function renderProjectSettings(fallback = renderManagedProjectSettings) {
      if (!enabled) return fallback(true);
      const select = $('#projectSelect');
      select.innerHTML = getProjects().map(project =>
        `<option value="${escapeHtml(project.id)}">${escapeHtml(project.name)}</option>`).join('');
      select.value = getActiveProjectId();
      loadProjectForm();
      $('#activeProjectLabel').textContent = getActiveProject().name;
    }
    function loadProjectForm() {
      const project = getProject($('#projectSelect').value) || getActiveProject();
      const defaults = providerDefaults(project.provider);
      $('#projectNameInput').value = project.name;
      $('#providerSelect').value = project.provider;
      populateModelSelect(project.provider, project.model || defaults.model || '');
      $('#endpointInput').value = project.endpoint || '';
      $('#apiKeyInput').value = project.apiKey || '';
      $('#transcriptionModeSelect').value = project.transcriptionMode || 'browser';
      $('#transcriptionModelInput').value = project.transcriptionModel || defaults.transcriptionModel || '';
      $('#transcriptionEndpointInput').value = project.transcriptionEndpoint || defaults.transcriptionEndpoint || '';
      $('#smartCorrectionInput').checked = project.smartCorrection !== false;
      $('#promptInput').value = getLocale() === 'en-US' && project.prompt === defaultPrompts.zh
        ? defaultPrompts.en : (project.prompt || ui(defaultPrompts.zh, defaultPrompts.en));
      $('#costInputRate').value = project.inputTokenRate ?? '';
      $('#costOutputRate').value = project.outputTokenRate ?? '';
      applySelectedModelPricing({ preserveExisting: true });
      syncTranscriptionQuickPicker();
    }
    function saveProject() {
      const id = $('#projectSelect').value;
      if (!getProject(id)) return;
      updateProject(id, { name: $('#projectNameInput').value.trim() || ui('未命名專案', 'Untitled project'),
        provider: $('#providerSelect').value, model: selectedModel(),
        endpoint: $('#endpointInput').value.trim(), apiKey: $('#apiKeyInput').value.trim(),
        transcriptionMode: $('#transcriptionModeSelect').value,
        transcriptionModel: $('#transcriptionModelInput').value.trim(),
        transcriptionEndpoint: $('#transcriptionEndpointInput').value.trim(),
        smartCorrection: $('#smartCorrectionInput').checked,
        prompt: $('#promptInput').value.trim() || defaultPrompts.zh,
        inputTokenRate: Math.max(0, Number($('#costInputRate').value) || 0),
        outputTokenRate: Math.max(0, Number($('#costOutputRate').value) || 0) });
      setActiveProject(id);
      persistSettings();
      renderProjectSettings();
      syncTranscriptionQuickPicker();
      $('#settingsDialog').close();
      toast(ui('已啟用自備金鑰專案', 'BYOK project enabled'));
    }
    function syncTranscriptionQuickPicker(fallback) {
      if (!enabled) return fallback?.();
      const project = getActiveProject();
      if ($('#transcriptionModeQuick')) {
        $('#transcriptionModeQuick').value = project.transcriptionMode || 'browser';
      }
      const message = project.transcriptionMode === 'api'
        ? ui(`API 模式已啟用：${project.transcriptionModel || '尚未設定模型'}`,
          `API mode enabled: ${project.transcriptionModel || 'model not configured'}`)
        : ui('目前使用瀏覽器即時辨識，不會呼叫 Audio API。',
          'Browser live recognition is active. The Audio API will not be called.');
      setTranscriptionApiStatus(message);
    }
    function setTranscriptionApiStatus(message, type = '') {
      const element = $('#transcriptionApiStatus');
      if (!element) return;
      element.textContent = message;
      element.className = `transcription-api-status ${type}`.trim();
    }
    function initialize() {
      if (!enabled) {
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
    }
    function initializeSettings() {
      $('#saveProjectButton').onclick = enabled ? saveProject : saveManagedProject;
      if (!enabled) return;
      $('#projectSelect').onchange = loadProjectForm;
      $('#providerSelect').onchange = event => {
        const defaults = providerDefaults(event.target.value);
        populateModelSelect(event.target.value, defaults.model);
        applySelectedModelPricing();
        $('#endpointInput').value = defaults.endpoint;
        if (defaults.transcriptionModel) $('#transcriptionModelInput').value = defaults.transcriptionModel;
        if (defaults.transcriptionEndpoint) $('#transcriptionEndpointInput').value = defaults.transcriptionEndpoint;
      };
      $('#modelSelect').onchange = event => {
        $('#modelInput').classList.toggle('hidden', event.target.value !== '__custom__');
        if (event.target.value === '__custom__') $('#modelInput').focus();
        applySelectedModelPricing();
      };
      $('#newProjectButton').onclick = () => {
        const project = { id: makeId('project'), name: ui('新 AI 專案', 'New AI project'),
          provider: 'openai', apiKey: '', prompt: '', ...providerDefaults('openai') };
        createProject(project); setActiveProject(project.id); persistSettings();
        renderProjectSettings();
      };
      $('#deleteProjectButton').onclick = () => {
        if (getProjects().length === 1) return toast(ui('至少需要保留一個專案', 'Keep at least one project'));
        deleteProject($('#projectSelect').value); persistSettings();
        renderProjectSettings();
      };
      $('#saveProjectButton').onclick = saveProject;
      $('#toggleKeyButton').onclick = () => {
        const input = $('#apiKeyInput');
        input.type = input.type === 'password' ? 'text' : 'password';
        $('#toggleKeyButton').textContent = input.type === 'password'
          ? ui('顯示', 'Show') : ui('隱藏', 'Hide');
      };
      $('#modelInput').onchange = () => applySelectedModelPricing();
      $('#testConnectionButton').onclick = testAgentConnection;
      for (const id of ['costInputRate', 'costOutputRate']) {
        $(`#${id}`).oninput = () => {
          const project = getProject($('#projectSelect').value);
          if (project) {
            updateProject(project.id, { [id === 'costInputRate' ? 'inputTokenRate' : 'outputTokenRate']:
              Math.max(0, Number($(`#${id}`).value) || 0) });
            persistSettings();
          }
          renderApiUsageDashboard();
        };
      }
    }
    function changeTranscriptionMode(mode) {
      const project = getActiveProject(), defaults = providerDefaults(project.provider);
      updateProject(project.id, { transcriptionMode: mode,
        transcriptionModel: project.transcriptionModel || defaults.transcriptionModel,
        transcriptionEndpoint: project.transcriptionEndpoint || defaults.transcriptionEndpoint });
      persistSettings();
      $('#transcriptionModeSelect').value = mode;
      $('#transcriptionModelInput').value = project.transcriptionModel || '';
      $('#transcriptionEndpointInput').value = project.transcriptionEndpoint || '';
      syncTranscriptionQuickPicker();
      toast(ui(mode === 'api' ? '已切換為 API 高品質轉錄' : '已切換為瀏覽器即時辨識',
        mode === 'api' ? 'API transcription enabled' : 'Browser live recognition enabled'));
    }
    function testAgentConnection() {
      const draft = { name: $('#projectNameInput').value, provider: $('#providerSelect').value,
        model: selectedModel(), endpoint: $('#endpointInput').value.trim(),
        apiKey: $('#apiKeyInput').value.trim(), prompt: $('#promptInput').value,
        inputTokenRate: Math.max(0, Number($('#costInputRate').value) || 0),
        outputTokenRate: Math.max(0, Number($('#costOutputRate').value) || 0) };
      const button = $('#testConnectionButton');
      const setStatus = (type, title, detail) => {
        $('#connectionTestStatus').className = `connection-test-status ${type}`;
        $('#connectionTestIcon').textContent = type === 'success' ? '✓' : type === 'error' ? '!' : '⋯';
        $('#connectionTestTitle').textContent = title;
        $('#connectionTestDetail').textContent = detail || '';
      };
      const missing = [!draft.apiKey && 'API Key', !draft.endpoint && 'Endpoint',
        !draft.model && ui('模型', 'Model')].filter(Boolean);
      if (missing.length) return setStatus('error', ui('設定尚未完成', 'Configuration is incomplete'),
        ui(`請先填寫：${missing.join('、')}`, `Please provide: ${missing.join(', ')}`));
      button.disabled = true;
      button.textContent = ui('測試中…', 'Testing…');
      const startedAt = Date.now();
      Promise.race([callAgent('Reply with only OK.', draft), new Promise((_, reject) =>
        setTimeout(() => reject(new Error(ui('連線逾時（20 秒）', 'Connection timed out after 20 seconds'))), 20000))])
        .then(() => setStatus('success', ui('API 連線成功', 'API connection successful'),
          ui('API Key、Endpoint 與模型均可使用。', 'The API key, endpoint, and model are working.')))
        .catch(error => setStatus('error', ui('API 連線失敗', 'API connection failed'), error.message))
        .finally(() => {
          button.disabled = false;
          button.textContent = ui('測試連線', 'Test connection');
        });
    }
    async function transcribeAudioBlobWithRaw(blob, project, systemTranscribe) {
      if (!enabled || project.provider === 'system') {
        const result = await systemTranscribe(blob, project);
        return typeof result === 'string' ? { text: result, rawText: result } : result;
      }
      setTranscriptionApiStatus(ui(`正在呼叫 Audio API：${project.transcriptionModel}`,
        `Calling Audio API: ${project.transcriptionModel}`), 'calling');
      $('#recordStatus').textContent = ui('第一階段：Audio-to-Text 進行中',
        'Stage 1: Audio-to-Text in progress');
      const startedAt = Date.now();
      try {
        const type = blob.type || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const form = new FormData();
        form.append('file', blob, `recording.${ext}`);
        form.append('model', project.transcriptionModel);
        form.append('prompt', [
          'Use natural punctuation and preserve all spoken content, audible fillers, hesitations, and repetitions verbatim.',
          'Do not omit or clean up spoken words.',
          'Automatically detect each spoken language. Never translate.',
          'Keep Chinese as Chinese, English as English, and preserve mixed Chinese-English sentences.'
        ].join(' '));
        const response = await fetch(project.transcriptionEndpoint, { method: 'POST',
          headers: { Authorization: `Bearer ${project.apiKey}` }, body: form });
        const data = await response.json().catch(() => ({}));
        const message = data?.error?.message || data?.message || `HTTP ${response.status}`;
        recordApiUsage({ ...project, model: project.transcriptionModel }, {
          usage: data?.usage, status: response.ok ? 'success' : 'error',
          error: response.ok ? '' : message, kind: 'transcription', startedAt });
        if (!response.ok) throw new Error(message);
        const rawText = String(data.text || data.transcript || data.output_text || '').trim();
        if (!rawText) throw new Error(ui('Audio API 沒有回傳逐字稿', 'Audio API returned no transcript'));
        let finalText = rawText;
        if (project.smartCorrection !== false) {
          $('#recordStatus').textContent = ui('第二階段：Agent 正在校正文字與標點⋯',
            'Stage 2: Agent is correcting text and punctuation…');
          setTranscriptionApiStatus(ui('Audio API 成功，正在使用 Agent 智慧校正⋯',
            'Audio API succeeded; Agent cleanup in progress…'), 'calling');
          finalText = await polishTranscript(rawText, project);
        }

        const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
        const time = new Intl.DateTimeFormat(getLocale(), { hour: '2-digit', minute: '2-digit',
          second: '2-digit' }).format(new Date());
        setTranscriptionApiStatus(ui(`✓ Audio API 已成功調用 · ${project.transcriptionModel} · ${time}`,
          `✓ Audio API called successfully · ${project.transcriptionModel} · ${time}`), 'success');
        $('#recordStatus').textContent = ui('智慧轉錄完成，可繼續錄製',
          'Smart transcription complete. You can continue recording.');
        return { text: finalText, rawText };
      } catch (error) {
        setTranscriptionApiStatus(`${ui('Audio API 調用失敗', 'Audio API call failed')}: ${error.message}`, 'error');
        toast(`${ui('Audio-to-Text 失敗', 'Audio-to-Text failed')}: ${error.message}`);
        $('#recordStatus').textContent = ui('轉錄失敗，請檢查 Endpoint、模型與 API Key',
          'Transcription failed. Check endpoint, model, and API key.');
      }
    }
    function refreshManagedSettings(fallback) {
      if (!enabled) fallback();
    }
    function getProjectForProvider(current, signedIn, creditExhausted) {
      let selected = selectProvider({ signedIn, enableByok: enabled, project: current });
      if (selected === 'system' && creditExhausted) selected = 'builtin';
      return enabled && current?.provider === selected ? current : getManagedProject(selected);
    }
    async function transcribeAudioBlobV2(blob, project, systemTranscribe) {
      const result = await transcribeAudioBlobWithRaw(blob, project, systemTranscribe);
      return result?.text;
    }
    return { initialize, initializeSettings, getActiveProject: getProjectForProvider,
      callAgent, recordApiUsage, renderApiUsageDashboard, renderProjectSettings,
      syncTranscriptionQuickPicker, providerDefaults, applySelectedModelPricing,
      changeTranscriptionMode, refreshManagedSettings, transcribeAudioBlobV2,
      transcribeAudioBlobWithRaw };
  }

  return { create };
});
