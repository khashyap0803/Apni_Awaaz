import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transliterate, fold, toMatchKey } from '../public/js/engine/translit.js';
import { textSimilarity, scoreTranscript, detectYesNo, levenshtein } from '../public/js/engine/textmatch.js';
import { fuse, textPosterior } from '../public/js/engine/fusion.js';
import { rankPhrases, acousticPosterior, calibrate } from '../public/js/engine/acoustic.js';
import { extractFeatures } from '../public/js/audio/dsp.js';
import { word } from './helpers/synth.js';

test('transliterates Telugu, Hindi, Tamil and Bengali to rough Latin', () => {
  assert.equal(transliterate('నాకు నీళ్ళు కావాలి'), 'naaku niillu kaavaali');
  assert.equal(transliterate('मुझे पानी चाहिए'), 'mujhe paanii chaahie');
  assert.equal(transliterate('राम'), 'raam'); // Hindi drops the final inherent "a"
  assert.equal(transliterate('தண்ணீர்'), 'tanniir');
  assert.equal(transliterate('জল'), 'jala');
});

test('folding makes spelling variants equal', () => {
  assert.equal(fold('Naaku neellu kaavali'), fold('naku nillu kavaali'));
  assert.equal(toMatchKey('नहीं'), toMatchKey('nahin'));
  assert.equal(toMatchKey('హాయ్ Ramesh!'), toMatchKey('haay ramesh'));
});

test('text similarity works across scripts', () => {
  assert.ok(textSimilarity('నాకు నీళ్ళు కావాలి', 'Naaku neellu kaavali') > 0.9);
  assert.ok(textSimilarity('neel kaval', 'Naaku neellu kaavali') > textSimilarity('neel kaval', 'Mandula time ayyindi'));
  assert.equal(levenshtein('kitten', 'sitting'), 3);
});

test('history beats generic matching: "pani chai" means water for this user', () => {
  const phrases = [
    { id: 'hi:water', text: 'मुझे पानी चाहिए', roman: 'Mujhe paani chahiye' },
    { id: 'hi:tea', text: 'मुझे चाय चाहिए', roman: 'Mujhe chai chahiye' },
  ];
  const examples = [{ phraseId: 'hi:water', heard: 'pani chai' }];
  const scored = scoreTranscript('paani chai', phrases, examples);
  assert.equal(scored[0].phraseId, 'hi:water');
  assert.equal(scored[0].via, 'history');
});

test('yes/no detection in several languages', () => {
  const yes = ['avunu', 'అవును', 'haan', 'हाँ', 'yes'];
  const no = ['kaadu', 'కాదు', 'nahin', 'नहीं', 'no'];
  assert.equal(detectYesNo('అవును', yes, no), 'yes');
  assert.equal(detectYesNo('नहीं', yes, no), 'no');
  assert.equal(detectYesNo('haan ji', yes, no), 'yes');
  assert.equal(detectYesNo('no', yes, no), 'no');
  assert.equal(detectYesNo('something else', yes, no), null);
});

test('fusion: agreeing engines give high confidence', () => {
  const phrases = new Map([
    ['te:water', { id: 'te:water', text: 'నాకు నీళ్ళు కావాలి' }],
    ['te:pain', { id: 'te:pain', text: 'నొప్పిగా ఉంది' }],
  ]);
  const acoustic = { list: [{ phraseId: 'te:water', p: 0.8 }, { phraseId: 'te:pain', p: 0.15 }] };
  const text = textPosterior([{ phraseId: 'te:water', score: 0.9 }, { phraseId: 'te:pain', score: 0.3 }]);
  const llm = { best_guess: 'నాకు నీళ్ళు కావాలి', alternatives: [], confidence: 0.9, matched_phrase_id: 'te:water' };
  const out = fuse({ phrases, acoustic, text, llm });
  assert.equal(out.candidates[0].phraseId, 'te:water');
  assert.equal(out.bucket, 'high');
  assert.deepEqual(out.active, ['acoustic', 'text', 'llm']);
});

