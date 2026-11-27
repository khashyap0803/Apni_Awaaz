// Speaking out loud (cloud voice when available, else the phone's own voice)
// and the browser's built-in speech recognition (no key needed).
import { api } from './api.js';
import { langOf } from './data/languages.js';

const TTS_CACHE = 'apni-tts-v1';
const memoryCache = new Map();
let currentAudio = null;

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function stopSpeaking() {
  try {
    window.speechSynthesis?.cancel();
  } catch {}
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
}

function playBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    currentAudio = audio;
    const done = () => {
      URL.revokeObjectURL(url);
      if (currentAudio === audio) currentAudio = null;
      resolve();
    };
    audio.onended = done;
    audio.onpause = done;
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Audio playback failed'));
    };
    audio.play().catch(reject);
  });
}

// Cloud voices are cached (memory + Cache Storage) so quick phrases still speak offline.
async function cloudVoice(text, lang, rate) {
  const key = `/tts-cache/${lang}/${rate}/${hash(text)}`;
  if (memoryCache.has(key)) return memoryCache.get(key);
  let cache = null;
  try {
    cache = await caches.open(TTS_CACHE);
    const hit = await cache.match(key);
    if (hit) {
      const blob = await hit.blob();
      memoryCache.set(key, blob);
      return blob;
    }
  } catch {}
  const blob = await api.tts(text, lang, rate);
  if (!blob) return null;
  memoryCache.set(key, blob);
  try {
    await cache?.put(key, new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/wav' } }));
  } catch {}
  return blob;
}

let voicesReady = null;
function loadVoices() {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  if (voicesReady) return voicesReady;
  voicesReady = new Promise((resolve) => {
    const have = speechSynthesis.getVoices();
    if (have.length) return resolve(have);
    const timer = setTimeout(() => resolve(speechSynthesis.getVoices()), 800);
    speechSynthesis.addEventListener(
      'voiceschanged',
      () => {
        clearTimeout(timer);
        resolve(speechSynthesis.getVoices());
      },
      { once: true }
    );
  });
  return voicesReady;
}

export async function hasDeviceVoice(lang) {
  const voices = await loadVoices();
  const code = langOf(lang).bcp47.toLowerCase();
  return voices.some((v) => v.lang.toLowerCase().replace('_', '-').startsWith(code.slice(0, 2)));
}

async function speakDevice(text, lang, rate) {
  if (!('speechSynthesis' in window)) return;
  const voices = await loadVoices();
  const code = langOf(lang).bcp47;
  const norm = (s) => s.toLowerCase().replace('_', '-');
  const voice =
    voices.find((v) => norm(v.lang) === norm(code)) || voices.find((v) => norm(v.lang).startsWith(code.slice(0, 2).toLowerCase()));
  // An English voice reading Telugu script says nothing useful: show text only.
  if (!voice && voices.length && !code.startsWith('en')) return;
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = code;
    if (voice) u.voice = voice;
    u.rate = rate;
    // Some browsers never fire onend; never let the app hang waiting.
    const safety = setTimeout(resolve, 2500 + text.length * 140);
    u.onend = u.onerror = () => {
      clearTimeout(safety);
      resolve();
    };
    speechSynthesis.speak(u);
  });
}

// Resolves when speaking has finished, so the mic never records the app's own voice.
export async function speak(text, lang, { rate = 0.9, cloud = true } = {}) {
  stopSpeaking();
  if (!text) return 'none';
  if (cloud && langOf(lang).cloudTts && api.cloudTts) {
    try {
      const blob = await cloudVoice(text, lang, rate);
      if (blob) {
        await playBlob(blob);
        return 'cloud';
      }
    } catch (err) {
      console.warn('Cloud voice failed, using device voice', err);
    }
  }
  await speakDevice(text, lang, rate);
  return 'device';
}

// ---------- Browser speech recognition (Chrome/Edge/Android; no key) ----------

export class BrowserASR {
  static supported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  constructor() {
    this.finals = [];
    this.interim = '';
    this.rec = null;
    this.onPartial = null;
    this.error = null;
  }

  start(bcp47) {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.done = new Promise((resolve) => (this.resolve = resolve));
    if (!R) {
      this.resolve('');
      return;
    }
    try {
      const r = new R();
      r.lang = bcp47;
      r.continuous = true;
      r.interimResults = true;
      r.maxAlternatives = 1;
      r.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) this.finals.push(res[0].transcript);
          else interim += res[0].transcript;
        }
        this.interim = interim;
        this.onPartial?.(this.text());
      };
      r.onerror = (e) => {
        this.error = e.error;
      };
      r.onend = () => this.resolve(this.text());
      r.start();
      this.rec = r;
    } catch (err) {
      this.error = String(err);
      this.resolve('');
    }
  }

  text() {
    return [...this.finals, this.interim].join(' ').replace(/\s+/g, ' ').trim();
  }

  async stop(waitMs = 1200) {
    try {
      this.rec?.stop();
    } catch {}
    const timeout = new Promise((r) => setTimeout(() => r(this.text()), waitMs));
    return Promise.race([this.done, timeout]);
  }

  abort() {
    try {
      this.rec?.abort();
    } catch {}
  }
}
