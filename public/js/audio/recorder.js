// Microphone capture with live level and voice-activity detection. Recording
// stops by itself after a pause, but waits patiently: atypical speech often
// has long gaps between words.
import { resample, rmsDb, SR } from './dsp.js';

const IDLE_RELEASE_MS = 20000;

export class MicError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class MicRecorder {
  constructor() {
    this.stream = null;
    this.ctx = null;
    this.workletReady = false;
    this.state = 'idle';
    // The browser's voice filters (noise suppression, auto gain, echo
    // cancellation) are tuned for typical speech. On slurred, breathy speech in
    // a noisy room they change the sound differently on every attempt, and
    // auto gain lifts room sounds in the pauses. Tested through a real
    // microphone: off made two takes of a phrase match far more often.
    this.browserFilters = false;
    // A microphone the person chose in Settings (a plug-in or headset mic).
    // Without it, Chrome keeps using whichever mic was picked at the
    // permission prompt, even after the person plugs in a better one.
    this.deviceId = null;
  }

  setDevice(id) {
    if ((this.deviceId || null) === (id || null)) return;
    this.deviceId = id || null;
    this.release();
  }

  // Microphones the browser can see; labels appear once permission is given.
  static async inputs() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications');
  }

  setBrowserFilters(on) {
    if (this.browserFilters === !!on) return;
    this.browserFilters = !!on;
    this.release(); // the next recording reopens the microphone with the new setting
  }

  static supported() {
    return !!(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));
  }

  async open() {
    if (!window.isSecureContext) throw new MicError('insecure', 'The microphone needs https or http://localhost.');
    if (!MicRecorder.supported()) throw new MicError('unsupported', 'This browser cannot record audio.');
    if (!this.stream || this.stream.getAudioTracks().every((t) => t.readyState === 'ended')) {
      try {
        const f = this.browserFilters;
        const audio = { channelCount: 1, echoCancellation: f, noiseSuppression: f, autoGainControl: f };
        try {
          this.stream = await navigator.mediaDevices.getUserMedia({ audio: this.deviceId ? { ...audio, deviceId: { exact: this.deviceId } } : audio });
        } catch (err) {
          // The chosen microphone was unplugged: use the default one instead.
          if (!this.deviceId || !['OverconstrainedError', 'NotFoundError', 'NotReadableError'].includes(err?.name)) throw err;
          this.stream = await navigator.mediaDevices.getUserMedia({ audio });
        }
      } catch (err) {
        if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') throw new MicError('denied', 'Microphone permission was denied.');
        if (err?.name === 'NotFoundError') throw new MicError('nomic', 'No microphone was found.');
        throw new MicError('failed', err?.message || 'Could not open the microphone.');
      }
    }
    if (!this.ctx || this.ctx.state === 'closed') {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();
      this.workletReady = false;
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (!this.workletReady && this.ctx.audioWorklet) {
      try {
        await this.ctx.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));
        this.workletReady = true;
      } catch (err) {
        console.warn('AudioWorklet unavailable, using ScriptProcessor', err);
      }
    }
  }

  // Resolves with { samples (16 kHz Float32Array), sampleRate, reason, durationMs } or null if cancelled.
  // onStart fires once the microphone is really capturing (opening it can take
  // a moment the first time), so "listening" is never shown too early.
  async record({ silenceMs = 2500, maxMs = 15000, noSpeechMs = 8000, onLevel, onSpeechStart, onStart } = {}) {
    if (this.state === 'recording') this.cancel();
    clearTimeout(this.idleTimer);
    await this.open();
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const chunks = [];
    let total = 0;
    let noiseDb = null;
    let speechRun = 0;
    let speechStarted = false;
    let lastSpeechMs = 0;

    this.state = 'recording';
    const source = ctx.createMediaStreamSource(this.stream);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    mute.connect(ctx.destination);

    return new Promise((resolve) => {
      let node;
      const finish = (reason) => {
        if (this.state !== 'recording') return;
        this.state = 'idle';
        try {
          source.disconnect();
          node.disconnect();
          mute.disconnect();
        } catch {}
        this.finish = null;
        // Close the microphone when it is not in use, so the phone's
        // "recording" indicator turns off. Reopening takes a fraction of a second.
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => this.release(), IDLE_RELEASE_MS);
        if (reason === 'cancel') return resolve(null);
        const raw = new Float32Array(total);
        let o = 0;
        for (const c of chunks) {
          raw.set(c, o);
          o += c.length;
        }
        resolve({ samples: resample(raw, rate, SR), sampleRate: SR, reason, durationMs: (total / rate) * 1000, speechStarted });
      };
      this.finish = finish;

      const onBlock = (block) => {
        if (this.state !== 'recording') return;
        chunks.push(block);
        total += block.length;
        const elapsed = (total / rate) * 1000;
        const blockMs = (block.length / rate) * 1000;
        const db = rmsDb(block);
        // Track the noise floor: follow it down fast, up slowly.
        noiseDb = noiseDb == null ? db : db < noiseDb ? db : noiseDb + 0.04;
        // Relative to the room, down to very quiet voices (Parkinson's speech is
        // often soft, and the browser's auto gain is off): a fixed -55 dB floor
        // cut quiet phrases short.
        const isSpeech = db > Math.max(noiseDb + 8, -70);
        onLevel?.(Math.max(0, Math.min(1, (db + 60) / 50)), isSpeech);
        if (isSpeech) {
          speechRun += blockMs;
          lastSpeechMs = elapsed;
          if (!speechStarted && speechRun >= 120) {
            speechStarted = true;
            onSpeechStart?.();
          }
        } else speechRun = 0;
        if (speechStarted && elapsed - lastSpeechMs > silenceMs) finish('pause');
        else if (!speechStarted && elapsed > noSpeechMs) finish('nospeech');
        else if (elapsed > maxMs) finish('max');
      };

      if (this.workletReady) {
        node = new AudioWorkletNode(ctx, 'apni-capture');
        node.port.onmessage = (e) => onBlock(e.data);
      } else {
        node = ctx.createScriptProcessor(2048, 1, 1);
        node.onaudioprocess = (e) => onBlock(new Float32Array(e.inputBuffer.getChannelData(0)));
      }
      source.connect(node);
      node.connect(mute);
      onStart?.();
    });
  }

  stop() {
    this.finish?.('manual');
  }

  cancel() {
    this.finish?.('cancel');
  }

  release() {
    clearTimeout(this.idleTimer);
    if (this.state === 'recording') return; // never cut off a recording in progress
    this.cancel();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.workletReady = false;
  }
}

export const recorder = new MicRecorder();
