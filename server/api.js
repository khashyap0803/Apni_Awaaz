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

export function createApi(cfg) {
  const limiter = new RateLimiter({ perMinute: cfg.rateLimitPerMin });

  async function transcribe(req, res) {
    const body = await readJson(req, Math.ceil(cfg.maxAudioBytes * 1.4));
    const lang = serverLang(body.lang);
    if (typeof body.audio !== 'string' || !body.audio) throw new HttpError(400, 'audio (base64) is required');
    const audio = Buffer.from(body.audio, 'base64');
    if (audio.length < 1000) throw new HttpError(400, 'audio is too short');
    if (audio.length > cfg.maxAudioBytes) throw new HttpError(413, 'audio is too long');
    const mime = typeof body.mime === 'string' && /^audio\/[\w.+-]+$/.test(body.mime) ? body.mime : 'audio/wav';
    const terms = cleanTerms(body.terms);

    const jobs = [];
    if (cfg.sarvamKey) {
      jobs.push(
        timed('sarvam', () =>
          sarvamTranscribe({
            key: cfg.sarvamKey,
            model: cfg.sarvamSttModel,
            mode: cfg.sarvamSttMode,
            audio,
            mime,
            languageCode: lang?.sarvam || 'unknown',
            keyterms: terms,
            timeoutMs: cfg.providerTimeoutMs,
          })
        )
      );
    }
    if (cfg.groqKey) {
      jobs.push(
        timed('whisper', () =>
          groqTranscribe({
            key: cfg.groqKey,
            model: cfg.groqSttModel,
            audio,
            mime,
            language: lang?.whisper || undefined,
            prompt: terms.length ? terms.join(', ') : undefined,
            timeoutMs: cfg.providerTimeoutMs,
          })
        )
      );
    }
    if (!jobs.length) {
      return sendJson(res, 200, { configured: false, results: [], errors: [], message: 'Cloud speech key not set. Using on-device and browser engines.' });
    }
    const settled = await Promise.allSettled(jobs);
    const results = [];
    const errors = [];
    settled.forEach((s, i) => {
      if (s.status === 'fulfilled') results.push(s.value);
      else errors.push({ engine: i === 0 && cfg.sarvamKey ? 'sarvam' : 'whisper', error: String(s.reason?.message || s.reason).slice(0, 200) });
    });
    return sendJson(res, 200, { configured: true, results, errors });
  }

  async function interpret(req, res) {
    const body = await readJson(req, 512 * 1024);
    if (!cfg.groqKey) return sendJson(res, 200, { configured: false, message: 'LLM key not set (GROQ_API_KEY).' });
    const t0 = Date.now();
    const messages = buildInterpretMessages(body);
    const { model, json } = await groqChatJson({ key: cfg.groqKey, models: cfg.groqLlmModels, messages, timeoutMs: cfg.providerTimeoutMs });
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
    const audio = await sarvamSpeak({
      key: cfg.sarvamKey,
      model: cfg.sarvamTtsModel,
      speaker: cfg.sarvamTtsSpeaker,
      text,
      languageCode: lang.tts,
      pace: body.pace,
      timeoutMs: cfg.providerTimeoutMs,
    });
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': audio.length, 'Cache-Control': 'private, max-age=86400' });
    res.end(audio);
  }

  async function handle(req, res, url) {
    const route = `${req.method} ${url.pathname}`;
    try {
      if (route === 'GET /api/status') {
        return sendJson(res, 200, { ok: true, app: 'apni-awaaz', version: VERSION, engines: engineStatus(cfg) });
      }
      if (!limiter.take(clientIp(req))) throw new HttpError(429, 'Too many requests. Please slow down.');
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
      const status = err instanceof HttpError ? err.status : err?.status >= 400 && err?.status < 600 ? 502 : 500;
      if (status >= 500) console.error(`[api] ${route} failed:`, err?.message || err);
      if (!res.headersSent) sendJson(res, status, { error: String(err?.message || 'Server error').slice(0, 300) });
    }
  }

  return { handle };
}
