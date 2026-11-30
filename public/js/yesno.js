// Answering yes / no by voice: used to confirm a guess, and to approve
// sending it on WhatsApp or calling family.
//
// Two opinions, so it works for every voice:
//   - the sound model: this person's own taught recordings of yes and no,
//     which works however unclear their "avunu" is;
//   - speech-to-text (cloud, or the browser's own): a carer's ordinary
//     "haan" works too, and so does a person whose yes is clear.
// If the two disagree, nothing is decided and the person taps instead.
import { profile } from './profile.js';
import { recorder } from './audio/recorder.js';
import { extractFeatures, qualityCheck, SR } from './audio/dsp.js';
import { encodeWav } from './audio/wav.js';
import { rankPhrases } from './engine/acoustic.js';
import { detectYesNo } from './engine/textmatch.js';
import { yesWords, noWords, langOf } from './data/languages.js';
import { api } from './api.js';
import { BrowserASR } from './speech.js';

// From the person's own yes / no recordings; null when not taught or unclear.
export function yesNoBySound(samples, lang) {
  const yesRecs = profile.recordingsFor(`${lang}:yes`);
  const noRecs = profile.recordingsFor(`${lang}:no`);
  if (!yesRecs.length || !noRecs.length) return null;
  const { feat, analysis } = extractFeatures(samples, SR);
  if (qualityCheck(analysis) === 'silence') return null;
  const ranked = rankPhrases(feat, [...yesRecs, ...noRecs].map((s) => ({ phraseId: s.phraseId, feat: s.feat })));
  const y = ranked.find((r) => r.phraseId.endsWith(':yes'));
  const n = ranked.find((r) => r.phraseId.endsWith(':no'));
  if (!y || !n) return null;
  // Not like either recording (a cough, a word from someone else): no opinion.
  const threshold = profile.calib[lang]?.threshold;
  if (threshold && Math.min(y.dist, n.dist) > threshold * 1.25) return null;
  if (y.dist < n.dist * 0.92) return 'yes';
  if (n.dist < y.dist * 0.92) return 'no';
  return null;
}

export function canAnswerByVoice(lang) {
  const taught = profile.recordingsFor(`${lang}:yes`).length && profile.recordingsFor(`${lang}:no`).length;
  return !!(taught || api.cloudStt || (profile.settings.browserAsr && BrowserASR.supported()));
}

// samples: 16 kHz audio of the answer. Returns { answer, bySound, byText, heard }.
export async function decideYesNo(samples, lang, { browserText = '' } = {}) {
  const bySound = yesNoBySound(samples, lang);
  let heard = browserText;
  if (!heard && api.cloudStt) {
    try {
      const { analysis, trimmed } = extractFeatures(samples, SR);
      if (qualityCheck(analysis) !== 'silence') {
        const out = await api.transcribe({ wav: encodeWav(trimmed, SR), lang });
        heard = (out.results || []).map((r) => r.text).filter(Boolean).join(' ');
      }
    } catch {
      heard = '';
    }
  }
  const byText = heard ? detectYesNo(heard, yesWords(lang), noWords(lang)) : null;
  const answer = bySound && byText && bySound !== byText ? null : bySound || byText;
  return { answer, bySound, byText, heard };
}

// Listens for a spoken yes / no, twice if the first time nothing was said.
// People with dysarthria may need a few seconds to start, so it waits 8 s.
export async function listenYesNo(lang, { onListening, onHeard, isActive = () => true, attempts = 2 } = {}) {
  for (let i = 0; i < attempts && isActive(); i++) {
    let asr = null;
    if (!api.cloudStt && profile.settings.browserAsr && BrowserASR.supported()) {
      asr = new BrowserASR();
      asr.start(langOf(lang).bcp47);
    }
    onListening?.(i);
    let rec;
    try {
      rec = await recorder.record({ silenceMs: 1300, maxMs: 6000, noSpeechMs: 8000 });
    } catch {
      asr?.abort();
      return null;
    }
    const browserText = asr ? await asr.stop(800) : '';
    if (!rec || !isActive()) return null;
    if (!rec.speechStarted && !browserText) continue;
    const d = await decideYesNo(rec.samples, lang, { browserText });
    onHeard?.(d);
    if (d.answer) return d.answer;
  }
  return null;
}
