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

// Tries each model in order, so a retired model id never breaks the app.
export async function groqChatJson({ key, models, messages, timeoutMs = 20000 }) {
  let lastError = null;
  for (const model of models) {
    const body = {
      model,
      messages,
      temperature: 0.2,
      max_completion_tokens: 1200,
      response_format: { type: 'json_object' },
    };
    if (model.startsWith('openai/gpt-oss')) body.reasoning_effort = 'low';
    try {
      const res = await fetch(`${BASE}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: timeoutSignal(timeoutMs),
      });
      const data = await readProviderJson(res);
      if (!res.ok) throw new ProviderError('groq', res.status, providerMessage(data, res.status));
      const content = data.choices?.[0]?.message?.content || '';
      return { model, json: extractJson(content) };
    } catch (err) {
      if (isModelProblem(err)) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }
  throw lastError || new Error('No LLM model configured');
}
