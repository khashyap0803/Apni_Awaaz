// Imitates dysarthric speech from clear speech, so the app can be tried and
// demonstrated by people who speak clearly. Not a clinical model: it adds the
// features listeners notice most in dysarthria (Duffy, "Motor Speech
// Disorders"):
//   - slow, irregular rate with stretched sounds   (time-varying WSOLA stretch)
//   - long pauses between words                     (pause insertion)
//   - imprecise, "mushy" consonants                 (low-pass)
//   - hypernasal resonance                          (nasal boost + oral notch)
//   - unsteady, tremulous pitch                     (modulated delay)
//   - breathy, harsh voice                          (envelope-shaped noise, soft clipping)
//   - unsteady loudness that fades with fatigue     (slow gain changes)
// A person with dysarthria tends to break and stretch the same phrase in the
// same places every time, and that consistency is what Apni Awaaz learns. So
// the random choices come in two parts: a "habit" seed fixed per person and
// phrase (where the pauses and slow parts fall), and a "take" seed for the
// smaller differences between two attempts.

export const SEVERITY = {
  mild: { stretch: 1.25, stretchVar: 0.15, pauseProb: 0.4, pause: [0.1, 0.3], tremor: 0.015, lowpass: 3000, nasal: 3, breath: 0.06, loudVar: 0.2, fatigue: 0.15, harsh: 1.2 },
  moderate: { stretch: 1.5, stretchVar: 0.25, pauseProb: 0.65, pause: [0.15, 0.45], tremor: 0.025, lowpass: 2200, nasal: 5, breath: 0.12, loudVar: 0.3, fatigue: 0.25, harsh: 1.6 },
  severe: { stretch: 1.75, stretchVar: 0.35, pauseProb: 0.85, pause: [0.25, 0.65], tremor: 0.04, lowpass: 1700, nasal: 7, breath: 0.18, loudVar: 0.42, fatigue: 0.35, harsh: 2.2 },
};

export function rng(seed) {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// Smooth random curve in [-1, 1]: random points at `rateHz`, cosine-interpolated.
export function smoothNoise(n, sr, rateHz, rand) {
  const out = new Float32Array(n);
  const step = sr / rateHz;
  const pts = Array.from({ length: Math.ceil(n / step) + 2 }, () => rand() * 2 - 1);
  for (let i = 0; i < n; i++) {
    const p = i / step;
    const k = Math.floor(p);
    const f = (1 - Math.cos(Math.PI * (p - k))) / 2;
    out[i] = pts[k] * (1 - f) + pts[k + 1] * f;
  }
  return out;
}

// RBJ biquad filters.
function biquad(type, f0, sr, { q = Math.SQRT1_2, gainDb = 0 } = {}) {
  const w = (2 * Math.PI * f0) / sr;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const A = 10 ** (gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass') {
    b0 = (1 - cos) / 2;
    b1 = 1 - cos;
    b2 = (1 - cos) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else if (type === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  } else {
    // peaking EQ
    b0 = 1 + alpha * A;
    b1 = -2 * cos;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cos;
    a2 = 1 - alpha / A;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function filter(x, c) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = c.b0 * x[i] + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

function frameDb(x, sr, ms = 10) {
  const hop = Math.round((sr * ms) / 1000);
  const n = Math.floor(x.length / hop);
  const db = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += x[i] * x[i];
    db[f] = 10 * Math.log10(e / hop + 1e-12);
  }
  return { db, hop };
}

// Lengthens the gaps between words (and adds hesitations inside long words).
export function insertPauses(x, sr, rand, { prob, range, jitter = () => 1 }) {
  const { db, hop } = frameDb(x, sr);
  const peak = Math.max(...db);
  const quiet = (f) => db[f] < peak - 28;
  let first = 0;
  while (first < db.length && quiet(first)) first++;
  let last = db.length - 1;
  while (last > first && quiet(last)) last--;
  const cuts = [];
  for (let f = first; f <= last; f++) {
    if (!quiet(f)) continue;
    let g = f;
    while (g <= last && quiet(g)) g++;
    if (g - f >= 4 && rand() < prob) cuts.push(Math.round(((f + g) / 2) * hop));
    f = g;
  }
  if (!cuts.length) return x;
  const extra = cuts.map(() => Math.round((range[0] + rand() * (range[1] - range[0])) * jitter() * sr));
  const out = new Float32Array(x.length + extra.reduce((a, b) => a + b, 0));
  let src = 0;
  let dst = 0;
  cuts.forEach((at, k) => {
    out.set(x.subarray(src, at), dst);
    dst += at - src;
    src = at;
    dst += extra[k]; // silence (noise is added later)
  });
  out.set(x.subarray(src), dst);
  return out;
}

// WSOLA time stretch with a time-varying factor (>1 = slower), pitch unchanged.
export function stretch(x, sr, factorAt) {
  const N = Math.round(0.03 * sr);
  const hopOut = Math.floor(N / 2);
  const tol = Math.round(0.01 * sr);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const est = Math.ceil(x.length * 2.5) + N;
  const out = new Float32Array(est);
  const norm = new Float32Array(est);
  let inPos = 0;
  let prevIn = 0;
  let outPos = 0;
  while (inPos + N + tol < x.length && outPos + N < est) {
    // Choose the input frame that continues the previous one most smoothly.
    let best = 0;
    const natural = prevIn + hopOut;
    if (outPos > 0 && natural + N <= x.length) {
      let bestCorr = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const p = inPos + d;
        if (p < 0 || p + N > x.length) continue;
        let c = 0;
        for (let i = 0; i < N; i += 4) c += x[p + i] * x[natural + i];
        if (c > bestCorr) {
          bestCorr = c;
          best = d;
        }
      }
    }
    const p = Math.max(0, inPos + best);
    for (let i = 0; i < N; i++) {
      out[outPos + i] += x[p + i] * win[i];
      norm[outPos + i] += win[i];
    }
    prevIn = p;
    outPos += hopOut;
    inPos += hopOut / Math.max(0.5, factorAt(inPos / x.length));
    inPos = Math.round(inPos);
  }
  const len = outPos + N;
  const y = new Float32Array(len);
  for (let i = 0; i < len; i++) y[i] = norm[i] > 1e-3 ? out[i] / norm[i] : 0;
  return y;
}

// Unsteady pitch: a slowly wobbling delay line (vibrato-like tremor plus drift).
function tremor(x, sr, rand, depth, jit = rand) {
  const rate = 4.5 + rand() * 1.5;
  const phase = jit() * 2 * Math.PI;
  const maxDelay = (depth * sr) / (2 * Math.PI * rate);
  const drift = smoothNoise(x.length, sr, 1.2, jit);
  const y = new Float32Array(x.length);
  const base = Math.ceil(maxDelay * 2) + 2;
  for (let i = 0; i < x.length; i++) {
    const d = base + maxDelay * (Math.sin((2 * Math.PI * rate * i) / sr + phase) * 0.7 + drift[i] * 0.6);
    const pos = i - d;
    const k = Math.floor(pos);
    const f = pos - k;
    const a = k >= 0 && k < x.length ? x[k] : 0;
    const b = k + 1 >= 0 && k + 1 < x.length ? x[k + 1] : 0;
    y[i] = a + (b - a) * f;
  }
  return y;
}

function envelope(x, sr, ms = 15) {
  const a = Math.exp(-1 / ((sr * ms) / 1000));
  const env = new Float32Array(x.length);
  let e = 0;
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[i]);
    e = v > e ? v : a * e + (1 - a) * v;
    env[i] = e;
  }
  return env;
}

