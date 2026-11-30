// On-device speech features, written from scratch (no libraries):
// resampling, voice-activity trimming, FFT, mel filterbank and MFCC + deltas.
// Runs in the browser and in Node (used by the tests).

export const SR = 16000;

export const FEATURE_CONFIG = Object.freeze({
  sampleRate: SR,
  frameLen: 400, // 25 ms
  hop: 160, // 10 ms
  nfft: 512,
  nMels: 26,
  nCeps: 13,
  preEmphasis: 0.97,
  lifter: 22,
  fmin: 60,
  fmax: 7600,
  deltaWin: 2,
});

// ---------- Resampling ----------

function blackmanSinc(fc, taps) {
  const h = new Float64Array(taps);
  const M = taps - 1;
  let sum = 0;
  for (let n = 0; n < taps; n++) {
    const k = n - M / 2;
    const sinc = k === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * k) / (Math.PI * k);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * n) / M) + 0.08 * Math.cos((4 * Math.PI * n) / M);
    h[n] = sinc * w;
    sum += h[n];
  }
  for (let n = 0; n < taps; n++) h[n] /= sum;
  return h;
}

// Anti-aliased resampling: low-pass FIR evaluated only where output samples land.
export function resample(input, fromRate, toRate = SR) {
  if (fromRate === toRate) return Float32Array.from(input);
  const ratio = fromRate / toRate;
  const outLen = Math.max(0, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  const taps = 63;
  const half = (taps - 1) / 2;
  const h = ratio > 1 ? blackmanSinc((0.5 / ratio) * 0.92, taps) : null;
  const filtered = (j) => {
    if (!h) return j >= 0 && j < input.length ? input[j] : 0;
    let acc = 0;
    for (let n = 0; n < taps; n++) {
      const idx = j + half - n;
      if (idx >= 0 && idx < input.length) acc += h[n] * input[idx];
    }
    return acc;
  };
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const frac = pos - i0;
    const a = filtered(i0);
    out[i] = frac > 1e-6 ? a + (filtered(i0 + 1) - a) * frac : a;
  }
  return out;
}

// ---------- Signal analysis: levels, voice activity, quality ----------

export function rmsDb(block) {
  let e = 0;
  for (let i = 0; i < block.length; i++) e += block[i] * block[i];
  return 10 * Math.log10(e / Math.max(1, block.length) + 1e-12);
}

// Default for keeping only the phrase when the room makes other sounds (a tap,
// a door, someone talking a few seconds later): start from the loudest burst
// of sound, then add neighbours up to two seconds away that are close in
// time, nearly as loud, or long enough to be a word. Severe dysarthric speech
// pauses for more than a second between words ("abbaayiki ... phone cheyyi"),
// and a 1 s limit cut those phrases in half. Short quiet taps, and anything
// more than two seconds away, are dropped.
export const REGION = Object.freeze({ nearMs: 300, gapMs: 2000, withinDb: 15, wordMs: 150 });

// frames: per-frame dB; on(f): frame f is above the trim threshold.
// Returns [first, last] frame of the phrase, or null if nothing is on.
export function speechRegion(db, on, frameMs, { nearMs, gapMs, withinDb, wordMs = Infinity } = REGION) {
  const segs = [];
  let cur = null;
  for (let f = 0; f < db.length; f++) {
    if (!on(f)) continue;
    // Gaps of up to 30 ms are part of the same burst.
    if (cur && (f - cur.end) * frameMs <= 30) {
      cur.end = f;
      cur.peak = Math.max(cur.peak, db[f]);
      cur.energy += 10 ** (db[f] / 10);
    } else {
      cur = { start: f, end: f, peak: db[f], energy: 10 ** (db[f] / 10) };
      segs.push(cur);
    }
  }
  if (!segs.length) return null;
  const main = segs.reduce((a, b) => (b.energy > a.energy ? b : a));
  let first = main.start;
  let last = main.end;
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of segs) {
      if (g.start >= first && g.end <= last) continue;
      const gapF = g.start > last ? g.start - last : first - g.end;
      const ms = gapF * frameMs;
      const lengthMs = (g.end - g.start + 1) * frameMs;
      if (ms <= nearMs || (ms <= gapMs && (g.peak >= main.peak - withinDb || lengthMs >= wordMs))) {
        first = Math.min(first, g.start);
        last = Math.max(last, g.end);
        grew = true;
      }
    }
  }
  return [first, last];
}

