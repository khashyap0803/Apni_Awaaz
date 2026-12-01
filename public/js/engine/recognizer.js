// The recognition pipeline:
//   1. quality check + trim (on-device)
//   2. sound match against this user's recordings (on-device, instant, offline)
//   3. speech-to-text: Sarvam / Whisper (cloud, optional) + browser recognition
//   4. text match against what speech AI heard in the past for this user
//   5. LLM "what did they mean?" (cloud, optional)
//   6. fusion -> ranked guesses with confidence
import { extractFeatures, qualityCheck, SR } from '../audio/dsp.js';
import { encodeWav } from '../audio/wav.js';
import { rankPhrases, acousticPosterior } from './acoustic.js';
import { informativeness, scoreTranscript, textSimilarity } from './textmatch.js';
import { toMatchKey } from './translit.js';
import { fuse, textPosterior } from './fusion.js';
import { api } from '../api.js';
import { profile } from '../profile.js';
import { langOf } from '../data/languages.js';
import { conditionOf } from '../data/conditions.js';

const conditionNames = (ids) => (ids || []).map((id) => conditionOf(id)?.name).filter(Boolean);

const ENGINE_LABEL = { sarvam: 'Sarvam', whisper: 'Whisper', browser: 'Browser', typed: 'Typed' };
export const engineLabel = (e) => ENGINE_LABEL[e] || e;

