import { describe, it, expect } from 'vitest';
import { evaluateRateLimit } from '../hooks/useChatRateLimit';

describe('evaluateRateLimit', () => {
  const burst = { maxMessages: 3, windowSeconds: 10 };
  const sustained = { maxMessages: 10, windowSeconds: 180 };

  it('allows messages under burst and sustained limits', () => {
    const now = 1_000_000;
    const res = evaluateRateLimit([now - 5000, now - 2000], now, burst, sustained);
    expect(res.allowed).toBe(true);
    expect(res.reason).toBeNull();
  });

  it('blocks when burst limit (3 in 10s) is reached', () => {
    const now = 1_000_000;
    const res = evaluateRateLimit([now - 8000, now - 4000, now - 1000], now, burst, sustained);
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('burst');
    expect(res.waitSeconds).toBe(2);
  });

  it('blocks when sustained limit (10 in 180s) is reached even if burst window is clear', () => {
    const now = 1_000_000;
    const timestamps = Array.from({ length: 10 }, (_, idx) => now - (170 - idx * 15) * 1000);
    const res = evaluateRateLimit(timestamps, now, burst, sustained);
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('sustained');
    expect(res.waitSeconds).toBe(10);
  });

  it('prunes expired timestamps outside the sustained window', () => {
    const now = 1_000_000;
    const res = evaluateRateLimit([now - 200_000, now - 190_000], now, burst, sustained);
    expect(res.allowed).toBe(true);
    expect(res.prunedTimestamps).toHaveLength(0);
  });
});