// Finds where speech starts and ends, and measures noise, loudness and clipping.
export function analyzeSignal(x, sr = SR, region = REGION) {
  const win = Math.round(0.02 * sr);
  const hop = Math.round(0.01 * sr);
  const n = x.length < win ? 1 : 1 + Math.floor((x.length - win) / hop);
  const db = new Float32Array(n);
  let clipped = 0;
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) >= 0.98) clipped++;
  for (let f = 0; f < n; f++) {
    const o = f * hop;
    const end = Math.min(x.length, o + win);
    let e = 0;
    for (let i = o; i < end; i++) e += x[i] * x[i];
    db[f] = 10 * Math.log10(e / Math.max(1, end - o) + 1e-12);
  }
  const sorted = Array.from(db).sort((a, b) => a - b);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
  const noiseDb = pct(0.1);
  const peakDb = pct(0.97);
  const range = peakDb - noiseDb;
  // Two thresholds: a loose one to decide whether anyone spoke at all, and a
  // tight one to cut away breaths, lip noise and room sound around the words.
  // Tuned on the TORGO dysarthric speech database (see scripts/evaluate.mjs).
  let presence = Math.max(noiseDb + Math.max(6, range * 0.3), -62);
  let trim = Math.max(noiseDb + Math.max(6, range * 0.6), -62);
  // Loud but flat (a tightly cropped clip with no pauses): there is no quiet
  // part to measure noise from, so use an absolute level instead.
  if (range < 6 && peakDb > -35) presence = trim = -45;

  let first = -1;
  let last = -1;
  let speechFrames = 0;
  const above = new Uint8Array(n);
  for (let f = 0; f < n; f++) {
    // 3-frame median smooths out clicks.
    const a = db[Math.max(0, f - 1)];
    const b = db[f];
    const c = db[Math.min(n - 1, f + 1)];
    const med = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
    if (med > presence) speechFrames++;
    if (med > trim) {
      above[f] = 1;
      if (first < 0) first = f;
      last = f;
    }
  }
  // Keep the phrase, not every sound in the room around it.
  if (region && first >= 0) {
    const r = speechRegion(db, (f) => above[f] === 1, (hop * 1000) / sr, region);
    if (r) [first, last] = r;
  }
  let start = 0;
  let end = x.length;
  if (first >= 0) {
    start = Math.max(0, first * hop - Math.round(0.12 * sr));
    end = Math.min(x.length, last * hop + win + Math.round(0.15 * sr));
  }
  return {
    noiseDb,
    peakDb,
    snrDb: peakDb - noiseDb,
    speechMs: (speechFrames * hop * 1000) / sr,
    clippedRatio: clipped / Math.max(1, x.length),
    start,
    end,
    keptMs: ((end - start) * 1000) / sr,
    durationMs: (x.length * 1000) / sr,
    trimDb: trim,
  };
}

// Shortens every pause inside a phrase to at most maxPauseMs. People with
// dysarthria pause for very different lengths on different attempts (a real
// microphone test had a 1.2 s pause in the middle of "nenu ... baagunnaanu"
// that the taught recordings did not have, and the match failed). The words
// identify the phrase; how long the person paused does not.
export function squeezePauses(x, sr, thresholdDb, maxPauseMs = 150) {
  const hop = Math.round(0.01 * sr);
  const n = Math.floor(x.length / hop);
  const keepRun = Math.round(maxPauseMs / 10);
  const quiet = new Uint8Array(n);
  for (let f = 0; f < n; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += x[i] * x[i];
    quiet[f] = 10 * Math.log10(e / hop + 1e-12) < thresholdDb ? 1 : 0;
  }
  const keep = new Uint8Array(n).fill(1);
  let cut = 0;
  for (let f = 0; f < n; ) {
    if (!quiet[f]) {
      f++;
      continue;
    }
    let g = f;
    while (g < n && quiet[g]) g++;
    // Only pauses between sounds; the edges were already trimmed.
    if (f > 0 && g < n && g - f > keepRun) {
      const drop = g - f - keepRun;
      const from = f + Math.floor(keepRun / 2);
      for (let k = from; k < from + drop; k++) keep[k] = 0;
      cut += drop;
    }
    f = g;
  }
  if (!cut) return x;
  const out = new Float32Array(x.length - cut * hop);
  let o = 0;
  for (let f = 0; f < n; f++) {
    if (!keep[f]) continue;
    out.set(x.subarray(f * hop, (f + 1) * hop), o);
    o += hop;
  }
  out.set(x.subarray(n * hop), o);
  return out;
}

export const MAX_PAUSE_MS = 150;

