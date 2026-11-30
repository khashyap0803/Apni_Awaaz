// Voice yes / no, health conditions, and the head start they give.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { profile } from '../public/js/profile.js';
import { extractFeatures } from '../public/js/audio/dsp.js';
import { yesNoBySound, decideYesNo } from '../public/js/yesno.js';
import { conditionPhrases, boostedConcepts, CONDITIONS } from '../public/js/data/conditions.js';
import { fuse } from '../public/js/engine/fusion.js';
import { buildInterpretMessages } from '../server/interpret.js';
import { word } from './helpers/synth.js';

before(async () => {
  const warn = console.warn;
  console.warn = () => {};
  await profile.load();
  console.warn = warn;
  await profile.ensureStarter('te');
  // Teach "yes" and "no" with two takes each, in this person's (synthetic) voice.
  for (const [id, seq] of [['te:yes', ['a', 'u']], ['te:no', ['i', 'o', 'e']]]) {
    for (const seed of [1, 2]) await profile.addSample({ phraseId: id, feat: extractFeatures(word(seq, { seed })).feat, source: 'teach' });
  }
});

test('yes / no by sound: the person\'s own "avunu" and "kaadu"', () => {
  assert.equal(yesNoBySound(word(['a', 'u'], { seed: 7, stretch: 1.2 }), 'te'), 'yes');
  assert.equal(yesNoBySound(word(['i', 'o', 'e'], { seed: 8, stretch: 1.2 }), 'te'), 'no');
  assert.equal(yesNoBySound(new Float32Array(16000), 'te'), null, 'silence is no answer');
});

test('a carer\'s ordinary "haan" works through speech-to-text, and disagreement decides nothing', async () => {
  // Sounds unlike either taught recording, but speech-to-text heard a clear yes.
  const other = word(['e', 'e', 'a', 'o'], { seed: 9 });
  const viaText = await decideYesNo(other, 'te', { browserText: 'అవును' });
  assert.equal(viaText.byText, 'yes');
  // The person's own "no", while speech-to-text claims "yes": ask them to tap.
  const conflict = await decideYesNo(word(['i', 'o', 'e'], { seed: 8, stretch: 1.2 }), 'te', { browserText: 'yes' });
  assert.equal(conflict.bySound, 'no');
  assert.equal(conflict.answer, null);
});

test('health conditions add their phrases in Telugu, Hindi and English, and remove untaught ones', async () => {
  for (const lang of ['te', 'hi', 'en']) {
    const list = conditionPhrases(lang, ['asthma', 'cardiac']);
    assert.deepEqual(list.map((p) => p.concept), ['inhaler', 'nebulizer', 'heart_tablet', 'sweating']);
    assert.ok(list.every((p) => p.text && p.order > 9 && p.order < 10), 'right after the 10 essentials');
  }
  assert.ok(CONDITIONS.every((c) => conditionPhrases('hi', [c.id]).length === c.phrases.length));
  await profile.saveSettings({ conditions: ['asthma'] });
  assert.equal((await profile.syncConditionPhrases('te')).added, 2);
  assert.ok(profile.phrases.get('te:inhaler').urgent);
  // Quick phrases show the condition's emergency phrases first.
  assert.equal(profile.quickPhrases('te', 3)[0].condition, 'asthma');
  await profile.saveSettings({ conditions: [] });
  assert.equal((await profile.syncConditionPhrases('te')).removed, 2);
  assert.equal(profile.phrases.has('te:inhaler'), false);
});

test('a condition breaks a near-tie but never overrides a clear match', () => {
  const phrases = new Map([
    ['te:breathe', { id: 'te:breathe', text: 'ఊపిరి ఆడటం లేదు' }],
    ['te:tea', { id: 'te:tea', text: 'నాకు టీ కావాలి' }],
  ]);
  const prior = new Map([['te:breathe', 1.12]]);
  assert.ok(boostedConcepts(['asthma']).has('breathe'));
  const nearTie = { list: [{ phraseId: 'te:tea', p: 0.42 }, { phraseId: 'te:breathe', p: 0.4 }] };
  assert.equal(fuse({ phrases, acoustic: nearTie }).candidates[0].phraseId, 'te:tea');
  assert.equal(fuse({ phrases, acoustic: nearTie, prior }).candidates[0].phraseId, 'te:breathe');
  const clear = { list: [{ phraseId: 'te:tea', p: 0.8 }, { phraseId: 'te:breathe', p: 0.1 }] };
  assert.equal(fuse({ phrases, acoustic: clear, prior }).candidates[0].phraseId, 'te:tea');
});

test('the LLM is told the person\'s health conditions', () => {
  const [, user] = buildInterpretMessages({ languageName: 'Telugu', transcripts: [{ engine: 'sarvam', text: 'inhel' }], conditions: ['Asthma / COPD'] });
  assert.match(user.content, /Health conditions: Asthma \/ COPD/);
});
