// JSON API. Every cloud feature is optional: without keys the routes answer
// { configured: false } and the app keeps working on-device.
import { HttpError, clientIp, readJson, sendJson } from './http.js';
import { RateLimiter } from './ratelimit.js';
import { serverLang } from './langs.js';
import { sarvamSpeak, sarvamTranscribe } from './providers/sarvam.js';
import { groqChatJson, groqTranscribe } from './providers/groq.js';
import { buildInterpretMessages, knownPhraseIds, sanitizeInterpretation } from './interpret.js';

export const VERSION = '1.0.0';

function engineStatus(cfg) {
  const missing = (name) => `${name} not set`;
  return {
    onDevice: { ready: true, label: 'On-device sound matcher (MFCC + DTW)', message: null },
    sarvamStt: { ready: !!cfg.sarvamKey, label: 'Sarvam speech-to-text', model: cfg.sarvamSttModel, message: cfg.sarvamKey ? null : missing('SARVAM_API_KEY') },
    whisperStt: { ready: !!cfg.groqKey, label: 'Whisper speech-to-text (Groq)', model: cfg.groqSttModel, message: cfg.groqKey ? null : missing('GROQ_API_KEY') },
    llm: { ready: !!cfg.groqKey, label: 'LLM understanding (Groq)', model: cfg.groqLlmModels[0], message: cfg.groqKey ? null : missing('GROQ_API_KEY') },
    cloudTts: { ready: !!cfg.sarvamKey, label: 'Sarvam text-to-speech', model: cfg.sarvamTtsModel, message: cfg.sarvamKey ? null : missing('SARVAM_API_KEY') },
  };
}

const timed = async (engine, fn) => {
  const t0 = Date.now();
  const out = await fn();
  return { engine, ...out, ms: Date.now() - t0 };
};

const cleanTerms = (terms) =>
  (Array.isArray(terms) ? terms : [])
    .map((t) => (typeof t === 'string' ? t.trim().slice(0, 40) : ''))
    .filter(Boolean)
    .slice(0, 50);

// What the browser is told when a provider fails: short and generic. Raw
// provider errors can contain account details, so they stay in the server log.
export function publicError(err) {
  if (err?.status === 429) return 'busy (rate limit), try again shortly';
  if (err?.status === 401 || err?.status === 403) return 'key rejected';
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return 'timed out';
  return 'unavailable';
}

const COOLDOWN_MS = 20000;

