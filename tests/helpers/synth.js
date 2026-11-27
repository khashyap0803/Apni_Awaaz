// Synthetic "speech" for tests: vowel-like sounds made of pitch harmonics shaped
// by two formants. Different vowel orders give different "words".

export const VOWELS = {
  a: [730, 1090],
  i: [270, 2290],
  u: [300, 870],
  e: [530, 1840],
  o: [570, 840],
};

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function vowel(name, durS, { f0 = 140, sr = 16000, amp = 0.3 } = {}) {
  const [f1, f2] = VOWELS[name];
  const n = Math.round(durS * sr);
  const out = new Float32Array(n);
  const res = (f, fc) => 1 / (1 + ((f - fc) / 110) ** 2);
  for (let h = 1; h * f0 < 5000; h++) {
    const f = h * f0;
    const a = res(f, f1) + 0.7 * res(f, f2) + 0.02;
    for (let i = 0; i < n; i++) out[i] += a * Math.sin((2 * Math.PI * f * i) / sr);
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const ramp = Math.min(n / 2, Math.round(0.015 * sr));
  for (let i = 0; i < n; i++) {
    const env = Math.min(1, i / ramp, (n - 1 - i) / ramp);
    out[i] = (out[i] / peak) * amp * env;
  }
  return out;
}

export function word(sequence, { stretch = 1, f0 = 140, sr = 16000, noise = 0.002, seed = 1, pad = 0.3 } = {}) {
  const parts = [];
  const silence = (s) => new Float32Array(Math.round(s * sr));
  parts.push(silence(pad));
  for (const v of sequence) parts.push(vowel(v, 0.16 * stretch, { f0, sr }));
  parts.push(silence(pad));
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Float32Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  const rnd = seeded(seed);
  for (let i = 0; i < total; i++) out[i] += (rnd() * 2 - 1) * noise;
  return out;
}