// Bump whenever feature extraction changes: saved recordings are then
// re-measured from their audio (profile.js), so old and new features never mix.
export const FEATURE_VERSION = 3;

// Quiet but usable: accepted, with a gentle hint to speak up or come closer.
export function isQuiet(a) {
  return a.peakDb < -42;
}

// A phrase should take seconds, not minutes, even when spoken slowly.
export const MAX_PHRASE_MS = 12000;

// 'ok' | 'silence' | 'long' | 'loud' | 'noisy' | 'quiet'
// Short words ("sip", "up") have only ~100 ms of loud sound, and real phone
// recordings often clip a little, so both limits are deliberately lenient.
export function qualityCheck(a) {
  // Low dynamic range alone is not silence: a tightly cropped clip of loud
  // speech has almost no quiet part to measure noise from.
  if (a.speechMs < 80 || a.peakDb < -65 || (a.snrDb < 6 && a.peakDb < -35)) return 'silence';
  if (a.keptMs > MAX_PHRASE_MS) return 'long';
  if (a.clippedRatio > 0.08) return 'loud';
  if (a.snrDb < 10 && a.noiseDb > -42) return 'noisy';
  // Faint and barely above the room: mostly room sound, not a usable template.
  // (Real dysarthric recordings in TORGO: median 35 dB above the noise, none of
  // them both this faint and this close to it.)
  if (a.snrDb < 12 && a.peakDb < -42) return 'quiet';
  return 'ok';
}

// ---------- FFT ----------

const fftCache = new Map();
function fftTables(n) {
  let t = fftCache.get(n);
  if (t) return t;
  const levels = Math.log2(n);
  if (!Number.isInteger(levels)) throw new Error('FFT size must be a power of two');
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < levels; b++) r |= ((i >>> b) & 1) << (levels - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }
  t = { rev, cos, sin };
  fftCache.set(n, t);
  return t;
}

