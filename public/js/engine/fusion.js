// Combines the three engines into one ranked list with a confidence:
//   acoustic - this user's own sounds (on-device, always on)
//   text     - speech-to-text compared with this user's past transcripts
//   llm      - "what did they most likely mean?" (cloud, optional)
import { textSimilarity } from './textmatch.js';

export const WEIGHTS = { acoustic: 0.5, text: 0.3, llm: 0.45 };
const SINGLE_ENGINE_TRUST = { acoustic: 1, text: 0.9, llm: 0.85 };

// Similarities -> probabilities, scaled by how strong the best match is.
export function textPosterior(scored, { temperature = 0.06 } = {}) {
  if (!scored?.length) return null;
  const s0 = scored[0].score;
  const w = scored.map((s) => Math.exp((s.score - s0) / temperature));
  const sum = w.reduce((a, b) => a + b, 0);
  const strength = Math.max(0, Math.min(1, (s0 - 0.35) / 0.5));
  return { list: scored.map((s, i) => ({ ...s, p: (w[i] / sum) * strength })), strength };
}

export function confidenceBucket(c) {
  if (c >= 0.7) return 'high';
  if (c >= 0.45) return 'medium';
  return 'low';
}

// phrases: Map(id -> { id, text, ... }); acoustic/text: posteriors; llm: sanitized LLM result.
// prior: Map(phraseId -> factor), a small head start for phrases that matter
// for the person's health conditions (profile.conditionPrior).
export function fuse({ phrases, acoustic = null, text = null, llm = null, prior = null }) {
  const cands = new Map();
  const phraseCand = (id) => {
    const p = phrases.get(id);
    if (!p) return null;
    if (!cands.has(id)) cands.set(id, { key: id, phraseId: id, text: p.text, phrase: p, parts: {} });
    return cands.get(id);
  };
  const freeCand = (sentence) => {
    const key = `free:${sentence.toLowerCase()}`;
    if (!cands.has(key)) cands.set(key, { key, phraseId: null, text: sentence, phrase: null, free: true, parts: {} });
    return cands.get(key);
  };

  const active = [];
  const tops = {};
  if (acoustic?.list?.length) {
    active.push('acoustic');
    for (const r of acoustic.list.slice(0, 6)) {
      const c = phraseCand(r.phraseId);
      if (c) c.parts.acoustic = r.p;
    }
    if (acoustic.list[0].p > 0.2) tops.acoustic = acoustic.list[0].phraseId;
  }
  if (text?.list?.length) {
    active.push('text');
    for (const r of text.list.slice(0, 6)) {
      const c = phraseCand(r.phraseId);
      if (c) c.parts.text = r.p;
    }
    // A transcript that matches several phrases equally well (the same mumble
    // was heard for each of them before) names no winner.
    const tied = text.list[1] && text.list[0].score - text.list[1].score < 0.02;
    if (text.strength > 0.3 && !tied) tops.text = text.list[0].phraseId;
  }
  if (llm?.best_guess) {
    active.push('llm');
    const place = (sentence, score, preferId) => {
      let c = preferId ? phraseCand(preferId) : null;
      if (!c) {
        let bestId = null;
        let bestSim = 0;
        for (const p of phrases.values()) {
          const s = textSimilarity(sentence, p.text);
          if (s > bestSim) {
            bestSim = s;
            bestId = p.id;
          }
        }
        c = bestSim >= 0.88 ? phraseCand(bestId) : freeCand(sentence);
      }
      c.parts.llm = Math.max(c.parts.llm || 0, score);
      return c;
    };
    tops.llm = place(llm.best_guess, llm.confidence, llm.matched_phrase_id).key;
    for (const alt of llm.alternatives || []) place(alt, llm.confidence * 0.3);
  }

  // A transcript that matches nothing in the history (heavily garbled speech)
  // is not evidence against the other engines: the history engine only gets
  // as much say as its best match is strong.
  const weight = { ...WEIGHTS, text: WEIGHTS.text * Math.max(0, Math.min(1, text?.strength ?? 1)) };
  const wsum = active.reduce((s, k) => s + weight[k], 0);
  for (const c of cands.values()) {
    let s = 0;
    for (const k of active) s += weight[k] * (c.parts[k] || 0);
    c.score = wsum ? s / wsum : 0;
    c.agree = Object.values(tops).filter((k) => k === c.key).length;
    if (c.agree >= 2) c.score = Math.min(1, c.score + 0.1 * (c.agree - 1));
    if (prior && c.phraseId && prior.has(c.phraseId)) c.score = Math.min(1, c.score * prior.get(c.phraseId));
  }
  // Drop candidates with essentially no support; "no idea" must look like no idea.
  const list = [...cands.values()]
    .filter((c) => c.score >= 0.03)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  const top = list[0];
  let confidence = 0;
  if (top && top.score > 0) {
    // High only when the best guess is strong AND clearly ahead of the next one.
    const lead = Math.min(1, (top.score - (list[1]?.score || 0)) / top.score);
    confidence = top.score * (0.7 + 0.3 * lead);
    // The sound model is calibrated on real data; text similarity and the
    // LLM's self-reported confidence are not, so alone they count for less.
    const voters = active.filter((k) => k !== 'text' || text.strength >= 0.15);
    if (voters.length === 1) confidence *= SINGLE_ENGINE_TRUST[voters[0]];
    confidence = Math.max(0, Math.min(1, confidence));
  }
  return { candidates: list, confidence, bucket: confidenceBucket(confidence), active, tops };
}
