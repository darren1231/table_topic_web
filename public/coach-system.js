(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CoachSystem = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function responseLanguageRule(locale) {
    if (locale === 'en-US') return 'IMPORTANT: Write every question, comment, label, and feedback field in English only. Do not use Chinese.';
    if (locale === 'ja-JP') return 'すべての質問、コメント、フィードバックを日本語だけで書いてください。';
    if (locale === 'ar') return 'مهم: اكتب كل سؤال وتعليق وتسمية وملاحظة باللغة العربية فقط.';
    return '所有題目、評論與回饋欄位都必須使用繁體中文。';
  }
  function buildQuestionPrompt(topic, language, count, locale) {
    return `${responseLanguageRule(locale)} Generate ${count} impromptu speaking questions about the topic “${topic}”. Language code: ${language}. Return only a JSON array of strings.`;
  }
  function buildAnalysisPrompt({ text, locale, practiceMode }) {
    const grammarRequirement = locale === 'en-US'
      ? 'The learner is practicing English but may deliberately speak Chinese when they do not know an English expression. Never translate ' +
        'those Chinese words or sentences. Preserve Chinese segments as Chinese and preserve mixed Chinese-English sentences as mixed. Inte' +
        'grate sentence improvement and grammar correction into comparisons. comparisons MUST contain exactly one item for EVERY sentence i' +
        'n the learner\'s answer, in the original order, without skipping short or grammatically correct sentences. Correct and explain gra' +
        'mmar only in the English portions. Each comparison must be {"label":"Sentence 1","before":"exact learner sentence","after":"a gram' +
        'matically correct, more natural sentence with the same meaning while retaining any Chinese text","isGrammarCorrect":false,"grammar' +
        'Issue":"identify the exact English error, say No English grammar error, or explain that the sentence contains a Chinese placeholde' +
        'r","grammarExplanation":"plain-language explanation of why it is wrong and why the improved sentence works","grammarRule":"the rel' +
        'evant English grammar rule","grammarExample":"one new short example using the same rule"}. Set isGrammarCorrect true when no Engli' +
        'sh grammar correction is required. Return grammarCorrections as an empty array to avoid duplicate sections. Include Grammar accura' +
        'cy as one scoreDetails category.'
      : 'Return grammarCorrections as an empty array.';
    const contentType = practiceMode === 'manuscript'
      ? 'This is a free-form speech manuscript with no question. Evaluate it as a standalone manuscript and improve its expression without ' +
        'inventing a prompt or changing its intended meaning.'
      : 'This is an answer to an impromptu speaking question.';
    const comparisonRule = locale === 'en-US'
      ? 'one integrated item per sentence as defined below'
      : 'at least 4 sentence-level items formatted as {"label":"focus","before":"an exact sentence or phrase from the learner text",' +
        '"after":"its rewritten sentence or phrase"}. The before and after fields MUST be text, NEVER scores or numbers';
    return [
      `${responseLanguageRule(locale)} ${contentType}`,
      'Create a detailed and practical speaking-coach report for the text below.',
      'Return only one JSON object. Required: overall, structure, detail, fluency (integer 0–100);',
      'strength, improve, summary; improvements (at least 3 items with title and detail);',
      `comparisons (${comparisonRule});`,
      'rewritten (a complete improved 1–2 minute speech); scoreDetails (at least 5 items formatted as',
      '{"name":"category","before":65,"after":90,"beforeNote":"comment","afterNote":"comment"};',
      'before and after MUST be integers only). Keep sentence rewrites exclusively in comparisons and',
      'numeric evaluations exclusively in scoreDetails; never duplicate or swap these schemas.',
      `improvedOverall (integer 0–100 only). ${grammarRequirement}`,
      `Check factual and wording errors. Evaluate position, logic, accuracy, emotional impact, and closing strength. Text: ${text}`
    ].join(' ');
  }
  function buildPolishPrompt(rawText) {
    return [
      'This is a raw multilingual speech-to-text transcript. Return only the cleaned transcript.',
      'Add natural punctuation and paragraph breaks and correct only obvious recognition errors.',
      'Preserve every audible filler and hesitation word, including repetitions; do not remove spoken repetitions.',
      'Preserve the language of every phrase exactly: never translate Chinese into English or English into Chinese.',
      'If the speaker switches languages within a sentence, keep that mixed-language structure.',
      'Do not add ideas, remove meaning, summarize, or change the speaker\'s style.',
      '', 'RAW TRANSCRIPT:', String(rawText)
    ].join('\n');
  }
  function detectLanguageDrift(rawText, polished) {
    const count = (text, pattern) => (String(text).match(pattern) || []).length;
    const rawCjk = count(rawText, /[\u3400-\u9fff]/g), polishedCjk = count(polished, /[\u3400-\u9fff]/g);
    const rawLatin = count(rawText, /[A-Za-z]/g), polishedLatin = count(polished, /[A-Za-z]/g);
    return (rawCjk > 3 && polishedCjk < rawCjk * 0.8)
      || (rawLatin > 8 && polishedLatin < rawLatin * 0.8);
  }
  function createCoachSystem({ getProject, builtinCoach, callAgent, getLocale, getPracticeMode,
    waitUntilReady = async () => {}, extractJson, normalizeCoachResult, ui, toast }) {
    async function generateQuestions(topic, language, count = 3) {
      await waitUntilReady();
      const project = getProject();
      if (project.provider === 'builtin') return builtinCoach.generateQuestions(topic, language, count);
      let output;
      try {
        output = await callAgent(buildQuestionPrompt(topic, language, count, getLocale()),
          project, 'questions');
      } catch (error) {
        if (error.fallbackToBuiltin) return builtinCoach.generateQuestions(topic, language, count);
        throw error;
      }
      const parsed = extractJson(output);
      if (!Array.isArray(parsed)) throw new Error('Agent returned invalid JSON');
      return parsed.slice(0, count);
    }
    async function analyze(text) {
      await waitUntilReady();
      const project = getProject();
      if (project.provider === 'builtin') return builtinCoach.analyze(text);
      let output;
      try {
        output = await callAgent(buildAnalysisPrompt({ text, locale: getLocale(),
          practiceMode: getPracticeMode() }), project, 'analysis');
      } catch (error) {
        if (error.fallbackToBuiltin) return builtinCoach.analyze(text);
        throw error;
      }
      const result = extractJson(output);
      result._rawResponse = output;
      return normalizeCoachResult(result, text);
    }
    async function polishTranscript(rawText, project = getProject()) {
      try {
        const polished = (await callAgent(buildPolishPrompt(rawText), project, 'polish')).trim();
        if (!polished) return rawText;
        if (detectLanguageDrift(rawText, polished)) {
          toast(ui('偵測到 Agent 可能改變原語言，已保留 Audio API 原始逐字稿',
            'The Agent may have changed the spoken language, so the original Audio API transcript was kept.'));
          return rawText;
        }
        return polished;
      } catch (error) {
        if (!error.systemHandled) toast(`${ui('Agent 智慧校正失敗，保留原始轉錄',
          'Agent cleanup failed; keeping the raw transcript')}: ${error.message}`);
        return rawText;
      }
    }
    return { generateQuestions, analyze, polishTranscript };
  }  return { responseLanguageRule, buildQuestionPrompt, buildAnalysisPrompt, buildPolishPrompt,
    detectLanguageDrift, createCoachSystem };
});
