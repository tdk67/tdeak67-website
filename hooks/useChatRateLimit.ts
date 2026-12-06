import { useState, useEffect, useCallback } from 'react';
import appConfig from '../config.json';

export interface RateLimitRule {
  maxMessages: number;
  windowSeconds: number;
}

export interface RateLimitEvaluation {
  allowed: boolean;
  waitSeconds: number;
  reason: 'burst' | 'sustained' | null;
  prunedTimestamps: number[];
}

const STORAGE_KEY = 'tdeak_chat_timestamps';

/**
 * Pure sliding-window check for burst and sustained chat rate limits.
 * Exported so Vitest can test edge cases deterministically without DOM/timers.
 */
export function evaluateRateLimit(
  timestamps: number[],
  nowMs: number,
  burst: RateLimitRule = appConfig.chatClient.burstLimit,
  sustained: RateLimitRule = appConfig.chatClient.sustainedLimit
): RateLimitEvaluation {
  const sustainedWindowMs = sustained.windowSeconds * 1000;
  const burstWindowMs = burst.windowSeconds * 1000;

  const pruned = timestamps.filter((t) => typeof t === 'number' && nowMs - t < sustainedWindowMs);
  const recent = pruned.filter((t) => nowMs - t < burstWindowMs);

  if (recent.length >= burst.maxMessages) {
    const waitSeconds = Math.max(1, Math.ceil((recent[0] + burstWindowMs - nowMs) / 1000));
    return { allowed: false, waitSeconds, reason: 'burst', prunedTimestamps: pruned };
  }

  if (pruned.length >= sustained.maxMessages) {
    const waitSeconds = Math.max(1, Math.ceil((pruned[0] + sustainedWindowMs - nowMs) / 1000));
    return { allowed: false, waitSeconds, reason: 'sustained', prunedTimestamps: pruned };
  }

  return { allowed: true, waitSeconds: 0, reason: null, prunedTimestamps: pruned };
}

export function useChatRateLimit() {
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  const tryConsume = useCallback((): { allowed: boolean; waitSeconds: number; reason: 'burst' | 'sustained' | null } => {
    const now = Date.now();
    let stored: number[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) stored = parsed;
      }
    } catch (err) {
      console.error('Failed to read chat rate-limit state', err);
    }

    const result = evaluateRateLimit(stored, now);
    if (!result.allowed) {
      setSecondsLeft(result.waitSeconds);
      return { allowed: false, waitSeconds: result.waitSeconds, reason: result.reason };
    }

    const updated = [...result.prunedTimestamps, now];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch (err) {
      console.error('Failed to persist chat rate-limit state', err);
    }
    return { allowed: true, waitSeconds: 0, reason: null };
  }, []);

  return { secondsLeft, tryConsume };
}
