/**
 * A token bucket: up to `burst` calls go straight through, and after that
 * calls are spaced so the long-run rate stays at `perSecond`. Callers wait
 * their turn in the order they arrived.
 *
 * In any one second at most `burst + perSecond` calls start, so keep that
 * sum under the upstream's limit.
 */
export interface RateLimiterOptions {
  perSecond: number;
  burst: number;
  /** For tests: the clock in milliseconds. */
  now?: () => number;
  /** For tests: how to wait. */
  sleep?: (ms: number) => Promise<void>;
}

export function createRateLimiter({
  perSecond,
  burst,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: RateLimiterOptions): () => Promise<void> {
  const msPerToken = 1000 / perSecond;
  let tokens = burst;
  let refilledAt = now();

  return async function acquire() {
    const time = now();
    tokens = Math.min(burst, tokens + (time - refilledAt) / msPerToken);
    refilledAt = time;
    // Take a token now; below zero means this call reserved a future one.
    tokens -= 1;
    if (tokens < 0) await sleep(-tokens * msPerToken);
  };
}