// In-place iterative radix-2 Cooley-Tukey FFT.
export function fft(re, im) {
  const n = re.length;
  const { rev, cos, sin } = fftTables(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >>> 1;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step];
        const wi = -sin[k * step];
        const a = start + k;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

// ---------- Mel filterbank + DCT ----------

const hzToMel = (f) => 2595 * Math.log10(1 + f / 700);
const melToHz = (m) => 700 * (10 ** (m / 2595) - 1);

export function melFilterbank(nMels, nfft, sr, fmin, fmax) {
  const nBins = nfft / 2 + 1;
  const mMin = hzToMel(fmin);
  const mMax = hzToMel(fmax);
  const bins = [];
  for (let i = 0; i < nMels + 2; i++) bins.push((melToHz(mMin + ((mMax - mMin) * i) / (nMels + 1)) * nfft) / sr);
  const filters = [];
  for (let m = 1; m <= nMels; m++) {
    const l = bins[m - 1];
    const c = bins[m];
    const r = bins[m + 1];
    const start = Math.max(0, Math.floor(l));
    const end = Math.min(nBins - 1, Math.ceil(r));
    const w = new Float64Array(end - start + 1);
    for (let k = start; k <= end; k++) {
      let v = 0;
      if (k > l && k <= c) v = (k - l) / (c - l);
      else if (k > c && k < r) v = (r - k) / (r - c);
      w[k - start] = Math.max(0, v);
    }
    filters.push({ start, w });
  }
  return filters;
}

function dctMatrix(nCeps, nMels) {
  const M = new Float64Array(nCeps * nMels);
  for (let i = 0; i < nCeps; i++) {
    const s = i === 0 ? Math.sqrt(1 / nMels) : Math.sqrt(2 / nMels);
    for (let j = 0; j < nMels; j++) M[i * nMels + j] = s * Math.cos((Math.PI * i * (j + 0.5)) / nMels);
  }
  return M;
}

const setupCache = new Map();
function setup(cfg) {
  const key = JSON.stringify(cfg);
  let s = setupCache.get(key);
  if (s) return s;
  const window = new Float64Array(cfg.frameLen);
  for (let i = 0; i < cfg.frameLen; i++) window[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (cfg.frameLen - 1));
  const lift = new Float64Array(cfg.nCeps);
  for (let i = 0; i < cfg.nCeps; i++) lift[i] = 1 + (cfg.lifter / 2) * Math.sin((Math.PI * i) / cfg.lifter);
  s = {
    window,
    lift,
    filters: melFilterbank(cfg.nMels, cfg.nfft, cfg.sampleRate, cfg.fmin, Math.min(cfg.fmax, cfg.sampleRate / 2)),
    dct: dctMatrix(cfg.nCeps, cfg.nMels),
  };
  setupCache.set(key, s);
  return s;
}

// ---------- MFCC ----------

function appendDeltas(base, T, D, N) {
  const out = new Float32Array(T * D * 2);
  let denom = 0;
  for (let n = 1; n <= N; n++) denom += 2 * n * n;
  for (let t = 0; t < T; t++) {
    for (let d = 0; d < D; d++) {
      out[t * 2 * D + d] = base[t * D + d];
      let acc = 0;
      for (let n = 1; n <= N; n++) {
        const tp = Math.min(T - 1, t + n);
        const tm = Math.max(0, t - n);
        acc += n * (base[tp * D + d] - base[tm * D + d]);
      }
      out[t * 2 * D + D + d] = acc / denom;
    }
  }
  return out;
}

// Per-utterance mean and variance normalisation: removes the microphone and room "colour".
export function cmvn(data, T, D) {
  for (let d = 0; d < D; d++) {
    let mean = 0;
    for (let t = 0; t < T; t++) mean += data[t * D + d];
    mean /= T;
    let v = 0;
    for (let t = 0; t < T; t++) {
      const x = data[t * D + d] - mean;
      v += x * x;
    }
    const sd = Math.max(Math.sqrt(v / T), 1e-2);
    for (let t = 0; t < T; t++) data[t * D + d] = (data[t * D + d] - mean) / sd;
  }
  return data;
}

// Returns { data: Float32Array(frames * dims), frames, dims } with 13 cepstra + 13 deltas.
export function mfcc(samples, cfg = FEATURE_CONFIG) {
  const { frameLen, hop, nfft, nCeps, nMels, preEmphasis } = cfg;
  const s = setup(cfg);
  const len = samples.length;
  const frames = len < frameLen ? 1 : 1 + Math.floor((len - frameLen) / hop);
  const base = new Float32Array(frames * nCeps);
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  const mel = new Float64Array(nMels);
  for (let f = 0; f < frames; f++) {
    const off = f * hop;
    re.fill(0);
    im.fill(0);
    let energy = 0;
    for (let i = 0; i < frameLen; i++) {
      const idx = off + i;
      const x = idx < len ? samples[idx] - (idx > 0 ? preEmphasis * samples[idx - 1] : 0) : 0;
      energy += x * x;
      re[i] = x * s.window[i];
    }
    fft(re, im);
    for (let m = 0; m < nMels; m++) {
      const { start, w } = s.filters[m];
      let acc = 0;
      for (let k = 0; k < w.length; k++) {
        const b = start + k;
        acc += w[k] * (re[b] * re[b] + im[b] * im[b]);
      }
      mel[m] = Math.log(acc / nfft + 1e-10);
    }
    for (let c = 0; c < nCeps; c++) {
      let acc = 0;
      for (let m = 0; m < nMels; m++) acc += s.dct[c * nMels + m] * mel[m];
      base[f * nCeps + c] = acc * s.lift[c];
    }
    base[f * nCeps] = Math.log(energy + 1e-10); // c0 -> log energy
  }
  const data = appendDeltas(base, frames, nCeps, cfg.deltaWin);
  cmvn(data, frames, nCeps * 2);
  return { data, frames, dims: nCeps * 2 };
}

// Averages k consecutive frames (10 ms -> 20 ms) to make matching 4x faster.
export function poolFrames(feat, k = 2) {
  if (k <= 1 || feat.frames < k * 2) return feat;
  const T = Math.floor(feat.frames / k);
  const D = feat.dims;
  const out = new Float32Array(T * D);
  for (let t = 0; t < T; t++) {
    for (let j = 0; j < k; j++) {
      const src = (t * k + j) * D;
      for (let d = 0; d < D; d++) out[t * D + d] += feat.data[src + d] / k;
    }
  }
  return { data: out, frames: T, dims: D };
}

// Full pipeline used everywhere: trim silence, shorten long pauses inside the
// phrase, then features ready for matching. `trimmed` keeps the real timing
// (it is what is saved and sent to speech-to-text).
export function extractFeatures(samples, sr = SR, region = REGION, maxPauseMs = MAX_PAUSE_MS) {
  const analysis = analyzeSignal(samples, sr, region);
  const trimmed = samples.subarray(analysis.start, analysis.end);
  const forMatching = maxPauseMs ? squeezePauses(trimmed, sr, analysis.trimDb, maxPauseMs) : trimmed;
  const feat = poolFrames(mfcc(forMatching), 2);
  return { feat, analysis, trimmed };
}
