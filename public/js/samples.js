// "Try a sample voice": recordings of imitated dysarthric speech (the
// recordings/ folder of the repository), so anyone can try the whole app,
// even without a microphone or a speech impairment. Loading one teaches the
// 10 essential phrases from two recordings each, together with what Sarvam
// speech-to-text heard in them, exactly as if the person had taught them.
import { profile } from './profile.js';
import { decodeAudioFile } from './audio/decode.js';
import { extractFeatures, qualityCheck, SR } from './audio/dsp.js';
import { encodeWav } from './audio/wav.js';

const BASE = '/recordings/';
let manifest = null;

export async function sampleManifest() {
  if (manifest) return manifest;
  try {
    const res = await fetch(`${BASE}samples.json`, { cache: 'no-cache' });
    manifest = res.ok ? await res.json() : {};
  } catch {
    manifest = {};
  }
  return manifest;
}

export async function hasSampleVoice(lang) {
  const m = await sampleManifest();
  return !!m[lang]?.phrases?.some((p) => p.essential && p.teach?.length);
}

// The recordings to try after loading: one new take of each essential phrase.
export async function sampleTests(lang) {
  const m = await sampleManifest();
  return (m[lang]?.phrases || []).filter((p) => p.essential && p.test);
}

// The sample person's own spoken "yes" or "no" (a take not used for teaching),
// so the demo can answer the app's questions by voice too.
export async function sampleAnswer(lang, word) {
  const m = await sampleManifest();
  return m[lang]?.phrases?.find((p) => p.concept === word)?.test || null;
}

export async function sampleAudio(rel) {
  const res = await fetch(BASE + rel);
  if (!res.ok) throw new Error('Could not load the sample recording.');
  const blob = await res.blob();
  return decodeAudioFile(new File([blob], rel.split('/').pop(), { type: blob.type || 'audio/mpeg' }));
}

let playing = null;
export function stopSample() {
  playing?.pause();
  playing = null;
}

// Plays a sample out loud; resolves when it ends (or is stopped).
export function playSample(rel) {
  stopSample();
  return new Promise((resolve) => {
    const a = new Audio(BASE + rel);
    playing = a;
    const done = () => {
      if (playing === a) playing = null;
      resolve();
    };
    a.onended = done;
    a.onpause = done;
    a.onerror = done;
    a.play().catch(done);
  });
}

export async function loadSampleVoice(lang, onProgress) {
  const m = await sampleManifest();
  const set = m[lang];
  if (!set) throw new Error('There is no sample voice for this language yet.');
  await profile.ensureStarter(lang);
  await profile.removeSampleVoice(lang);
  const items = set.phrases.filter((p) => p.essential && profile.phrases.has(p.id));
  const total = items.reduce((s, p) => s + p.teach.length, 0);
  let done = 0;
  for (const p of items) {
    for (let i = 0; i < p.teach.length; i++) {
      const { feat, analysis, trimmed } = extractFeatures(await sampleAudio(p.teach[i]), SR);
      if (qualityCheck(analysis) === 'ok') {
        await profile.addSample({
          phraseId: p.id,
          feat,
          audio: new Blob([encodeWav(trimmed, SR)], { type: 'audio/wav' }),
          heard: p.heard?.[i] ? [{ engine: 'sarvam', text: p.heard[i] }] : [],
          source: 'sample',
          stats: { snrDb: Math.round(analysis.snrDb), speechMs: Math.round(analysis.speechMs) },
        });
      }
      onProgress?.(++done / total);
    }
  }
  await profile.recalibrate(lang);
  await profile.saveSettings({ sampleVoice: { ...(profile.settings.sampleVoice || {}), [lang]: true } });
}
