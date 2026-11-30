import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fft, mfcc, resample, analyzeSignal, qualityCheck, extractFeatures, SR } from '../public/js/audio/dsp.js';
import { dtw } from '../public/js/audio/dtw.js';
import { encodeWav, decodeWav } from '../public/js/audio/wav.js';
import { word } from './helpers/synth.js';

test('fft finds the frequency of a pure tone', () => {
  const n = 512;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = Math.sin((2 * Math.PI * 32 * i) / n);
  fft(re, im);
  let best = 0;
  for (let k = 1; k < n / 2; k++) if (Math.hypot(re[k], im[k]) > Math.hypot(re[best], im[best])) best = k;
  assert.equal(best, 32);
});

test('resample 48 kHz -> 16 kHz keeps a 1 kHz tone and its length', () => {
  const sr = 48000;
  const x = new Float32Array(sr);
  for (let i = 0; i < sr; i++) x[i] = Math.sin((2 * Math.PI * 1000 * i) / sr);
  const y = resample(x, sr, SR);
  assert.ok(Math.abs(y.length - SR) <= 1);
  let zc = 0;
  for (let i = 1; i < y.length; i++) if (y[i - 1] < 0 && y[i] >= 0) zc++;
  assert.ok(Math.abs(zc - 1000) < 5, `zero crossings ${zc}`);
});

test('mfcc returns 26-dim normalised frames at 10 ms', () => {
  const x = word(['a', 'i', 'u']);
  const f = mfcc(x);
  assert.equal(f.dims, 26);
  assert.ok(Math.abs(f.frames - Math.floor((x.length - 400) / 160) - 1) === 0);
  assert.ok(f.data.every(Number.isFinite));
});

test('voice activity finds speech and trims silence', () => {
  const x = word(['a', 'u'], { pad: 0.5 });
  const a = analyzeSignal(x);
  assert.equal(qualityCheck(a), 'ok');
  assert.ok(a.start > 0.25 * SR && a.end < x.length - 0.25 * SR, `start ${a.start} end ${a.end}`);
  assert.ok(a.speechMs > 200);
});

test('silence is reported as silence', () => {
  const x = new Float32Array(SR);
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * 0.0005;
  assert.equal(qualityCheck(analyzeSignal(x)), 'silence');
});

test('DTW matches a slowed, noisy, lower-pitched repeat to the right word', () => {
  const vocab = {
    water: ['a', 'i', 'u'],
    medicine: ['u', 'a', 'i'],
    pain: ['i', 'e', 'a'],
    yes: ['o', 'u'],
    son: ['e', 'o', 'i'],
  };
  const templates = Object.entries(vocab).map(([id, seq], k) => ({ id, feat: extractFeatures(word(seq, { seed: k + 1 })).feat }));
  for (const [id, seq] of Object.entries(vocab)) {
    // Same "speaker" saying it 1.6x slower, a little lower, with more noise.
    const query = extractFeatures(word(seq, { stretch: 1.6, f0: 125, noise: 0.01, seed: 99 })).feat;
    const ranked = templates.map((t) => ({ id: t.id, d: dtw(query, t.feat) })).sort((x, y) => x.d - y.d);
    assert.equal(ranked[0].id, id, `expected ${id}, got ${ranked.map((r) => `${r.id}:${r.d.toFixed(2)}`).join(' ')}`);
  }
});

test('DTW distance is zero for identical input and symmetric-ish', () => {
  const f = extractFeatures(word(['a', 'i'])).feat;
  assert.equal(dtw(f, f), 0);
  const g = extractFeatures(word(['u', 'o'])).feat;
  assert.ok(Math.abs(dtw(f, g) - dtw(g, f)) < 0.25 * dtw(f, g));
});

test('WAV encode/decode round trip', () => {
  const x = word(['a']);
  const back = decodeWav(encodeWav(x, SR));
  assert.equal(back.sampleRate, SR);
  assert.equal(back.samples.length, x.length);
  for (let i = 0; i < x.length; i += 97) assert.ok(Math.abs(back.samples[i] - x[i]) < 1e-3);
});