function textScores(transcripts, idx) {
  // Best score per phrase across all transcripts.
  const best = new Map();
  for (const t of transcripts) {
    for (const s of scoreTranscript(t.text, idx.phrases, idx.examples)) {
      const cur = best.get(s.phraseId);
      if (!cur || s.score > cur.score) best.set(s.phraseId, { ...s, engine: t.engine });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

// The LLM is the slowest engine and the only one with a tight free-tier quota
// (about 6 calls a minute on Groq). Skip it when the on-device sound model and
// the speech history already agree, or one of them is very sure.
export function llmNeeded(prelim) {
  if (!prelim.candidates.length) return true;
  const { acoustic, text } = prelim.tops;
  if (acoustic && text && acoustic === text && prelim.confidence >= 0.8) return false;
  return prelim.confidence < 0.92;
}

// At least one transcript with a real word (three letters or more), not just "aa" or "mm".
export function hasWordsToInterpret(transcripts) {
  return transcripts.some((t) => informativeness(toMatchKey(t.text || '')) >= 0.6);
}

// Only the history that matters for this guess: fewer tokens, fewer rate limits.
function relevantExamples(idx, acoustic, text, max = 30) {
  const ids = new Set([...(acoustic?.list || []).slice(0, 6), ...(text?.list || []).slice(0, 6)].map((r) => r.phraseId));
  const relevant = idx.examples.filter((e) => ids.has(e.phraseId));
  const pool = relevant.length >= 10 ? relevant : [...relevant, ...idx.examples.filter((e) => !ids.has(e.phraseId))];
  return pool.slice(-max).map((e) => ({ heard: e.heard, meant: e.meant, id: e.phraseId }));
}

async function interpret(lang, transcripts, acoustic, text, phrases) {
  const idx = profile.textIndex(lang);
  const candidates = (acoustic?.list || []).slice(0, 6).map((r) => {
    const p = phrases.get(r.phraseId);
    return { id: r.phraseId, text: p?.text, meaning: p?.meaning, score: r.p };
  });
  const examples = relevantExamples(idx, acoustic, text);
  const out = await api.interpret({
    languageName: langOf(lang).name,
    transcripts: transcripts.map((t) => ({ engine: engineLabel(t.engine), text: t.text })),
    candidates,
    examples,
    vocabulary: profile.vocabWords(),
    recent: profile.recentSentences(lang),
    conditions: conditionNames(profile.settings.conditions),
  });
  return out?.configured ? out : null;
}

// input: { samples?: Float32Array at 16 kHz, browserText?: string, typedText?: string }
export async function recognize(input, { lang, onStage = () => {} }) {
  const t0 = performance.now();
  const timings = {};
  const phrases = profile.phraseMap(lang);
  const prior = profile.conditionPrior(lang);
  const result = { status: 'ok', lang, transcripts: [], errors: [], timings };

  // 1 + 2: on-device
  let wav = null;
  if (input.samples) {
    onStage('acoustic', 'run');
    const { feat, analysis, trimmed } = extractFeatures(input.samples, SR);
    result.analysis = analysis;
    result.quality = qualityCheck(analysis);
    if (result.quality === 'silence' && !input.browserText) {
      onStage('acoustic', 'skip');
      return { ...result, status: 'silence' };
    }
    if (result.quality === 'long') {
      onStage('acoustic', 'skip', { reason: 'recording too long' });
      return { ...result, status: 'long' };
    }
    result.feat = feat;
    wav = encodeWav(trimmed, SR);
    result.wav = wav;
    const templates = profile.templatesFor(lang);
    const t = performance.now();
    if (templates.length) {
      // null when nothing taught is remotely the same length (e.g. a long
      // sentence when only short words were taught): no sound evidence then.
      result.acoustic = acousticPosterior(rankPhrases(feat, templates), profile.calib[lang]);
      timings.acoustic = performance.now() - t;
      if (result.acoustic) {
        onStage('acoustic', 'done', { top: phrases.get(result.acoustic.list[0]?.phraseId)?.text, p: result.acoustic.confidence, ms: timings.acoustic, n: templates.length });
      } else onStage('acoustic', 'skip', { reason: 'no similar recording taught' });
    } else onStage('acoustic', 'skip', { reason: 'no recordings yet' });
  }

  // 3: speech-to-text
  if (input.typedText) result.transcripts.push({ engine: 'typed', text: input.typedText.trim() });
  if (input.browserText) result.transcripts.push({ engine: 'browser', text: input.browserText.trim() });
  if (wav && api.cloudStt) {
    onStage('stt', 'run');
    const t = performance.now();
    try {
      const out = await api.transcribe({ wav, lang, terms: profile.vocabWords() });
      for (const r of out.results || []) if (r.text) result.transcripts.push({ engine: r.engine, text: r.text, ms: r.ms });
      result.errors.push(...(out.errors || []));
      timings.stt = performance.now() - t;
      onStage('stt', 'done', { texts: result.transcripts.filter((x) => x.engine !== 'browser'), ms: timings.stt });
    } catch (err) {
      result.errors.push({ engine: 'stt', error: String(err.message || err) });
      onStage('stt', 'fail', { error: String(err.message || err) });
    }
  } else if (!input.typedText) {
    onStage('stt', result.transcripts.length ? 'done' : 'skip', { texts: result.transcripts, reason: api.online ? 'key not set' : 'offline' });
  }

  // 4: text history matching
  const idx = profile.textIndex(lang);
  if (result.transcripts.length) {
    result.text = textPosterior(textScores(result.transcripts, idx));
  }

  // 5: LLM, only when the on-device engines are not already sure, and only
  // when speech-to-text heard actual words. Given a lone "aa", it guesses from
  // the history and, in the real microphone test, overruled a correct sound match.
  const prelim = fuse({ phrases, acoustic: result.acoustic, text: result.text, prior });
  const needLlm = llmNeeded(prelim);
  const hasWords = hasWordsToInterpret(result.transcripts);
  // Why the LLM was left out, for the "how it understood this" panel.
  const skipLlm = (reason) => {
    result.llmSkipped = reason;
    onStage('llm', 'skip', { reason });
  };
  if (api.llm && !needLlm) {
    skipLlm('not needed, already sure');
  } else if (api.llm && !hasWords) {
    skipLlm('no words to interpret');
  } else if (api.llm) {
    onStage('llm', 'run');
    const t = performance.now();
    try {
      const out = await interpret(lang, result.transcripts, result.acoustic, result.text, phrases);
      if (out) {
        result.llm = out.result;
        result.llmModel = out.model;
      }
      timings.llm = performance.now() - t;
      onStage('llm', 'done', { guess: result.llm?.best_guess, note: result.llm?.note, ms: timings.llm });
    } catch (err) {
      result.errors.push({ engine: 'llm', error: String(err.message || err) });
      onStage('llm', 'fail', { error: String(err.message || err) });
    }
  } else skipLlm(api.online ? 'key not set' : 'offline');

  // 6: fusion
  const fused = fuse({ phrases, acoustic: result.acoustic, text: result.text, llm: result.llm, prior });
  Object.assign(result, fused);
  // The raw transcript, shown as "what standard speech AI heard".
  result.heard = result.transcripts.find((t) => t.engine !== 'typed')?.text || result.transcripts[0]?.text || '';
  timings.total = performance.now() - t0;
  onStage('fuse', 'done', { ms: timings.total });
  if (!result.candidates.length) result.status = 'unknown';
  return result;
}

// Did standard speech-to-text alone get it right? Used for the honest comparison chart.
export function transcriptMatches(result, chosenText) {
  const raw = result.transcripts.filter((t) => t.engine !== 'typed');
  if (!raw.length || !chosenText) return null;
  return raw.some((t) => textSimilarity(t.text, chosenText) >= 0.8);
}
