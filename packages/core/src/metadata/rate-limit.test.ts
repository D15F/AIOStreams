import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRateLimiter } from './rate-limit.js';

/** A limiter on a fake clock that records each wait instead of sleeping. */
function fakeLimiter(perSecond: number, burst: number) {
  let time = 0;
  const waits: number[] = [];
  const acquire = createRateLimiter({
    perSecond,
    burst,
    now: () => time,
    sleep: async (ms) => {
      waits.push(Math.round(ms));
    },
  });
  return {
    acquire,
    waits,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

describe('createRateLimiter', () => {
  it('lets a burst through without waiting', async () => {
    const limiter = fakeLimiter(10, 3);

    for (let i = 0; i < 3; i++) await limiter.acquire();

    assert.deepEqual(limiter.waits, []);
  });

  it('spaces calls past the burst at the steady rate', async () => {
    const limiter = fakeLimiter(10, 3); // one token every 100 ms

    for (let i = 0; i < 5; i++) await limiter.acquire();

    // calls 4 and 5 reserve the tokens due at 100 ms and 200 ms
    assert.deepEqual(limiter.waits, [100, 200]);
  });

  it('refills over time, up to the burst', async () => {
    const limiter = fakeLimiter(10, 3);
    for (let i = 0; i < 3; i++) await limiter.acquire();

    limiter.advance(10_000); // long enough to refill far past the burst
    for (let i = 0; i < 4; i++) await limiter.acquire();

    // the bucket holds only 3, so the 4th call after the pause waits again
    assert.deepEqual(limiter.waits, [100]);
  });
});
