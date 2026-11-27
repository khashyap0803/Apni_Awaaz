// Language codes for each cloud provider. null = provider does not support it.
// sarvam: speech-to-text language_code; whisper: ISO-639-1; tts: Sarvam TTS.

export const SERVER_LANGS = {
  te: { name: 'Telugu', sarvam: 'te-IN', whisper: 'te', tts: 'te-IN' },
  hi: { name: 'Hindi', sarvam: 'hi-IN', whisper: 'hi', tts: 'hi-IN' },
  en: { name: 'English (India)', sarvam: 'en-IN', whisper: 'en', tts: 'en-IN' },
  ta: { name: 'Tamil', sarvam: 'ta-IN', whisper: 'ta', tts: 'ta-IN' },
  kn: { name: 'Kannada', sarvam: 'kn-IN', whisper: 'kn', tts: 'kn-IN' },
  ml: { name: 'Malayalam', sarvam: 'ml-IN', whisper: 'ml', tts: 'ml-IN' },
  bn: { name: 'Bengali', sarvam: 'bn-IN', whisper: 'bn', tts: 'bn-IN' },
  mr: { name: 'Marathi', sarvam: 'mr-IN', whisper: 'mr', tts: 'mr-IN' },
  gu: { name: 'Gujarati', sarvam: 'gu-IN', whisper: 'gu', tts: 'gu-IN' },
  pa: { name: 'Punjabi', sarvam: 'pa-IN', whisper: 'pa', tts: 'pa-IN' },
  od: { name: 'Odia', sarvam: 'od-IN', whisper: null, tts: 'od-IN' },
  as: { name: 'Assamese', sarvam: 'as-IN', whisper: 'as', tts: null },
  ur: { name: 'Urdu', sarvam: 'ur-IN', whisper: 'ur', tts: null },
};

export function serverLang(id) {
  return SERVER_LANGS[id] || null;
}