test('WAV reader fails clearly on empty, non-WAV and 24-bit files, and survives truncation', () => {
  assert.throws(() => decodeWav(new Uint8Array(0)), /empty or too short/);
  assert.throws(() => decodeWav(new TextEncoder().encode('x'.repeat(100))), /Not a WAV file/);
  const ok = encodeWav(word(['a']), SR);
  const v24 = ok.slice();
  new DataView(v24.buffer).setUint16(34, 24, true);
  assert.throws(() => decodeWav(v24), /16-bit/);
  // A download cut off half-way still decodes what is there.
  const cut = decodeWav(ok.slice(0, 44 + 2000));
  assert.equal(cut.samples.length, 1000);
});

test('trimming keeps a slow phrase with a long pause, and drops a room sound three seconds later', () => {
  const sr = SR;
  const silence = (s) => new Float32Array(Math.round(s * sr));
  const join = (...parts) => {
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  };
  const w1 = word(['a', 'i'], { pad: 0 });
  // The second word after a 1.3 s pause and 12 dB quieter, as in severe dysarthria
  // ("abbaayiki ... phone cheyyi"): a 1 s limit used to cut it off.
  const w2 = word(['u', 'o'], { pad: 0 }).map((v) => v * 0.25);
  const tap = new Float32Array(Math.round(0.12 * sr));
  for (let i = 0; i < tap.length; i++) tap[i] = Math.sin(i * 1.7) * 0.25 * Math.exp(-i / 600);
  const x = join(silence(0.5), w1, silence(1.3), w2, silence(3), tap, silence(0.5));
  for (let i = 0; i < x.length; i++) x[i] += (((i * 7919) % 997) / 997 - 0.5) * 0.002;
  const a = analyzeSignal(x);
  const phraseEnd = 0.5 * sr + w1.length + 1.3 * sr + w2.length;
  assert.ok(a.start < 0.5 * sr, 'starts before the first word');
  assert.ok(a.end >= phraseEnd, 'the quiet second word after the long pause is kept');
  assert.ok(a.end < phraseEnd + 1.2 * sr, `the tap is dropped (end ${(a.end / sr).toFixed(2)} s)`);
  // Without the phrase rule, everything up to the tap is kept.
  assert.ok(analyzeSignal(x, SR, null).end > phraseEnd + 2.9 * sr);
});

test('a long pause in the middle of a phrase no longer stops it matching', async () => {
  const { squeezePauses } = await import('../public/js/audio/dsp.js');
  const sr = SR;
  const gap = (s) => new Float32Array(Math.round(s * sr));
  const join = (...parts) => {
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  };
  const a = word(['a', 'i'], { pad: 0 });
  const b = word(['u', 'o'], { pad: 0 });
  const noise = (x) => x.map((v, i) => v + (((i * 7919) % 997) / 997 - 0.5) * 0.002);
  // Taught with a short pause; said again with a 1.2 s pause (as in the real test).
  const taught = noise(join(gap(0.3), a, gap(0.2), b, gap(0.3)));
  const again = noise(join(gap(0.3), a, gap(1.2), b, gap(0.3)));
  const other = noise(join(gap(0.3), b, gap(0.2), a, gap(0.3)));
  const squeezed = squeezePauses(again, sr, -40, 150);
  assert.ok(squeezed.length < again.length - 0.9 * sr, 'the long pause is shortened');
  const fT = extractFeatures(taught).feat;
  const fA = extractFeatures(again).feat;
  const fO = extractFeatures(other).feat;
  assert.ok(dtw(fA, fT) < dtw(fA, fO), 'still closest to the same phrase');
});

test('a faint recording barely above the room is "quiet", a soft but clear one is kept', () => {
  const x = word(['a', 'i', 'u'], { pad: 0.5 });
  const scaled = (g, noise) => x.map((v, i) => v * g + (((i * 7919) % 997) / 997 - 0.5) * noise);
  // Peak around -51 dB, only about 10 dB above the room: mostly room sound.
  assert.equal(qualityCheck(analyzeSignal(scaled(0.02, 0.003))), 'quiet');
  // Soft (peak around -52 dB) but 30 dB above a quiet room: kept.
  assert.equal(qualityCheck(analyzeSignal(scaled(0.02, 0.0002))), 'ok');
});
