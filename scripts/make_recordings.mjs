#!/usr/bin/env node
// Builds recordings/: every starter phrase in Telugu, Hindi and English, said
// by one imitated "person" per language with dysarthric speech, as MP3.
// For trying Apni Awaaz without a speech impairment: play them from another
// device into the microphone, or pick them with "Use a recording".
//
//   npm install --no-save lamejs@1.2.1        (MP3 encoder, only for this script)
//   node scripts/make_recordings.mjs [outDir] [--lang te] [--heard] [--cache dir] [--wav dir]
//
// Needs SARVAM_API_KEY in .env (clear speech comes from Sarvam's voices). The
// clear speech is cached, so re-running only redoes the imitation. --heard
// also asks Sarvam speech-to-text what it hears in each teaching recording of
// the 10 essentials; the app's "Try a sample voice" loads that as history.
// Writes recordings/samples.json, the list the app reads.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../server/env.js';
import { getConfig } from '../server/config.js';
import { sarvamSpeak, sarvamTranscribe } from '../server/providers/sarvam.js';
import { starterPhrases } from '../public/js/data/phrases.js';
import { decodeWav, encodeWav } from '../public/js/audio/wav.js';
import { resample } from '../public/js/audio/dsp.js';
import { dysarthric } from './dysarthria.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : null;
};
const OUT = path.resolve(args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) || path.join(ROOT, 'recordings'));
const CACHE = path.resolve(opt('cache') || path.join(ROOT, '.testdata', 'tts-cache'));
const WAV_OUT = opt('wav') ? path.resolve(opt('wav')) : null; // 16 kHz copies for scripts/evaluate.mjs

// One imitated person per language. Severity and voice stay the same for all
// their recordings; every take gets its own pace and random variation.
export const PEOPLE = {
  te: { folder: 'telugu', voice: 'rahul', severity: 'severe', name: 'Telugu' },
  hi: { folder: 'hindi', voice: 'priya', severity: 'severe', name: 'Hindi' },
  en: { folder: 'english', voice: 'kavya', severity: 'moderate', name: 'English' },
};
const TAKES = [
  { name: 'teach-1', dir: 'teach', suffix: '-1', pace: 0.9, seed: 11 },
  { name: 'teach-2', dir: 'teach', suffix: '-2', pace: 1.0, seed: 23 },
  { name: 'test', dir: 'speak', suffix: '', pace: 0.85, seed: 37 },
];
const SR_OUT = 22050;

function loadLame() {
  const require = createRequire(import.meta.url);
  let file = process.env.LAMEJS;
  if (!file) {
    try {
      file = require.resolve('lamejs/lame.all.js');
    } catch {
      throw new Error('MP3 encoder not found. Run: npm install --no-save lamejs@1.2.1  (or set LAMEJS=path/to/lame.all.js)');
    }
  }
  // The package's CommonJS entry is broken in Node; its single-file build works in a sandbox.
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(`${readFileSync(file, 'utf8')};this.lamejs = lamejs;`, ctx);
  return ctx.lamejs;
}

function toMp3(lame, x, sr, kbps = 48) {
  const enc = new lame.Mp3Encoder(1, sr, kbps);
  const pcm = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767)));
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152 * 20) parts.push(enc.encodeBuffer(pcm.subarray(i, i + 1152 * 20)));
  parts.push(enc.flush());
  return Buffer.concat(parts.map((p) => Buffer.from(p.buffer, p.byteOffset, p.length)));
}

async function clearSpeech(cfg, lang, person, phrase, take) {
  const file = path.join(CACHE, lang, `${phrase.concept}-${person.voice}-${take.pace}.wav`);
  if (existsSync(file)) return decodeWav(new Uint8Array(readFileSync(file)));
  mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; ; attempt++) {
    try {
      const wav = await sarvamSpeak({ key: cfg.sarvamKey, model: cfg.sarvamTtsModel, speaker: person.voice, text: phrase.text, languageCode: `${lang}-IN`, pace: take.pace });
      writeFileSync(file, wav);
      await new Promise((r) => setTimeout(r, 300));
      return decodeWav(new Uint8Array(wav));
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    }
  }
}

function hashSeed(...parts) {
  let h = 2166136261;
  for (const ch of parts.join('|')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

// What standard speech-to-text (Sarvam) heard for a recording: the app's
// "speech history" clue, the same thing it saves when someone teaches by voice.
async function heardBySarvam(cfg, lang, x16) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await sarvamTranscribe({ key: cfg.sarvamKey, model: cfg.sarvamSttModel, mode: cfg.sarvamSttMode, audio: Buffer.from(encodeWav(x16, 16000)), languageCode: `${lang}-IN` });
      await new Promise((res) => setTimeout(res, 300));
      return r.text;
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((res) => setTimeout(res, 3000 * (attempt + 1)));
    }
  }
}

async function main() {
  loadEnv(path.join(ROOT, '.env'));
  const cfg = getConfig();
  if (!cfg.sarvamKey) throw new Error('SARVAM_API_KEY is not set in .env');
  const lame = loadLame();
  const only = opt('lang');
  const withHeard = args.includes('--heard');
  const manifestFile = path.join(OUT, 'samples.json');
  const old = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : {};
  const manifest = { ...old };
  for (const [lang, person] of Object.entries(PEOPLE)) {
    if (only && only !== lang) continue;
    const phrases = starterPhrases(lang);
    const entries = [];
    for (const p of phrases) {
      const num = String(p.order + 1).padStart(2, '0');
      const entry = { id: p.id, concept: p.concept, num, text: p.text, roman: p.roman, meaning: p.meaning || p.text, essential: p.essential, teach: [], test: null, heard: [] };
      const prev = old[lang]?.phrases?.find((e) => e.id === p.id);
      for (const take of TAKES) {
        const { samples, sampleRate } = await clearSpeech(cfg, lang, person, p, take);
        const clear = resample(samples, sampleRate, SR_OUT);
        // Same habit for every take of a phrase; each take varies a little.
        const out = dysarthric(clear, SR_OUT, {
          severity: person.severity,
          seed: hashSeed(lang, p.concept, 'habit'),
          takeSeed: hashSeed(lang, p.concept, take.name, String(take.seed)),
        });
        const name = `${num}-${p.concept.replace(/_/g, '-')}${take.suffix}.mp3`;
        const dir = path.join(OUT, person.folder, take.dir);
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, name), toMp3(lame, out, SR_OUT));
        const rel = `${person.folder}/${take.dir}/${name}`;
        const x16 = resample(out, SR_OUT, 16000);
        if (take.dir === 'teach') {
          entry.teach.push(rel);
          // Only the essentials are used by "Try a sample voice", so only they need a transcript.
          const i = entry.teach.length - 1;
          entry.heard.push(withHeard && p.essential ? await heardBySarvam(cfg, lang, x16) : prev?.heard?.[i] || '');
        } else entry.test = rel;
        if (WAV_OUT) {
          const wdir = path.join(WAV_OUT, lang, p.concept);
          mkdirSync(wdir, { recursive: true });
          writeFileSync(path.join(wdir, `${take.name}.wav`), encodeWav(x16, 16000));
        }
      }
      entries.push(entry);
      process.stdout.write('.');
    }
    manifest[lang] = { language: person.name, folder: person.folder, severity: person.severity, phrases: entries };
    console.log(` ${person.name} done`);
  }
  writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 1)}\n`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