export function createApi(cfg) {
  const limiter = new RateLimiter({ perMinute: cfg.rateLimitPerMin });
  const globalLimiter = new RateLimiter({ perMinute: cfg.globalRateLimitPerMin || 240 });
  // After a rate limit, skip that provider for a while instead of failing every request.
  const cooldown = new Map();
  const coolingDown = (name) => (cooldown.get(name) || 0) > Date.now();
  const noteFailure = (name, err) => {
    if (err?.status === 429) cooldown.set(name, Date.now() + COOLDOWN_MS);
    console.warn(`[api] ${name} failed: ${String(err?.message || err).slice(0, 300)}`);
  };

  async function transcribe(req, res) {
    const body = await readJson(req, Math.ceil(cfg.maxAudioBytes * 1.4));
    const lang = serverLang(body.lang);
    if (typeof body.audio !== 'string' || !body.audio) throw new HttpError(400, 'audio (base64) is required');
    const audio = Buffer.from(body.audio, 'base64');
    if (audio.length < 1000) throw new HttpError(400, 'audio is too short');
    if (audio.length > cfg.maxAudioBytes) throw new HttpError(413, 'audio is too long');
    const mime = typeof body.mime === 'string' && /^audio\/[\w.+-]+$/.test(body.mime) ? body.mime : 'audio/wav';
    const terms = cleanTerms(body.terms);

    const engines = [];
    if (cfg.sarvamKey) {
      engines.push([
        'sarvam',
        () =>
          sarvamTranscribe({
            key: cfg.sarvamKey,
            model: cfg.sarvamSttModel,
            mode: cfg.sarvamSttMode,
            audio,
            mime,
            languageCode: lang?.sarvam || 'unknown',
            keyterms: terms,
            timeoutMs: cfg.providerTimeoutMs,
          }),
      ]);
    }
    if (cfg.groqKey) {
      engines.push([
        'whisper',
        () =>
          groqTranscribe({
            key: cfg.groqKey,
            model: cfg.groqSttModel,
            audio,
            mime,
            language: lang?.whisper || undefined,
            prompt: terms.length ? terms.join(', ') : undefined,
            timeoutMs: cfg.providerTimeoutMs,
          }),
      ]);
    }
    if (!engines.length) {
      return sendJson(res, 200, { configured: false, results: [], errors: [], message: 'Cloud speech key not set. Using on-device and browser engines.' });
    }
    const results = [];
    const errors = [];
    const attempt = async ([name, run]) => {
      if (coolingDown(name)) {
        errors.push({ engine: name, error: 'busy (rate limit), try again shortly' });
        return false;
      }
      try {
        const r = await timed(name, run);
        if (r.text) {
          results.push(r);
          return true;
        }
        errors.push({ engine: name, error: 'heard nothing' });
      } catch (err) {
        noteFailure(name, err);
        errors.push({ engine: name, error: publicError(err) });
      }
      return false;
    };
    // Default: Sarvam first (best for Indian languages), Whisper only as a
    // fallback. This keeps Groq's free-tier quota for the LLM step.
    if (cfg.transcribeMode === 'both') await Promise.all(engines.map(attempt));
    else for (const e of engines) if (await attempt(e)) break;
    return sendJson(res, 200, { configured: true, results, errors });
  }

  async function interpret(req, res) {
    const body = await readJson(req, 512 * 1024);
    if (!cfg.groqKey) return sendJson(res, 200, { configured: false, message: 'LLM key not set (GROQ_API_KEY).' });
    if (coolingDown('llm')) throw new HttpError(503, 'busy (rate limit), try again shortly');
    const has = (k) => Array.isArray(body[k]) && body[k].length > 0;
    if (!has('transcripts') && !has('candidates')) throw new HttpError(400, 'transcripts or candidates are required');
    const t0 = Date.now();
    const messages = buildInterpretMessages(body);
    let out;
    try {
      out = await groqChatJson({ key: cfg.groqKey, models: cfg.groqLlmModels, messages, timeoutMs: cfg.providerTimeoutMs });
    } catch (err) {
      noteFailure('llm', err);
      throw err;
    }
    const { model, json } = out;
    const result = sanitizeInterpretation(json, knownPhraseIds(body));
    return sendJson(res, 200, { configured: true, result, model, ms: Date.now() - t0 });
  }

  async function tts(req, res) {
    const body = await readJson(req, 64 * 1024);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) throw new HttpError(400, 'text is required');
    const lang = serverLang(body.lang);
    if (!cfg.sarvamKey) return sendJson(res, 200, { configured: false, message: 'Text-to-speech key not set (SARVAM_API_KEY).' });
    if (!lang?.tts) return sendJson(res, 200, { configured: false, message: 'Cloud voice not available for this language.' });
    if (coolingDown('tts')) throw new HttpError(503, 'busy (rate limit), try again shortly');
    let audio;
    try {
      audio = await sarvamSpeak({
        key: cfg.sarvamKey,
        model: cfg.sarvamTtsModel,
        speaker: cfg.sarvamTtsSpeaker,
        text,
        languageCode: lang.tts,
        pace: body.pace,
        timeoutMs: cfg.providerTimeoutMs,
      });
    } catch (err) {
      noteFailure('tts', err);
      throw err;
    }
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': audio.length, 'Cache-Control': 'private, max-age=86400' });
    res.end(audio);
  }

  async function handle(req, res, url) {
    const route = `${req.method} ${url.pathname}`;
    try {
      if (route === 'GET /api/status') {
        return sendJson(res, 200, { ok: true, app: 'apni-awaaz', version: VERSION, engines: engineStatus(cfg) });
      }
      if (!limiter.take(clientIp(req, cfg.trustProxy))) throw new HttpError(429, 'Too many requests. Please slow down.');
      if (!globalLimiter.take('all')) throw new HttpError(429, 'The server is busy. Please try again in a minute.');
      switch (route) {
        case 'POST /api/transcribe':
          return await transcribe(req, res);
        case 'POST /api/interpret':
          return await interpret(req, res);
        case 'POST /api/tts':
          return await tts(req, res);
        default:
          throw new HttpError(404, 'Not found');
      }
    } catch (err) {
      if (err instanceof HttpError) {
        if (!res.headersSent) sendJson(res, err.status, { error: err.message });
        return;
      }
      // Provider or internal failure: full detail in the server log only.
      console.error(`[api] ${route} failed:`, String(err?.message || err).slice(0, 300));
      if (!res.headersSent) sendJson(res, err?.status === 429 ? 503 : 502, { error: publicError(err) });
    }
  }

  return { handle };
}
