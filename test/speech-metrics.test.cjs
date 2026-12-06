const assert = require('node:assert/strict');
const { test } = require('node:test');
const { countFillers, speakingRate, compareToRecent } = require('../public/speech-metrics.js');

test('counts four language filler vocabularies without matching ordinary substrings', () => {
  assert.deepEqual(countFillers('嗯，呃，那個，然後，就是，對啊。', 'zh-TW').fillers,
    { '嗯': 1, '呃': 1, '那個': 1, '然後': 1, '就是': 1, '對啊': 1 });
  assert.equal(countFillers('後來然後學會了', 'zh-TW').total, 0);
  assert.equal(countFillers('um, uh, like, you know, so, actually', 'en-US').total, 6);
  assert.equal(countFillers('I like the result', 'en-US').total, 0);
  assert.equal(countFillers('Do you know this?', 'en-US').total, 0);
  assert.equal(countFillers('えーと、あの、まあ、なんか。', 'ja-JP').total, 4);
  assert.equal(countFillers('مرحبا، آه، اممم، يَعْنِي، طيب، والله', 'ar').total, 5);
});

test('speaking rate uses script-appropriate units and needs ten recorded seconds', () => {
  assert.deepEqual(speakingRate('你好世界', 10, 'zh-TW'), { rate: 24, rateUnit: 'characters-per-minute' });
  assert.deepEqual(speakingRate('えーとこんにちは', 10, 'ja-JP'),
    { rate: 42, rateUnit: 'characters-per-minute' });
  assert.deepEqual(speakingRate('one two three four', 10, 'en-US'),
    { rate: 24, rateUnit: 'words-per-minute' });
  assert.deepEqual(speakingRate('واحد اثنان ثلاثة', 10, 'ar'),
    { rate: 18, rateUnit: 'words-per-minute' });
  assert.equal(speakingRate('one two', 9, 'en-US'), null);
  assert.equal(speakingRate('typed answer', null, 'en-US'), null);
});

test('comparison uses at most the ten latest same-language records', () => {
  const history = Array.from({ length: 12 }, (_, index) => ({ language: 'en-US',
    speechMetrics: { fillerTotal: index, rate: index * 10, rateUnit: 'words-per-minute' } }));
  history.push({ language: 'ja-JP', speechMetrics: { fillerTotal: 100, rate: 100,
    rateUnit: 'characters-per-minute' } });
  assert.deepEqual(compareToRecent(history, 'en-US', { fillerTotal: 4,
    rate: 90, rateUnit: 'words-per-minute' }),
  { fillerAverage: 6.5, fillerDifference: 3, rateAverage: 65 });
});
