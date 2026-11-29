// Fuzzy text matching across scripts. The key idea: compare what speech AI
// heard NOW with what it heard in the PAST when this same person said each
// phrase. Their recognition errors repeat, so their old errors become a map.
import { toMatchKey } from './translit.js';

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

function trigrams(s) {
  const padded = `  ${s} `;
  const grams = new Map();
  for (let i = 0; i < padded.length - 2; i++) {
    const g = padded.slice(i, i + 3);
    grams.set(g, (grams.get(g) || 0) + 1);
  }
  return grams;
}

function dice(a, b) {
  const A = trigrams(a);
  const B = trigrams(b);
  let inter = 0;
  let total = 0;
  for (const [g, c] of A) {
    total += c;
    if (B.has(g)) inter += Math.min(c, B.get(g));
  }
  for (const c of B.values()) total += c;
  return total ? (2 * inter) / total : 0;
}

// Similarity of two already-normalised keys, 0..1.
export function keySimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const lev = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  const spacelessA = a.replace(/ /g, '');
  const spacelessB = b.replace(/ /g, '');
  const lev2 = 1 - levenshtein(spacelessA, spacelessB) / Math.max(spacelessA.length, spacelessB.length);
  return 0.5 * Math.max(lev, lev2) + 0.5 * dice(a, b);
}

export function textSimilarity(a, b) {
  return keySimilarity(toMatchKey(a), toMatchKey(b));
}

// phrases: [{ id, text, roman, aliases? }]; examples: [{ phraseId, heard }]
// Returns [{ phraseId, score, via }] best first.
// A transcript of one short sound ("aa", "mm", "haa") says almost nothing:
// with slurred speech, speech-to-text returns it for many different phrases.
// Below about five letters, a match counts for proportionally less.
export function informativeness(key) {
  const letters = key.replace(/ /g, '').length;
  return Math.min(1, letters / 5);
}

export function scoreTranscript(transcript, phrases, examples = []) {
  const key = toMatchKey(transcript);
  if (!key) return [];
  const info = informativeness(key);
  const best = new Map();
  const consider = (phraseId, raw, via) => {
    const score = raw * info;
    const cur = best.get(phraseId);
    if (!cur || score > cur.score) best.set(phraseId, { phraseId, score, via });
  };
  for (const ex of examples) {
    if (!ex.heard) continue;
    consider(ex.phraseId, keySimilarity(key, ex.key || toMatchKey(ex.heard)), 'history');
  }
  for (const p of phrases) {
    const s1 = keySimilarity(key, p.key || toMatchKey(p.text));
    const s2 = p.roman ? keySimilarity(key, p.romanKey || toMatchKey(p.roman)) : 0;
    // Other common wordings (code-mixed English, short forms, female forms).
    let s3 = 0;
    for (const k of p.aliasKeys || (p.aliases || []).map(toMatchKey)) s3 = Math.max(s3, keySimilarity(key, k));
    // Matching the phrase itself counts a little less than matching this user's own history.
    consider(p.id, 0.92 * Math.max(s1, s2, s3), 'phrase');
  }
  return [...best.values()].sort((x, y) => y.score - x.score);
}

// Yes/no detection from text, for confirming by voice.
export function detectYesNo(transcript, yesWords, noWords) {
  const tokens = new Set(toMatchKey(transcript).split(' ').filter(Boolean));
  const has = (words) => words.some((w) => tokens.has(toMatchKey(w)));
  const yes = has(yesWords);
  const no = has(noWords);
  if (yes && !no) return 'yes';
  if (no && !yes) return 'no';
  return null;
}
