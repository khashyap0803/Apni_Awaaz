// The user's voice profile: phrases, recordings (features + audio), what
// speech AI heard each time, personal words, history and settings.
import { openStorage } from './db.js';
import { aliasesFor, starterPhrases, URGENT_WORDS } from './data/phrases.js';
import { boostedConcepts, conditionPhrases, CONDITION_PRIOR } from './data/conditions.js';
import { DEMO_HEARD, demoHistory } from './data/demo.js';
import { toMatchKey } from './engine/translit.js';
import { calibrate } from './engine/acoustic.js';
import { bytesToBase64, decodeWav } from './audio/wav.js';
import { extractFeatures, FEATURE_VERSION, resample, SR } from './audio/dsp.js';

export const DEFAULT_SETTINGS = {
  lang: null,
  onboarded: false,
  demo: false,
  familyName: '',
  familyPhone: '',
  rate: 0.9,
  pauseMs: 2500,
  repsPerPhrase: 2,
  voiceConfirm: true,
  browserAsr: true,
  keepAudio: true,
  cloudVoice: true,
  browserFilters: false, // the browser's noise suppression / auto gain (see recorder.js)
  micDeviceId: '', // '' = the browser's default microphone
  afterConfirm: 'ask', // 'ask' (by voice), 'auto' or 'off': WhatsApp / call family after confirming
  conditions: [], // health conditions (data/conditions.js)
  sampleVoice: {}, // languages with a sample voice loaded (samples.js)
};

const MAX_TEMPLATES_PER_PHRASE = 8;
const MAX_EVENTS = 1500;
const MAX_EVENT_AUDIO = 60;
const DAY = 86400000;

export const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function isUrgentText(text) {
  const k = (text || '').toLowerCase();
  return URGENT_WORDS.some((w) => k.includes(w.toLowerCase()));
}

function encodeFeat(feat) {
  if (!feat) return null;
  const bytes = new Uint8Array(feat.data.buffer, feat.data.byteOffset, feat.data.byteLength);
  return { frames: feat.frames, dims: feat.dims, data: bytesToBase64(bytes) };
}