// samples: Float32Array of clear speech. Returns the imitation, padded with
// quiet "room" sound before and after, peak-normalised to -1 dBFS.
export function dysarthric(samples, sr, { severity = 'moderate', seed = 1, takeSeed = seed + 7919, lead = 0.6, tail = 1.0 } = {}) {
  const S = typeof severity === 'string' ? SEVERITY[severity] : severity;
  const rand = rng(seed); // habit: the same for every take of this phrase
  const jit = rng(takeSeed); // this attempt
  const vary = (amount) => 1 + amount * (jit() * 2 - 1);
  let x = Float32Array.from(samples);

  // 1. Irregular, slow rate: the stretch factor wanders around its mean.
  const wander = smoothNoise(1000, 1000, 1.6, rand);
  const wobble = smoothNoise(1000, 1000, 2.5, jit);
  const rate = vary(0.07);
  const factorAt = (u) => {
    const k = Math.min(999, Math.floor(u * 1000));
    return S.stretch * rate * (1 + S.stretchVar * (0.8 * wander[k] + 0.2 * wobble[k]));
  };
  x = stretch(x, sr, factorAt);

  // 2. Long gaps between words.
  x = insertPauses(x, sr, rand, { prob: S.pauseProb, range: S.pause, jitter: () => vary(0.25) });

  // 3. Shaky pitch.
  x = tremor(x, sr, rand, S.tremor, jit);

  // 4. Muffled consonants and nasal resonance.
  x = filter(x, biquad('lowpass', S.lowpass, sr, { q: 0.7 }));
  x = filter(x, biquad('lowpass', S.lowpass * 1.3, sr, { q: 0.6 }));
  x = filter(x, biquad('peaking', 270, sr, { q: 1.2, gainDb: S.nasal }));
  x = filter(x, biquad('peaking', 1100, sr, { q: 1.4, gainDb: -S.nasal }));

  // 5. Breathy voice: noise that follows the speech envelope.
  const env = envelope(x, sr);
  let noise = new Float32Array(x.length);
  for (let i = 0; i < noise.length; i++) noise[i] = jit() * 2 - 1;
  noise = filter(noise, biquad('bandpass', 1800, sr, { q: 0.5 }));
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  for (let i = 0; i < x.length; i++) x[i] += noise[i] * env[i] * S.breath * 3;

  // 6. Unsteady loudness that fades towards the end (fatigue).
  const loud = smoothNoise(x.length, sr, 2.6, rand);
  const loudTake = smoothNoise(x.length, sr, 3.1, jit);
  for (let i = 0; i < x.length; i++) {
    const fade = 1 - S.fatigue * (i / x.length);
    x[i] *= Math.max(0.15, (1 + S.loudVar * (0.7 * loud[i] + 0.3 * loudTake[i])) * fade);
  }

  // 7. Harsh, strained voice: gentle saturation.
  peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  const drive = S.harsh;
  const norm = Math.tanh(drive);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh((drive * x[i]) / (peak || 1)) / norm;

  // 8. Pad with quiet room sound and normalise.
  const padA = Math.round(lead * sr);
  const padB = Math.round(tail * sr);
  const y = new Float32Array(padA + x.length + padB);
  y.set(x, padA);
  peak = 0;
  for (let i = 0; i < y.length; i++) peak = Math.max(peak, Math.abs(y[i]));
  const gain = 0.89 / (peak || 1);
  let room = new Float32Array(y.length);
  for (let i = 0; i < room.length; i++) room[i] = jit() * 2 - 1;
  room = filter(room, biquad('lowpass', 900, sr, { q: 0.7 }));
  for (let i = 0; i < y.length; i++) y[i] = Math.max(-0.95, Math.min(0.95, y[i] * gain + room[i] * 0.004));
  return y;
}
