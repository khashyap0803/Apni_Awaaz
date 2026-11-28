// Turns any audio file the browser can play (WAV, MP3, M4A, OGG/Opus such as
// WhatsApp voice notes) into 16 kHz mono samples for the voice engine.
import { SR } from './dsp.js';

const MAX_SECONDS = 30;

export async function decodeAudioFile(file) {
  if (!file) throw new Error('No file chosen.');
  if (file.size > 25 * 1024 * 1024) throw new Error('That file is too big. Please use a recording under 25 MB.');
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) throw new Error('This browser cannot read audio files.');
  const data = await file.arrayBuffer();
  // An offline context at 16 kHz makes the browser resample while decoding.
  const ctx = new Offline(1, SR, SR);
  let buffer;
  try {
    buffer = await ctx.decodeAudioData(data);
  } catch {
    throw new Error(`Could not read "${file.name}". Try a WAV, MP3, M4A or OGG recording.`);
  }
  const length = Math.min(buffer.length, MAX_SECONDS * buffer.sampleRate);
  const out = new Float32Array(length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) out[i] += ch[i] / buffer.numberOfChannels;
  }
  return out;
}

export const AUDIO_ACCEPT = 'audio/*,.wav,.mp3,.m4a,.ogg,.opus,.aac,.webm';
