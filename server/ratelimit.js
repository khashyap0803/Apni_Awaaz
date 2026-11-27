// Token-bucket rate limiter per client IP. Protects the API keys when the
// app is deployed on a public link.

export class RateLimiter {
  constructor({ perMinute = 60, burst = perMinute } = {}) {
    this.capacity = burst;
    this.refillPerMs = perMinute / 60000;
    this.buckets = new Map();
    this.lastSweep = Date.now();
  }

  take(key, cost = 1, now = Date.now()) {
    let b = this.buckets.get(key);
    if (!b) {
      b = { tokens: this.capacity, at: now };
      this.buckets.set(key, b);
    }
    b.tokens = Math.min(this.capacity, b.tokens + (now - b.at) * this.refillPerMs);
    b.at = now;
    this.sweep(now);
    if (b.tokens < cost) return false;
    b.tokens -= cost;
    return true;
  }

  sweep(now) {
    if (now - this.lastSweep < 60000) return;
    this.lastSweep = now;
    for (const [key, b] of this.buckets) {
      if (now - b.at > 10 * 60000) this.buckets.delete(key);
    }
  }
}
