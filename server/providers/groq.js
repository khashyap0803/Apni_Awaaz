// Groq: Whisper speech-to-text and an LLM for the "what did they mean" step.
// Docs: https://console.groq.com/docs
import { ProviderError, extractJson, providerMessage, readProviderJson, timeoutSignal } from './common.js';

const BASE = 'https://api.groq.com/openai/v1';

export async function groqTranscribe({ key, model, audio, mime = 'audio/wav', language, prompt, timeoutMs = 20000 }) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mime }), mime.includes('wav') ? 'speech.wav' : 'speech.webm');
  form.append('model', model);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  if (language) form.append('language', language);
  if (prompt) form.append('prompt', prompt.slice(0, 600));
  const res = await fetch(`${BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: timeoutSignal(timeoutMs),
  });
  const data = await readProviderJson(res);
  if (!res.ok) throw new ProviderError('groq', res.status, providerMessage(data, res.status));
  return { text: String(data.text || '').trim() };
}

function isModelProblem(err) {
  if (!(err instanceof ProviderError)) return false;
  if (err.status === 404) return true;
  return err.status === 400 && /model|decommission|not found|does not exist|not supported/i.test(err.message);
}

// JSON mode sometimes fails on Indian-language output ("Failed to generate JSON").
const isJsonModeFailure = (err) => err instanceof ProviderError && err.status === 400 && /failed to generate json/i.test(err.message);
// Each model has its own rate limit (free tier: 8,000 tokens per minute), so a
// busy model falls through to the next one instead of failing the request.
const isRateLimit = (err) => err instanceof ProviderError && err.status === 429;

async function chat({ key, model, messages, jsonMode, timeoutMs }) {
  const body = { model, messages, temperature: 0.2, max_completion_tokens: 1200 };
  if (jsonMode) body.response_format = { type: 'json_object' };
  if (model.startsWith('openai/gpt-oss')) body.reasoning_effort = 'low';
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: timeoutSignal(timeoutMs),
  });
  const data = await readProviderJson(res);
  if (!res.ok) throw new ProviderError('groq', res.status, providerMessage(data, res.status));
  return extractJson(data.choices?.[0]?.message?.content || '');
}

// Tries each model in order, so a retired or rate-limited model never breaks the app.
export async function groqChatJson({ key, models, messages, timeoutMs = 20000 }) {
  let lastError = null;
  for (const model of models) {
    try {
      return { model, json: await chat({ key, model, messages, jsonMode: true, timeoutMs }) };
    } catch (err) {
      if (isJsonModeFailure(err)) {
        // Same model, plain text: the prompt asks for JSON and extractJson() finds it.
        try {
          return { model, json: await chat({ key, model, messages, jsonMode: false, timeoutMs }) };
        } catch (err2) {
          lastError = err2;
          continue;
        }
      }
      if (isModelProblem(err) || isRateLimit(err)) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }
  throw lastError || new Error('No LLM model configured');
}
