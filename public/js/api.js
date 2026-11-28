// Client for the server's key-optional API. Every call fails soft: if the
// server, the network or a key is missing, the app carries on on-device.
import { bytesToBase64 } from './audio/wav.js';

const OFFLINE_ENGINES = {
  onDevice: { ready: true, label: 'On-device sound matcher (MFCC + DTW)' },
  sarvamStt: { ready: false, label: 'Sarvam speech-to-text', message: 'offline' },
  whisperStt: { ready: false, label: 'Whisper speech-to-text (Groq)', message: 'offline' },
  llm: { ready: false, label: 'LLM understanding (Groq)', message: 'offline' },
  cloudTts: { ready: false, label: 'Sarvam text-to-speech', message: 'offline' },
};

async function postJson(url, body, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const type = res.headers.get('content-type') || '';
    if (!type.includes('application/json')) {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { blob: await res.blob() };
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  status: { reachable: false, engines: OFFLINE_ENGINES },

  get online() {
    return (globalThis.navigator?.onLine ?? true) && this.status.reachable;
  },

  engine(name) {
    return this.status.engines?.[name] || { ready: false };
  },

  get cloudStt() {
    return this.online && (this.engine('sarvamStt').ready || this.engine('whisperStt').ready);
  },

  get llm() {
    return this.online && this.engine('llm').ready;
  },

  get cloudTts() {
    return this.online && this.engine('cloudTts').ready;
  },

  async refreshStatus() {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch('/api/status', { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      const data = await res.json();
      this.status = { reachable: true, engines: data.engines, version: data.version };
    } catch {
      this.status = { reachable: false, engines: OFFLINE_ENGINES };
    }
    return this.status;
  },

  // wav: Uint8Array. Returns { results: [{engine, text, ms}], errors, configured }.
  async transcribe({ wav, lang, terms = [] }) {
    if (!this.cloudStt) return { configured: false, results: [], errors: [] };
    return postJson('/api/transcribe', { audio: bytesToBase64(wav), mime: 'audio/wav', lang, terms }, 25000);
  },

  async interpret(payload) {
    if (!this.llm) return { configured: false };
    return postJson('/api/interpret', payload, 25000);
  },

  // Returns an audio Blob, or null when cloud voice is unavailable.
  async tts(text, lang, pace) {
    if (!this.cloudTts) return null;
    const out = await postJson('/api/tts', { text, lang, pace }, 20000);
    return out.blob || null;
  },
};