test('fusion: an untaught sentence from the LLM becomes a free candidate', () => {
  const phrases = new Map([['en:water', { id: 'en:water', text: 'I want water' }]]);
  const llm = { best_guess: 'Please open the window', alternatives: ['Please close the door'], confidence: 0.7, matched_phrase_id: null };
  const out = fuse({ phrases, llm });
  assert.equal(out.candidates[0].free, true);
  assert.equal(out.candidates[0].text, 'Please open the window');
});

test('fusion with nothing gives no candidates', () => {
  const out = fuse({ phrases: new Map() });
  assert.equal(out.candidates.length, 0);
  assert.equal(out.confidence, 0);
});

test('acoustic engine + calibration on synthetic voices', async () => {
  const vocab = { water: ['a', 'i', 'u'], pain: ['i', 'e', 'a'], yes: ['o', 'u'], no: ['a', 'o'] };
  const templates = [];
  let seed = 1;
  for (const [id, seq] of Object.entries(vocab)) {
    for (const stretch of [1, 1.25]) templates.push({ phraseId: id, feat: extractFeatures(word(seq, { stretch, seed: seed++ })).feat });
  }
  const calib = await calibrate(templates);
  assert.equal(calib.selfAccuracy, 1);
  assert.ok(calib.intra < calib.inter);
  const q = extractFeatures(word(vocab.pain, { stretch: 1.4, f0: 130, noise: 0.008, seed: 77 })).feat;
  const post = acousticPosterior(rankPhrases(q, templates), calib);
  assert.equal(post.list[0].phraseId, 'pain');
  assert.ok(post.confidence > 0.6, `confidence ${post.confidence}`);
  // A sound that was never taught should not be confidently matched.
  const unknown = extractFeatures(word(['e', 'e', 'e', 'u', 'i', 'e'], { seed: 5 })).feat;
  const post2 = acousticPosterior(rankPhrases(unknown, templates), calib);
  assert.ok(post2.inVocab < post.inVocab);
});

// ---- Regressions found with real dysarthric recordings (TORGO) ----
import { marginConfidence } from '../public/js/engine/acoustic.js';
import { analyzeSignal, qualityCheck } from '../public/js/audio/dsp.js';

test('confidence follows the measured margin curve and never decreases', () => {
  let prev = 0;
  for (let r = 1; r <= 2; r += 0.01) {
    const c = marginConfidence(r);
    assert.ok(c >= prev - 1e-9, `not monotonic at ${r}`);
    prev = c;
  }
  assert.ok(marginConfidence(1.0) < 0.3);
  assert.ok(marginConfidence(1.25) > 0.85);
});

test('alternatives never get a higher probability than the guess before them', () => {
  const ranked = [
    { phraseId: 'a', dist: 3.0 },
    { phraseId: 'b', dist: 3.01 },
    { phraseId: 'c', dist: 3.02 },
    { phraseId: 'd', dist: 3.03 },
  ];
  const post = acousticPosterior(ranked, null);
  for (let i = 1; i < post.list.length; i++) assert.ok(post.list[i].p <= post.list[i - 1].p + 1e-12);
});

test('fusion drops candidates with no support', () => {
  const phrases = new Map([
    ['x', { id: 'x', text: 'Help me' }],
    ['y', { id: 'y', text: 'Water' }],
  ]);
  const text = textPosterior([
    { phraseId: 'x', score: 0.2 },
    { phraseId: 'y', score: 0.1 },
  ]);
  const out = fuse({ phrases, text });
  assert.equal(out.candidates.length, 0);
  assert.equal(out.confidence, 0);
});

test('a short word ("sip", ~120 ms of sound) is not mistaken for silence', () => {
  const x = word(['i'], { pad: 0.4 });
  const a = analyzeSignal(x);
  assert.notEqual(qualityCheck(a), 'silence');
});

