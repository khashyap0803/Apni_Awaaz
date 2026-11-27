// Personal sound model: nearest-neighbour matching of a new utterance against
// this user's own recordings, using DTW over MFCC features. Works with any
// consistent sound, including non-words like "aaa" or "mmm", and fully offline.
import { dtw } from '../audio/dtw.js';

// templates: [{ phraseId, feat }]. Returns [{ phraseId, dist, n }] best first.
export function rankPhrases(query, templates) {
  const per = new Map();
  let best = Infinity;
  for (const t of templates) {
    if (!t.feat) continue;
    const d = dtw(query, t.feat, { cutoff: Number.isFinite(best) ? best * 2.2 : Infinity });
    if (!Number.isFinite(d)) continue;
    if (d < best) best = d;
    const cur = per.get(t.phraseId);
    if (!cur) per.set(t.phraseId, { phraseId: t.phraseId, dist: d, n: 1 });
    else {
      cur.n++;
      if (d < cur.dist) cur.dist = d;
    }
  }
  return [...per.values()].sort((a, b) => a.dist - b.dist);
}

// Turns distances into probabilities. A phrase 10% further than the best gets
// e^-1 of its weight. If even the best match is far (an untaught sentence),
// everything is scaled down using the user's own calibration.
export function acousticPosterior(ranked, calib, { temperature = 0.1 } = {}) {
  if (!ranked?.length) return null;
  const d0 = ranked[0].dist;
  const T = Math.max(1e-6, temperature * d0);
  const w = ranked.map((r) => Math.exp(-(r.dist - d0) / T));
  const sum = w.reduce((a, b) => a + b, 0);
  let inVocab = 1;
  if (calib?.threshold) inVocab = 1 / (1 + Math.exp((d0 - calib.threshold) / (0.07 * calib.threshold)));
  const list = ranked.map((r, i) => ({ ...r, p: (w[i] / sum) * inVocab }));
  return { list, inVocab, confidence: list[0].p };
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Leave-one-out self-test over the user's recordings. Tells us how far apart
// "same phrase" and "different phrase" recordings are for THIS voice, which
// phrases get confused, and how accurate the profile is.
export async function calibrate(templates, { maxPerPhrase = 2, onProgress } = {}) {
  const byPhrase = new Map();
  for (const t of templates) {
    if (!t.feat) continue;
    const list = byPhrase.get(t.phraseId) || [];
    list.push(t);
    byPhrase.set(t.phraseId, list);
  }
  const pool = [];
  for (const list of byPhrase.values()) pool.push(...list.slice(-maxPerPhrase));
  const n = pool.length;
  if (n < 2) return null;

  const D = new Float64Array(n * n).fill(Infinity);
  const totalPairs = (n * (n - 1)) / 2;
  let done = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = dtw(pool[i].feat, pool[j].feat);
      D[i * n + j] = d;
      D[j * n + i] = d;
      done++;
      if (done % 60 === 0) {
        onProgress?.(done / totalPairs);
        await new Promise((r) => setTimeout(r, 0)); // keep the UI responsive
      }
    }
  }

  const intra = [];
  const inter = [];
  const confusions = new Map();
  let testable = 0;
  let correct = 0;
  for (let i = 0; i < n; i++) {
    let same = Infinity;
    let other = Infinity;
    let otherId = null;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = D[i * n + j];
      if (pool[j].phraseId === pool[i].phraseId) same = Math.min(same, d);
      else if (d < other) {
        other = d;
        otherId = pool[j].phraseId;
      }
    }
    if (Number.isFinite(other)) inter.push(other);
    if (Number.isFinite(same)) {
      intra.push(same);
      testable++;
      if (same < other) correct++;
      else if (otherId) {
        const key = [pool[i].phraseId, otherId].sort().join('|');
        confusions.set(key, (confusions.get(key) || 0) + 1);
      }
    }
  }
  const intraMed = median(intra);
  const interMed = median(inter);
  let threshold = null;
  if (intraMed != null && interMed != null) threshold = Math.max(intraMed * 1.1, (intraMed + interMed) / 2);
  else if (interMed != null) threshold = interMed * 0.85;
  onProgress?.(1);
  return {
    templates: n,
    phrases: byPhrase.size,
    intra: intraMed,
    inter: interMed,
    threshold,
    selfAccuracy: testable >= 3 ? correct / testable : null,
    testable,
    confusions: [...confusions.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([pair, count]) => ({ pair: pair.split('|'), count })),
    computedAt: Date.now(),
  };
}
