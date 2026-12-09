(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SystemAIGateway = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function createSystemAiGateway({ SystemAI, fetch, getAccessToken, getOwner, repository,
    getSystemProject, systemAiUi, tokenController, normalizeUsage, makeId,
    now = () => Date.now(), t, enabled = false, byok = null,
    isCreditExhausted = () => false }) {
    function createOwnerClient(owner, clientFactory) {
      return SystemAI.createOwnerClient({ fetch, getAccessToken, getOwner, owner, clientFactory });
    }
    function recordUsage(project, data, { kind, startedAt, owner, status = 'success', error = '' }) {
      const usage = data?.usage || {};
      const tokens = normalizeUsage(usage);
      const system = project.provider === 'system';
      const inputRate = system ? 0 : Math.max(0, Number(project.inputTokenRate) || 0);
      const outputRate = system ? 0 : Math.max(0, Number(project.outputTokenRate) || 0);
      const estimatedCost = system ? Number(data?.cost) || 0
        : tokens.inputTokens / 1e6 * inputRate + tokens.outputTokens / 1e6 * outputRate;
      repository.appendUsage({ id: makeId('usage'), createdAt: new Date(now()).toISOString(),
        projectId: project.id || '', projectName: project.name || '', provider: project.provider || '',
        model: project.model || '', kind, status, error: String(error || ''), ...tokens,
        audioSeconds: Number(usage.audioSeconds) || 0, inputRate, outputRate, estimatedCost,
        priced: system || Boolean(inputRate || outputRate), durationMs: now() - startedAt });
      if (system) systemAiUi.setBalance(data?.balance, owner);
    }
    async function run(method, input, project, kind) {
      const owner = getOwner() || null;
      const startedAt = now();
      try {
        const result = await createOwnerClient(owner)[method](input);
        recordUsage(project, result, { kind, startedAt, owner });
        if (kind === 'analysis') {
          tokenController.setCheckIn(result.checkIn, { render: false });
        }
        return result;
      } catch (error) {
        if (error.code === 'credit_exhausted') systemAiUi.markExhausted(owner);
        throw error;
      }
    }
    function unavailable() {
      const error = SystemAI.interpretResponse(isCreditExhausted() ? 402 : 401);
      throw Object.assign(new Error(error.messageKey), error);
    }
    function respond(kind, instruction, project) {
      if (project?.provider !== 'system') {
        if (!enabled || !byok || project?.provider === 'builtin') return unavailable();
        return byok.respond(instruction, project, kind);
      }
      return run('respond', { instructions:
        `${project.prompt || t('systemAi.defaultPrompt')}\n${t('systemAi.jsonOnly')}`,
      input: instruction, kind }, project, kind).then(result => result.text);
    }
    function transcribeWithRaw(blob, project) {
      if (project?.provider !== 'system') {
        if (!enabled || !byok || project?.provider === 'builtin') return unavailable();
        return byok.transcribeAudioBlobWithRaw(blob, project);
      }
      if (SystemAI.isAudioTooLarge(blob.size)) {
        const error = Object.assign(new Error('systemAi.audioTooLarge'), {
          code: 'audio_too_large', messageKey: 'systemAi.audioTooLarge'
        });
        return Promise.reject(error);
      }
      return run('transcribe', { file: blob, prompt: t('systemAi.transcriptionPrompt') },
        project, 'transcription').then(result => ({ text: result.text, rawText: result.text }));
    }
    function transcribe(blob, project) {
      return Promise.resolve(transcribeWithRaw(blob, project)).then(result => result.text);
    }
    function translate(request) {
      return run('translate', request, getSystemProject(), 'translation');
    }
    return { respond, transcribe, transcribeWithRaw, translate,
      balance(owner = getOwner()) { return createOwnerClient(owner).balance(); },
      createOwnerClient,
      recordUsage(project, data, options) { return recordUsage(project, data, options); } };
  }
  return { createSystemAiGateway };
});