test('a very long recording is rejected as too long', () => {
  const seq = Array.from({ length: 90 }, (_, i) => 'aiueo'[i % 5]);
  const a = analyzeSignal(word(seq, { stretch: 1, pad: 0.2 }));
  assert.equal(qualityCheck(a), 'long');
});

test('fusion: a garbled transcript that matches nothing does not drag down agreeing engines', () => {
  const phrases = new Map([
    ['te:water', { id: 'te:water', text: 'నాకు నీళ్ళు కావాలి' }],
    ['te:tea', { id: 'te:tea', text: 'నాకు టీ కావాలి' }],
  ]);
  const acoustic = { list: [{ phraseId: 'te:water', p: 0.77 }, { phraseId: 'te:tea', p: 0.04 }] };
  const llm = { best_guess: 'నాకు నీళ్ళు కావాలి', alternatives: [], confidence: 0.75, matched_phrase_id: 'te:water' };
  const noise = textPosterior([{ phraseId: 'te:tea', score: 0.3, via: 'phrase' }]);
  const without = fuse({ phrases, acoustic, llm });
  const withNoise = fuse({ phrases, acoustic, llm, text: noise });
  assert.equal(withNoise.candidates[0].phraseId, 'te:water');
  assert.ok(Math.abs(withNoise.confidence - without.confidence) < 0.01, `${withNoise.confidence} vs ${without.confidence}`);
  // A strong history match for a different phrase still counts against the guess.
  const strong = textPosterior([{ phraseId: 'te:tea', score: 0.95, via: 'history' }]);
  assert.ok(fuse({ phrases, acoustic, llm, text: strong }).confidence < without.confidence - 0.1);
});

test('a one-syllable transcript heard for several phrases does not overrule the sound model', () => {
  // Real microphone test: Sarvam heard only "ఆ." for "help", and "ఆ." was in the
  // history of water and yes, so the text engine voted water and won.
  const list = [
    { id: 'te:water', text: 'నాకు నీళ్ళు కావాలి' },
    { id: 'te:yes', text: 'అవును' },
    { id: 'te:help', text: 'సహాయం చేయండి' },
  ];
  const phrases = new Map(list.map((p) => [p.id, p]));
  const examples = [
    { phraseId: 'te:water', heard: 'ఆ.' },
    { phraseId: 'te:yes', heard: 'ఆ.' },
    { phraseId: 'te:help', heard: 'ఆహా!' },
  ];
  const scored = scoreTranscript('ఆ.', list, examples);
  assert.ok(scored[0].score < 0.4, `a lone "aa" is weak evidence (${scored[0].score.toFixed(2)})`);
  const text = textPosterior(scored);
  const acoustic = { list: [{ phraseId: 'te:help', p: 0.55 }, { phraseId: 'te:water', p: 0.2 }, { phraseId: 'te:yes', p: 0.1 }] };
  const out = fuse({ phrases, acoustic, text });
  assert.equal(out.candidates[0].phraseId, 'te:help');
  assert.equal(out.tops.text, undefined, 'no text winner');
  // A real word still counts in full.
  assert.ok(scoreTranscript('కాదు', [{ id: 'te:no', text: 'కాదు' }], [])[0].score > 0.7);
});

test('the LLM is only asked when speech-to-text heard real words', async () => {
  const { hasWordsToInterpret } = await import('../public/js/engine/recognizer.js');
  assert.equal(hasWordsToInterpret([{ engine: 'sarvam', text: 'ఆ.' }]), false);
  assert.equal(hasWordsToInterpret([{ engine: 'sarvam', text: 'mm' }]), false);
  assert.equal(hasWordsToInterpret([]), false);
  assert.equal(hasWordsToInterpret([{ engine: 'sarvam', text: 'కాదు.' }]), true);
  assert.equal(hasWordsToInterpret([{ engine: 'typed', text: 'pani chai' }]), true);
});
