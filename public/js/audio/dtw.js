// Dynamic Time Warping between two feature sequences. DTW lines up speech
// that is slower, faster or has pauses, which is exactly how atypical speech varies.

// Symmetric step pattern: diagonal steps cost 2x, so the total can be divided by (n + m).
// A Sakoe-Chiba band around the diagonal keeps it fast; early abandoning skips
// templates that cannot beat the current best.
export function dtw(a, b, { band = 0.5, cutoff = Infinity } = {}) {
  const n = a.frames;
  const m = b.frames;
  const D = a.dims;
  if (!n || !m || D !== b.dims) return Infinity;
  if (Math.max(n, m) / Math.min(n, m) > 3) return Infinity;

  const slope = m / n;
  const w = Math.max(2, Math.ceil(band * Math.max(n, m)), Math.ceil(slope) + 1);
  let prev = new Float64Array(m + 1).fill(Infinity);
  let cur = new Float64Array(m + 1).fill(Infinity);
  prev[0] = 0;
  const limit = cutoff * (n + m);
  const A = a.data;
  const B = b.data;

  for (let i = 1; i <= n; i++) {
    cur.fill(Infinity);
    const center = Math.round(i * slope);
    const j0 = Math.max(1, center - w);
    const j1 = Math.min(m, center + w);
    const ai = (i - 1) * D;
    let rowMin = Infinity;
    for (let j = j0; j <= j1; j++) {
      const bj = (j - 1) * D;
      let s = 0;
      for (let k = 0; k < D; k++) {
        const t = A[ai + k] - B[bj + k];
        s += t * t;
      }
      const cost = Math.sqrt(s);
      const diag = prev[j - 1] + 2 * cost;
      const up = prev[j] + cost;
      const left = cur[j - 1] + cost;
      const v = diag < up ? (diag < left ? diag : left) : up < left ? up : left;
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > limit) return Infinity;
    const t = prev;
    prev = cur;
    cur = t;
  }
  const total = prev[m];
  return Number.isFinite(total) ? total / (n + m) : Infinity;
}
