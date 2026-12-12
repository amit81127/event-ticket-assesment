import { systemClock, type Clock } from './clock.js';

export const DEFAULT_CACHE_MAX_ENTRIES = 500;
export const DEFAULT_CACHE_TTL_MS = 10_000;

export interface LruCacheOptions {
  maxEntries?: number;
  ttlMs?: number;
  clock?: Clock;
}

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

export interface LruCache<T> {
  get(key: string): T | undefined;
  set(key: string, value: T, ttlMs?: number): void;
  delete(key: string): boolean;
  clear(): void;
  readonly size: number;
}

/**
 * Creates a bounded in-memory LRU cache with per-entry TTL expiration and an injectable clock.
 */
export function createLruCache<T>(options: LruCacheOptions = {}): LruCache<T> {
  const maxEntries = options.maxEntries ?? DEFAULT_CACHE_MAX_ENTRIES;
  const defaultTtlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;
  const clock = options.clock ?? systemClock;

  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new Error('maxEntries must be an integer >= 1');
  }
  if (!Number.isFinite(defaultTtlMs) || defaultTtlMs <= 0) {
    throw new Error('ttlMs must be a finite number > 0');
  }

  const entries = new Map<string, CacheEntry<T>>();

  const purgeExpired = (nowMs: number): void => {
    for (const [key, entry] of entries) {
      if (nowMs >= entry.expiresAtMs) {
        entries.delete(key);
      }
    }
  };

  return {
    get(key: string): T | undefined {
      const entry = entries.get(key);
      if (!entry) {
        return undefined;
      }

      const nowMs = clock.now().getTime();
      if (nowMs >= entry.expiresAtMs) {
        entries.delete(key);
        return undefined;
      }

      // Refresh recency by moving the entry to the end of the Map.
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },

    set(key: string, value: T, ttlMs?: number): void {
      const effectiveTtlMs = ttlMs ?? defaultTtlMs;
      if (!Number.isFinite(effectiveTtlMs) || effectiveTtlMs <= 0) {
        throw new Error('ttlMs must be a finite number > 0');
      }

      const nowMs = clock.now().getTime();
      if (entries.has(key)) {
        entries.delete(key);
      } else if (entries.size >= maxEntries) {
        purgeExpired(nowMs);
        if (entries.size >= maxEntries) {
          const oldestKey = entries.keys().next().value;
          if (oldestKey !== undefined) {
            entries.delete(oldestKey);
          }
        }
      }

      entries.set(key, {
        value,
        expiresAtMs: nowMs + effectiveTtlMs,
      });
    },

    delete(key: string): boolean {
      return entries.delete(key);
    },

    clear(): void {
      entries.clear();
    },

    get size(): number {
      purgeExpired(clock.now().getTime());
      return entries.size;
    },
  };
}
