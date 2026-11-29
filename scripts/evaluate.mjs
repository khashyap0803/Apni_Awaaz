#!/usr/bin/env node
// Evaluates the personal sound model on real recordings, using exactly the
// code the app runs in the browser.
//
// Folder layout:  <root>/<speaker>/<word or phrase>/<recording>.wav
// For each speaker, the first K recordings of each word are "taught", the
// rest are spoken back and must be recognised among that speaker's words.
//
//   node scripts/evaluate.mjs <root> [--templates 2] [--vocab 30] [--json out.json]
//
// We used the TORGO database of dysarthric speech (University of Toronto),
// which is free for research use and is not included in this repository.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodeWav } from '../public/js/audio/wav.js';
import { extractFeatures, qualityCheck, resample, SR, REGION, MAX_PAUSE_MS } from '../public/js/audio/dsp.js';
import { rankPhrases, acousticPosterior, calibrate } from '../public/js/engine/acoustic.js';
import { fuse } from '../public/js/engine/fusion.js';

// Confidence buckets used by the app: does "70% sure" mean right ~70% of the time?
const BINS = [
  [0, 0.45, 'low (<45%)'],
  [0.45, 0.7, 'medium (45-70%)'],
  [0.7, 1.01, 'high (>=70%)'],
];

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith('--'));
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
if (!root) {
  console.error('Usage: node scripts/evaluate.mjs <root> [--templates 2] [--vocab 30] [--region off|near,gap,db[,wordMs]] [--pauses off|ms] [--json out.json]');
  process.exit(1);
}
const K = Number(opt('templates', 2));
const VOCAB = Number(opt('vocab', 0)) || Infinity;
const jsonOut = opt('json', null);
// --region off: keep every sound above the threshold (the old trimming).
// --region near,gap,db[,wordMs]: tune how the phrase is separated from other room sounds.
const regionArg = opt('region', null);
// --pauses off|ms: longest pause kept inside a phrase for matching.
const pausesArg = opt('pauses', null);
const maxPause = pausesArg === 'off' ? 0 : pausesArg ? Number(pausesArg) : MAX_PAUSE_MS;
const region = regionArg === 'off' ? null : regionArg ? Object.fromEntries(['nearMs', 'gapMs', 'withinDb', 'wordMs'].map((k, i) => [k, Number(regionArg.split(',')[i] ?? Infinity)])) : REGION;

const dirs = (p) => readdirSync(p).filter((d) => statSync(path.join(p, d)).isDirectory()).sort();

function load(file) {
  const { samples, sampleRate } = decodeWav(new Uint8Array(readFileSync(file)));
  const x = sampleRate === SR ? samples : resample(samples, sampleRate, SR);
  const { feat, analysis } = extractFeatures(x, SR, region, maxPause);
  return { file, feat, analysis, quality: qualityCheck(analysis) };
}

const report = { templatesPerWord: K, vocabLimit: Number.isFinite(VOCAB) ? VOCAB : null, speakers: [] };
const totals = { tests: 0, top1: 0, top3: 0, confident: 0, confidentRight: 0, silence: 0 };
const bins = BINS.map(() => ({ n: 0, right: 0 }));

for (const speaker of dirs(root)) {
  const words = dirs(path.join(root, speaker))
    .map((w) => {
      const files = readdirSync(path.join(root, speaker, w))
        .filter((f) => f.toLowerCase().endsWith('.wav'))
        .sort()
        .map((f) => path.join(root, speaker, w, f));
      return { word: w, files };
    })
    .filter((w) => w.files.length >= 2)
    .sort((a, b) => b.files.length - a.files.length || a.word.localeCompare(b.word))
    .slice(0, VOCAB);
  if (words.length < 2) continue;

  const templates = [];
  const tests = [];
  let silence = 0;
  for (const w of words) {
    const k = Math.min(K, w.files.length - 1);
    w.files.forEach((f, i) => {
      const rec = load(f);
      if (rec.quality === 'silence') silence++;
      if (i < k) templates.push({ phraseId: w.word, feat: rec.feat });
      else tests.push({ word: w.word, ...rec });
    });
  }
  const calib = await calibrate(templates);
  const s = { speaker, words: words.length, templates: templates.length, tests: tests.length, top1: 0, top3: 0, confident: 0, confidentRight: 0, silence, confusions: [] };
  const phrases = new Map(words.map((w) => [w.word, { id: w.word, text: w.word }]));
  const t0 = performance.now();
  for (const t of tests) {
    const post = acousticPosterior(rankPhrases(t.feat, templates), calib);
    const fused = fuse({ phrases, acoustic: post });
    const ranks = post ? post.list.map((x) => x.phraseId) : [];
    const r = ranks.indexOf(t.word);
    if (r === 0) s.top1++;
    else s.confusions.push(`${t.word}->${ranks[0]}`);
    if (r >= 0 && r < 3) s.top3++;
    if (fused.confidence >= 0.7) {
      s.confident++;
      if (r === 0) s.confidentRight++;
    }
    const b = BINS.findIndex(([lo, hi]) => fused.confidence >= lo && fused.confidence < hi);
    bins[b].n++;
    if (r === 0) bins[b].right++;
  }
  s.msPerMatch = (performance.now() - t0) / Math.max(1, tests.length);
  s.selfTest = calib?.selfAccuracy ?? null;
  report.speakers.push(s);
  for (const k of ['tests', 'top1', 'top3', 'confident', 'confidentRight', 'silence']) totals[k] += s[k];
  const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '—');
  console.log(
    `${speaker.padEnd(6)} words ${String(s.words).padStart(3)}  tests ${String(s.tests).padStart(3)}  ` +
      `top-1 ${pct(s.top1, s.tests).padStart(6)}  top-3 ${pct(s.top3, s.tests).padStart(6)}  ` +
      `chance ${pct(1, s.words).padStart(6)}  confident ${pct(s.confident, s.tests).padStart(6)} (right ${pct(s.confidentRight, s.confident)})  ` +
      `${s.msPerMatch.toFixed(1)} ms/utterance`
  );
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '—');
console.log(
  `\nALL    tests ${totals.tests}  top-1 ${pct(totals.top1, totals.tests)}  top-3 ${pct(totals.top3, totals.tests)}  ` +
    `confident ${pct(totals.confident, totals.tests)} of utterances, right ${pct(totals.confidentRight, totals.confident)} of those` +
    `  (recordings flagged silent: ${totals.silence})`
);
console.log('\nConfidence shown in the app  ->  how often the first guess was right');
BINS.forEach(([, , name], i) => console.log(`  ${name.padEnd(16)} ${pct(bins[i].n, totals.tests).padStart(6)} of utterances, right ${pct(bins[i].right, bins[i].n).padStart(6)}`));
report.totals = totals;
report.calibration = BINS.map(([lo, hi, name], i) => ({ bucket: name, share: bins[i].n / totals.tests, accuracy: bins[i].n ? bins[i].right / bins[i].n : null }));
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 2));
