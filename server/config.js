// All runtime configuration in one place. Every key is optional.

const list = (value, fallback) =>
  (value && value.trim() ? value : fallback).split(',').map((s) => s.trim()).filter(Boolean);

// Treat obvious placeholders ("your_key_here") as "not set".
function secret(env, name) {
  const v = (env[name] || '').trim();
  return /^(your|xxx|changeme|replace|<)/i.test(v) ? '' : v;
}

export function getConfig(env = process.env) {
  return {
    port: Number(env.PORT) || 8080,
    host: env.HOST || '0.0.0.0',
    sarvamKey: secret(env, 'SARVAM_API_KEY'),
    groqKey: secret(env, 'GROQ_API_KEY'),
    sarvamSttModel: env.SARVAM_STT_MODEL || 'saaras:v4',
    sarvamSttMode: env.SARVAM_STT_MODE ?? 'transcribe',
    sarvamTtsModel: env.SARVAM_TTS_MODEL || 'bulbul:v3',
    sarvamTtsSpeaker: env.SARVAM_TTS_SPEAKER || 'priya',
    groqSttModel: env.GROQ_STT_MODEL || 'whisper-large-v3',
    groqLlmModels: list(env.GROQ_LLM_MODELS, 'openai/gpt-oss-120b,openai/gpt-oss-20b'),
    rateLimitPerMin: Number(env.RATE_LIMIT_PER_MIN) || 60,
    // Cap for all visitors together, so a public link cannot drain the keys.
    globalRateLimitPerMin: Number(env.GLOBAL_RATE_LIMIT_PER_MIN) || 240,
    trustProxy: /^(1|true|yes)$/i.test(env.TRUST_PROXY || ''),
    // 'fallback' (default): Sarvam first, Whisper only if Sarvam fails.
    // 'both': run both on every utterance (two transcripts, twice the quota).
    transcribeMode: env.TRANSCRIBE_MODE === 'both' ? 'both' : 'fallback',
    maxAudioBytes: 6 * 1024 * 1024,
    providerTimeoutMs: Number(env.PROVIDER_TIMEOUT_MS) || 20000,
  };
}
