import type { NextFunction, Request, Response } from 'express';
import { systemClock, type Clock } from '../clock.js';
import { AppError } from '../errors.js';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  clock?: Clock;
  keyGenerator?: (req: Request) => string;
  message?: string;
}

interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}

/**
 * Creates a fixed-window rate-limiting middleware with an injectable clock.
 */
export function createRateLimit(options: RateLimitOptions) {
  const { windowMs, max } = options;
  const clock = options.clock ?? systemClock;
  const keyGenerator = options.keyGenerator ?? ((req: Request) => req.ip ?? 'unknown');
  const message = options.message ?? 'Too many requests, please try again later';

  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new Error('windowMs must be a finite number > 0');
  }
  if (!Number.isInteger(max) || max < 1) {
    throw new Error('max must be an integer >= 1');
  }

  const buckets = new Map<string, RateLimitBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const nowMs = clock.now().getTime();

    if (buckets.size > 1000) {
      for (const [k, b] of buckets) {
        if (nowMs >= b.resetAtMs) {
          buckets.delete(k);
        }
      }
    }

    const key = keyGenerator(req);
    const existing = buckets.get(key);
    let bucket: RateLimitBucket;

    if (!existing || nowMs >= existing.resetAtMs) {
      bucket = { count: 1, resetAtMs: nowMs + windowMs };
      buckets.set(key, bucket);
    } else {
      existing.count += 1;
      bucket = existing;
    }

    const remaining = Math.max(0, max - bucket.count);
    const resetSeconds = Math.ceil((bucket.resetAtMs - nowMs) / 1000);

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.max(0, resetSeconds)));

    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, resetSeconds)));
      next(new AppError(429, 'RATE_LIMIT_EXCEEDED', message));
      return;
    }

    next();
  };
}
