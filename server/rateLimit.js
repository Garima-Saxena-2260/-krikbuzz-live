class SlidingWindowRateLimiter {
  buckets = /* @__PURE__ */ new Map();
  maxEvents;
  windowMs;
  constructor(maxEvents, windowMs) {
    this.maxEvents = maxEvents;
    this.windowMs = windowMs;
  }
  check(key) {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);
    if (active.length >= this.maxEvents) {
      const oldest = active[0];
      const retryAfterMs = Math.max(200, oldest + this.windowMs - now);
      this.buckets.set(key, active);
      return { allowed: false, retryAfterMs, remaining: 0 };
    }
    active.push(now);
    this.buckets.set(key, active);
    return {
      allowed: true,
      retryAfterMs: 0,
      remaining: Math.max(0, this.maxEvents - active.length)
    };
  }
}
export {
  SlidingWindowRateLimiter
};
