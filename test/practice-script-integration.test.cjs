const { test } = require('node:test');
const assert = require('node:assert/strict');
const { app, Element } = require('./helpers/frontend.cjs');

for (const [locale, replace] of [['en-US', 'import'], ['zh-TW', 'remote'], ['ja-JP', 'import'], ['ar', 'remote']]) {
  for (const operation of ['paragraph', 'full', 'transcribe']) {
    test(`${locale} ${operation} restores controls and explains a stale ${replace} result`, async () => {
      const b = app({ signedIn: false, now: '2026-11-29T04:00:00Z' });
      const messages = require(`../public/locales/${locale}.json`).messages;
      b.context.I18n.translate = key => messages[key] || key;
      b.context.document.querySelector = selector => {
        if (!b.nodes.has(selector)) b.nodes.set(selector, new Element());
        return b.nodes.get(selector);
      };
      b.context.before = { history: [], scripts: [{ id: 's', paragraphs: [{ id: 'p', text: 'Original' }] }] };
      b.context.after = { history: [], scripts: [{ id: 's', paragraphs: [{ id: 'p', text: 'Imported' }] }] };
      b.run("practiceRepository.restoreRemote(before); state.currentScriptId='s'; state.language='en-US';");
      b.context.button = new Element('button');
      let release;
      if (operation === 'paragraph') {
        b.context.hold = () => new Promise(resolve => { release = resolve; });
        b.run('analyzeScriptParagraphAI=hold; globalThis.pending=analyzeScriptParagraph("p",button);');
      } else if (operation === 'full') {
        b.context.hold = () => new Promise(resolve => { release = resolve; });
        b.run('reviewWholeScriptAI=hold; globalThis.pending=runFullScriptReview();');
      } else {
        b.context.fetch = () => new Promise(resolve => { release = resolve; });
        b.run(`globalThis.pending=transcribeScriptParagraph(new Blob(['audio'],{type:'audio/webm'}),'p',{
          id:'byok',provider:'openai',apiKey:'fake',transcriptionEndpoint:'https://fake.invalid',transcriptionModel:'fake',smartCorrection:false});`);
      }
      b.run(replace === 'import' ? 'practiceRepository.replaceFromImport(after,()=>{});' : 'practiceRepository.restoreRemote(after);');
      release(operation === 'transcribe' ? Response.json({ text: 'Late', usage: { input_tokens: 1 } }) : { overview: 'Late', summary: 'Late' });
      await b.context.pending;
      const root = b.run('practiceRepository.getSnapshot()');
      assert.equal(root.scripts[0].paragraphs[0].text, 'Imported');
      assert.equal(root.scripts[0].paragraphs[0].analyses.length, 0);
      assert.equal(root.scripts[0].fullReviews.length, 0);
      assert.ok(messages['practice.resultDiscarded']);
      assert.equal(b.get('#toast').textContent, messages['practice.resultDiscarded']);
      assert.equal(b.get('#toast').textContent.includes('Stale practice reference'), false);
      if (operation === 'paragraph') assert.equal(b.context.button.disabled, false);
      if (operation === 'full') assert.equal(b.get('#fullScriptReviewButton').disabled, false);
      if (operation === 'transcribe') assert.equal(root.apiUsage.length, 1);
    });
  }
}
