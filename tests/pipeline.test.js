// End-to-end: the real recognize() pipeline with an in-memory profile
// (IndexedDB falls back to memory outside the browser).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { profile } from '../public/js/profile.js';
import { recognize } from '../public/js/engine/recognizer.js';
import { extractFeatures } from '../public/js/audio/dsp.js';
import { word } from './helpers/synth.js';

const originalWarn = console.warn;
before(async () => {
  console.warn = () => {}; // silence the expected "IndexedDB unavailable" notice
  await profile.load();
  console.warn = originalWarn;
  await profile.ensureStarter('te');
});

test('demo history turns a garbled transcript into the intended Telugu phrase', async () => {
  await profile.loadDemo();
  const r = await recognize({ typedText: 'neel kaval' }, { lang: 'te' });
  assert.equal(r.candidates[0].phraseId, 'te:water');
  assert.ok(r.confidence >= 0.7, `confidence ${r.confidence}`);
});

test('nonsense gets no confident guess', async () => {
  const r = await recognize({ typedText: 'xyz qwerty' }, { lang: 'te' });
  assert.ok(r.confidence < 0.15);
});

test('sound model recognises a taught phrase from audio', async () => {
  for (const s of [1, 1.2]) {
    await profile.addSample({ phraseId: 'te:pain', feat: extractFeatures(word(['i', 'e', 'a'], { stretch: s })).feat });
    await profile.addSample({ phraseId: 'te:yes', feat: extractFeatures(word(['o', 'u'], { stretch: s })).feat });
  }
  const r = await recognize({ samples: word(['i', 'e', 'a'], { stretch: 1.4, f0: 125, noise: 0.008, seed: 3 }) }, { lang: 'te' });
  assert.equal(r.status, 'ok');
  assert.equal(r.candidates[0].phraseId, 'te:pain');
  assert.equal(r.candidates[0].phrase.urgent, true);
});

test('audio far longer than anything taught does not crash the pipeline', async () => {
  const long = word(Array.from({ length: 30 }, (_, i) => 'aeiou'[i % 5]), { stretch: 1.5 });
  const r = await recognize({ samples: long }, { lang: 'te' });
  assert.ok(['ok', 'unknown', 'long'].includes(r.status));
  assert.equal(r.acoustic ?? null, null);
});

test('silence is reported, not guessed', async () => {
  const r = await recognize({ samples: new Float32Array(16000) }, { lang: 'te' });
  assert.equal(r.status, 'silence');
});
