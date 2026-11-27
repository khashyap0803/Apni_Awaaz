// Sarvam AI: Indian-language speech-to-text (saaras) and text-to-speech (bulbul).
// Docs: https://docs.sarvam.ai
import { ProviderError, providerMessage, readProviderJson, timeoutSignal } from './common.js';

const STT_URL = 'https://api.sarvam.ai/speech-to-text';
const TTS_URL = 'https://api.sarvam.ai/text-to-speech';

export async function sarvamTranscribe({ key, model, mode, audio, mime = 'audio/wav', languageCode, keyterms = [], timeoutMs = 20000 }) {
  const attempt = async (withExtras) => {
    const form = new FormData();
    form.append('file', new Blob([audio], { type: mime }), mime.includes('wav') ? 'speech.wav' : 'speech.webm');
    form.append('model', model);
    form.append('language_code', languageCode || 'unknown');
    if (withExtras) {
      if (mode) form.append('mode', mode);
      // keyterms bias recognition toward the user's own names, places and medicines.
      const terms = keyterms.filter(Boolean).slice(0, 50);
      if (terms.length) form.append('keyterms', JSON.stringify(terms));
    }
    const res = await fetch(STT_URL, {
      method: 'POST',
      headers: { 'api-subscription-key': key },
      body: form,
      signal: timeoutSignal(timeoutMs),
    });
    const data = await readProviderJson(res);
    if (!res.ok) throw new ProviderError('sarvam', res.status, providerMessage(data, res.status));
    return { text: String(data.transcript || '').trim(), language: data.language_code || null };
  };

  try {
    return await attempt(true);
  } catch (err) {
    // Older models reject `mode`/`keyterms`; retry with the minimal request.
    if (err instanceof ProviderError && (err.status === 400 || err.status === 422)) return attempt(false);
    throw err;
  }
}

export async function sarvamSpeak({ key, model, speaker, text, languageCode, pace = 1, timeoutMs = 20000 }) {
  const attempt = async (withSpeaker) => {
    const body = {
      text: text.slice(0, 1500),
      language_code: languageCode,
      model,
      pace: Math.min(2, Math.max(0.5, Number(pace) || 1)),
      speech_sample_rate: 22050,
      output_audio_codec: 'wav',
    };
    if (withSpeaker && speaker) body.speaker = speaker;
    const res = await fetch(TTS_URL, {
      method: 'POST',
      headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: timeoutSignal(timeoutMs),
    });
    const data = await readProviderJson(res);
    if (!res.ok) throw new ProviderError('sarvam', res.status, providerMessage(data, res.status));
    const first = Array.isArray(data.audios) ? data.audios[0] : null;
    if (!first) throw new ProviderError('sarvam', 502, 'No audio returned');
    return Buffer.from(first, 'base64');
  };

  try {
    return await attempt(true);
  } catch (err) {
    // A speaker name that does not exist for this model gives a 400: fall back to the default voice.
    if (err instanceof ProviderError && err.status === 400 && speaker) return attempt(false);
    throw err;
  }
}