function decodeFeat(obj) {
  if (!obj) return null;
  if (obj.data instanceof Float32Array) return obj;
  const bin = atob(obj.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { frames: obj.frames, dims: obj.dims, data: new Float32Array(bytes.buffer) };
}

class Profile {
  constructor() {
    this.store = null;
    this.settings = { ...DEFAULT_SETTINGS };
    this.phrases = new Map();
    this.samples = new Map();
    this.events = [];
    this.vocab = [];
    this.calib = {};
    this.version = 0;
    this.listeners = new Set();
    this.byPhrase = new Map();
    this.textCache = new Map();
  }

  async load() {
    this.store = await openStorage();
    const [kv, phrases, samples, events, vocab] = await Promise.all(
      ['kv', 'phrases', 'samples', 'events', 'vocab'].map((s) => this.store.getAll(s))
    );
    for (const row of kv) {
      if (row.key === 'settings') Object.assign(this.settings, row.value);
      else if (row.key.startsWith('calib:')) this.calib[row.key.slice(6)] = row.value;
    }
    for (const p of phrases) this.phrases.set(p.id, p);
    for (const s of samples) this.samples.set(s.id, s);
    this.events = events.sort((a, b) => a.ts - b.ts);
    this.vocab = vocab;
    const version = kv.find((r) => r.key === 'featVersion')?.value ?? 0;
    this.touch();
    if (version !== FEATURE_VERSION) await this.refreshFeatures();
  }

  // The way recordings are measured improved: re-measure every saved
  // recording from its audio, so taught phrases and new speech are compared
  // the same way. Recordings kept without audio keep their old features.
  async refreshFeatures() {
    const changed = [];
    for (const s of this.samples.values()) {
      if (!s.feat || !s.audio?.arrayBuffer) continue;
      try {
        const { samples, sampleRate } = decodeWav(new Uint8Array(await s.audio.arrayBuffer()));
        const x = sampleRate === SR ? samples : resample(samples, sampleRate, SR);
        s.feat = extractFeatures(x, SR).feat;
        changed.push(s);
      } catch (err) {
        console.warn('Could not re-measure a recording', err);
      }
    }
    if (changed.length) await this.store.putMany('samples', changed);
    await this.store.put('kv', { key: 'featVersion', value: FEATURE_VERSION });
    this.touch();
    for (const lang of new Set(changed.map((s) => s.lang).filter(Boolean))) {
      if (this.templatesFor(lang).length >= 2) await this.recalibrate(lang);
    }
    return changed.length;
  }

  get persistent() {
    return !!this.store?.persistent;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  touch() {
    this.version++;
    this.textCache.clear();
    this.byPhrase = new Map();
    for (const s of this.samples.values()) {
      if (!this.byPhrase.has(s.phraseId)) this.byPhrase.set(s.phraseId, []);
      this.byPhrase.get(s.phraseId).push(s);
    }
    for (const list of this.byPhrase.values()) list.sort((a, b) => a.createdAt - b.createdAt);
    for (const fn of this.listeners) fn();
  }

  async saveSettings(patch) {
    Object.assign(this.settings, patch);
    await this.store.put('kv', { key: 'settings', value: { ...this.settings } });
    this.touch();
  }

  // ----- phrases -----
  phrasesFor(lang) {
    return [...this.phrases.values()]
      .filter((p) => p.lang === lang)
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.createdAt || 0) - (b.createdAt || 0));
  }

  phraseMap(lang) {
    return new Map(this.phrasesFor(lang).map((p) => [p.id, p]));
  }

  // Phrases for the person's health conditions (data/conditions.js). Turning a
  // condition off removes its phrases unless they have been taught.
  async syncConditionPhrases(lang) {
    const wanted = conditionPhrases(lang, this.settings.conditions);
    const ids = new Set(wanted.map((p) => p.id));
    const missing = wanted.filter((p) => !this.phrases.has(p.id));
    const stale = [...this.phrases.values()].filter((p) => p.lang === lang && p.condition && !ids.has(p.id) && !this.recordingsFor(p.id).length);
    for (const p of missing) {
      p.createdAt = Date.now();
      this.phrases.set(p.id, p);
    }
    for (const p of stale) this.phrases.delete(p.id);
    if (missing.length) await this.store.putMany('phrases', missing);
    if (stale.length) await this.store.deleteMany('phrases', stale.map((p) => p.id));
    if (missing.length || stale.length) this.touch();
    return { added: missing.length, removed: stale.length };
  }

  // Phrase ids with a small head start in recognition, for the person's conditions.
  conditionPrior(lang) {
    const concepts = boostedConcepts(this.settings.conditions);
    const prior = new Map();
    if (!concepts.size) return prior;
    for (const p of this.phrasesFor(lang)) if (concepts.has(p.concept)) prior.set(p.id, CONDITION_PRIOR);
    return prior;
  }

  async ensureStarter(lang) {
    if (this.settings.conditions?.length) await this.syncConditionPhrases(lang);
    const missing = starterPhrases(lang).filter((p) => !this.phrases.has(p.id));
    if (!missing.length) return;
    const now = Date.now();
    for (const p of missing) {
      p.createdAt = now;
      this.phrases.set(p.id, p);
    }
    await this.store.putMany('phrases', missing);
    this.touch();
  }

  async addPhrase({ lang, text, meaning = '', urgent, icon = '💬' }) {
    const order = 100 + this.phrasesFor(lang).filter((p) => p.custom).length;
    const p = {
      id: uid(`${lang}:custom`),
      lang,
      concept: null,
      text: text.trim(),
      roman: '',
      meaning: meaning.trim(),
      icon,
      urgent: urgent ?? isUrgentText(`${text} ${meaning}`),
      order,
      essential: false,
      custom: true,
      pinned: false,
      createdAt: Date.now(),
    };
    this.phrases.set(p.id, p);
    await this.store.put('phrases', p);
    this.touch();
    return p;
  }

  async updatePhrase(id, patch) {
    const p = this.phrases.get(id);
    if (!p) return;
    Object.assign(p, patch);
    await this.store.put('phrases', p);
    this.touch();
  }

  async deletePhrase(id) {
    const samples = this.samplesFor(id).map((s) => s.id);
    for (const sid of samples) this.samples.delete(sid);
    this.phrases.delete(id);
    await this.store.deleteMany('samples', samples);
    await this.store.delete('phrases', id);
    this.touch();
  }

  // ----- samples (recordings) -----
  samplesFor(phraseId) {
    return this.byPhrase.get(phraseId) || [];
  }

  recordingsFor(phraseId) {
    return this.samplesFor(phraseId).filter((s) => s.feat);
  }

  templatesFor(lang) {
    const out = [];
    for (const p of this.phrasesFor(lang)) {
      const recs = this.recordingsFor(p.id).slice(-MAX_TEMPLATES_PER_PHRASE);
      for (const s of recs) out.push({ phraseId: p.id, feat: s.feat, sampleId: s.id });
    }
    return out;
  }

  // Cached, normalised text for matching: phrases + "heard -> meant" history.
  textIndex(lang) {
    if (this.textCache.has(lang)) return this.textCache.get(lang);
    const phrases = this.phrasesFor(lang).map((p) => ({
      id: p.id,
      text: p.text,
      roman: p.roman,
      key: toMatchKey(p.text),
      romanKey: p.roman ? toMatchKey(p.roman) : '',
      aliasKeys: (p.aliases || aliasesFor(p.lang, p.concept)).map(toMatchKey),
    }));
    const examples = [];
    for (const p of this.phrasesFor(lang)) {
      for (const s of this.samplesFor(p.id)) {
        for (const h of s.heard || []) {
          if (h.text) examples.push({ phraseId: p.id, heard: h.text, meant: p.text, key: toMatchKey(h.text) });
        }
      }
    }
    const idx = { phrases, examples };
    this.textCache.set(lang, idx);
    return idx;
  }

  async addSample({ phraseId, feat = null, audio = null, heard = [], source = 'teach', stats = null }) {
    const p = this.phrases.get(phraseId);
    const s = { id: uid('s'), phraseId, lang: p?.lang, feat, audio, heard, source, stats, createdAt: Date.now() };
    this.samples.set(s.id, s);
    await this.store.put('samples', s);
    this.touch();
    // Keep the newest recordings per phrase so matching stays fast on cheap
    // phones: drop the oldest ones learned from use first, taught ones last.
    const recs = this.recordingsFor(phraseId).filter((r) => r.id !== s.id);
    const extra = recs.length + 1 - MAX_TEMPLATES_PER_PHRASE * 2;
    if (extra > 0) {
      const order = [...recs.filter((r) => r.source !== 'teach'), ...recs.filter((r) => r.source === 'teach')];
      const drop = order.slice(0, extra).map((r) => r.id);
      for (const id of drop) this.samples.delete(id);
      await this.store.deleteMany('samples', drop);
      this.touch();
    }
    return s;
  }

  // Removes a sample voice loaded with "Try a sample voice" (samples.js).
  async removeSampleVoice(lang) {
    const ids = [...this.samples.values()].filter((s) => s.source === 'sample' && (!lang || s.lang === lang)).map((s) => s.id);
    for (const id of ids) this.samples.delete(id);
    if (ids.length) await this.store.deleteMany('samples', ids);
    const flags = { ...(this.settings.sampleVoice || {}) };
    if (lang) delete flags[lang];
    await this.saveSettings({ sampleVoice: lang ? flags : {} });
    if (ids.length && lang) {
      // The self-test numbers described the removed recordings too.
      if (this.templatesFor(lang).length >= 2) await this.recalibrate(lang);
      else if (this.calib[lang]) {
        delete this.calib[lang];
        await this.store.delete('kv', `calib:${lang}`);
        this.touch();
      }
    }
  }

  async setSampleHeard(sampleId, heard) {
    const s = this.samples.get(sampleId);
    if (!s) return;
    s.heard = heard;
    await this.store.put('samples', s);
    this.touch();
  }

  // Forget a phrase's sound recordings (keeps the phrase and its text history).
  async clearRecordings(phraseId) {
    const ids = this.recordingsFor(phraseId).map((s) => s.id);
    for (const id of ids) this.samples.delete(id);
    await this.store.deleteMany('samples', ids);
    this.touch();
  }

  async deleteSample(sampleId) {
    this.samples.delete(sampleId);
    await this.store.delete('samples', sampleId);
    this.touch();
  }

  // ----- events (history) -----
  async logEvent(evt) {
    const e = { id: uid('ev'), ts: Date.now(), reviewed: false, ...evt };
    this.events.push(e);
    await this.store.put('events', e);
    // Old events keep their text but drop audio/features to save space.
    const withAudio = this.events.filter((x) => x.audio || x.feat);
    if (withAudio.length > MAX_EVENT_AUDIO) {
      const old = withAudio.slice(0, withAudio.length - MAX_EVENT_AUDIO);
      for (const o of old) {
        o.audio = null;
        o.feat = null;
      }
      await this.store.putMany('events', old);
    }
    if (this.events.length > MAX_EVENTS) {
      const drop = this.events.splice(0, this.events.length - MAX_EVENTS);
      await this.store.deleteMany('events', drop.map((d) => d.id));
    }
    this.touch();
    return e;
  }

  async updateEvent(id, patch) {
    const e = this.events.find((x) => x.id === id);
    if (!e) return;
    Object.assign(e, patch);
    await this.store.put('events', e);
    this.touch();
  }

  recentSentences(lang, n = 5) {
    return this.events
      .filter((e) => e.lang === lang && !e.sample && e.chosen?.text)
      .slice(-n)
      .map((e) => e.chosen.text);
  }

  // ----- personal vocabulary -----
  async addVocab(word, kind = 'name') {
    const w = word.trim();
    if (!w || this.vocab.some((v) => v.word.toLowerCase() === w.toLowerCase())) return;
    const v = { id: uid('v'), word: w, kind, createdAt: Date.now() };
    this.vocab.push(v);
    await this.store.put('vocab', v);
    this.touch();
  }

  async removeVocab(id) {
    this.vocab = this.vocab.filter((v) => v.id !== id);
    await this.store.delete('vocab', id);
    this.touch();
  }

  vocabWords() {
    return this.vocab.map((v) => v.word);
  }

  // ----- usage, quick phrases, stats -----
  usage(lang) {
    const counts = new Map();
    for (const e of this.events) {
      if (e.lang !== lang || e.sample || !e.chosen?.phraseId) continue;
      counts.set(e.chosen.phraseId, (counts.get(e.chosen.phraseId) || 0) + 1);
    }
    return counts;
  }

  quickPhrases(lang, n = 12) {
    const usage = this.usage(lang);
    return this.phrasesFor(lang)
      // Urgent phrases for the person's conditions come right after pinned ones.
      .map((p) => ({ p, score: (p.pinned ? 1e6 : 0) + (p.condition && p.urgent ? 1e5 : 0) + (usage.get(p.id) || 0) * 100 + (p.essential ? 50 - (p.order || 0) : 0) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, n)
      .map((x) => x.p);
  }

  needsReview(lang) {
    return this.events
      .filter((e) => e.lang === lang && !e.sample && !e.reviewed && e.rank !== 0 && (e.feat || e.audio || e.transcripts?.length))
      .slice(-30)
      .reverse();
  }

  stats(lang) {
    const phrases = this.phrasesFor(lang);
    const taught = phrases.filter((p) => this.recordingsFor(p.id).length).length;
    const recordings = phrases.reduce((s, p) => s + this.recordingsFor(p.id).length, 0);
    const examples = this.textIndex(lang).examples.length;
    // Answered attempts only: an attempt nobody answered is not a wrong guess.
    const evs = this.events.filter((e) => e.lang === lang && e.rank != null && e.chosen);
    const now = Date.now();
    const startToday = new Date(now).setHours(0, 0, 0, 0);
    const days = [];
    for (let d = 13; d >= 0; d--) {
      const from = startToday - d * DAY;
      const list = evs.filter((e) => e.ts >= from && e.ts < from + DAY);
      days.push({ from, total: list.length, first: list.filter((e) => e.rank === 0).length, sample: list.some((e) => e.sample) });
    }
    const week = evs.filter((e) => e.ts >= now - 7 * DAY);
    const rate = (list, fn) => {
      const valid = list.filter((e) => fn(e) != null);
      return valid.length ? valid.filter((e) => fn(e)).length / valid.length : null;
    };
    return {
      phrases: phrases.length,
      taught,
      recordings,
      examples,
      utterances: evs.filter((e) => !e.sample).length,
      weekCount: week.length,
      firstGuessRate: rate(week, (e) => e.rank === 0),
      asrRate: rate(evs, (e) => e.asrCorrect),
      acousticRate: rate(evs, (e) => e.acousticCorrect),
      days,
      hasSample: evs.some((e) => e.sample),
    };
  }

  // ----- calibration (leave-one-out self-test) -----
  async recalibrate(lang, onProgress) {
    const c = await calibrate(this.templatesFor(lang), { onProgress });
    this.calib[lang] = c;
    await this.store.put('kv', { key: `calib:${lang}`, value: c });
    this.touch();
    return c;
  }

  // ----- demo profile -----
  async loadDemo() {
    for (const lang of Object.keys(DEMO_HEARD)) {
      await this.ensureStarter(lang);
      const rows = [];
      for (const [concept, heardList] of Object.entries(DEMO_HEARD[lang])) {
        const phraseId = `${lang}:${concept}`;
        if (!this.phrases.has(phraseId)) continue;
        const s = {
          id: `demo-s-${phraseId}`,
          phraseId,
          lang,
          feat: null,
          audio: null,
          heard: heardList.map((text) => ({ engine: 'demo', text })),
          source: 'demo',
          createdAt: Date.now(),
        };
        this.samples.set(s.id, s);
        rows.push(s);
      }
      await this.store.putMany('samples', rows);
      const ids = Object.keys(DEMO_HEARD[lang]).map((c) => `${lang}:${c}`);
      const events = demoHistory(lang, ids).filter((e) => !this.events.some((x) => x.id === e.id));
      this.events.push(...events);
      this.events.sort((a, b) => a.ts - b.ts);
      await this.store.putMany('events', events);
    }
    await this.saveSettings({ demo: true });
  }

  async removeDemo() {
    const sampleIds = [...this.samples.values()].filter((s) => s.source === 'demo').map((s) => s.id);
    for (const id of sampleIds) this.samples.delete(id);
    const eventIds = this.events.filter((e) => e.sample).map((e) => e.id);
    this.events = this.events.filter((e) => !e.sample);
    await this.store.deleteMany('samples', sampleIds);
    await this.store.deleteMany('events', eventIds);
    await this.saveSettings({ demo: false });
  }

  // ----- backup -----
  exportData() {
    return {
      app: 'apni-awaaz',
      format: 1,
      exportedAt: new Date().toISOString(),
      settings: this.settings,
      phrases: [...this.phrases.values()],
      vocab: this.vocab,
      samples: [...this.samples.values()].map((s) => ({ ...s, audio: null, feat: encodeFeat(s.feat) })),
      events: this.events.filter((e) => !e.sample).map((e) => ({ ...e, audio: null, feat: null })),
      calib: this.calib,
    };
  }

  async importData(data) {
    if (data?.app !== 'apni-awaaz' || !Array.isArray(data.phrases)) throw new Error('This is not an Apni Awaaz backup file.');
    await this.resetAll();
    const samples = (data.samples || []).map((s) => ({ ...s, feat: decodeFeat(s.feat) }));
    await this.store.putMany('phrases', data.phrases);
    await this.store.putMany('samples', samples);
    await this.store.putMany('events', data.events || []);
    await this.store.putMany('vocab', data.vocab || []);
    for (const [lang, c] of Object.entries(data.calib || {})) await this.store.put('kv', { key: `calib:${lang}`, value: c });
    await this.store.put('kv', { key: 'settings', value: { ...DEFAULT_SETTINGS, ...data.settings } });
    this.phrases.clear();
    this.samples.clear();
    this.calib = {};
    await this.load();
  }

  async resetAll() {
    for (const s of ['kv', 'phrases', 'samples', 'events', 'vocab']) await this.store.clear(s);
    await this.store.put('kv', { key: 'featVersion', value: FEATURE_VERSION });
    this.settings = { ...DEFAULT_SETTINGS };
    this.phrases = new Map();
    this.samples = new Map();
    this.events = [];
    this.vocab = [];
    this.calib = {};
    this.touch();
  }
}

export const profile = new Profile();
