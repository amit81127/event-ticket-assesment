import { describe, expect, it } from 'vitest';
import {
  createLruCache,
  DEFAULT_CACHE_MAX_ENTRIES,
  DEFAULT_CACHE_TTL_MS,
} from '../../src/shared/cache.js';
import { createFixedClock } from '../../src/shared/clock.js';

describe('createLruCache', () => {
  it('supports basic get, set, delete, and clear operations', () => {
    const clock = createFixedClock('2026-12-12T09:00:00.000Z');
    const cache = createLruCache<string>({ clock });

    expect(DEFAULT_CACHE_MAX_ENTRIES).toBe(500);
    expect(DEFAULT_CACHE_TTL_MS).toBe(10_000);
    expect(cache.get('missing')).toBeUndefined();

    cache.set('a', 'alpha');
    cache.set('b', 'beta');
    expect(cache.size).toBe(2);
    expect(cache.get('a')).toBe('alpha');

    cache.set('a', 'alpha-2');
    expect(cache.get('a')).toBe('alpha-2');
    expect(cache.size).toBe(2);

    expect(cache.delete('a')).toBe(true);
    expect(cache.delete('a')).toBe(false);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(1);

    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.get('b')).toBeUndefined();
  });

  it('expires entries after the default 10s TTL and custom TTLs', () => {
    const clock = createFixedClock('2026-12-12T09:00:00.000Z');
    const cache = createLruCache<number>({ clock });

    cache.set('default-ttl', 1);
    cache.set('short-ttl', 2, 2_000);

    clock.advanceByMs(1_999);
    expect(cache.get('short-ttl')).toBe(2);
    expect(cache.get('default-ttl')).toBe(1);

    clock.advanceByMs(1);
    expect(cache.get('short-ttl')).toBeUndefined();
    expect(cache.get('default-ttl')).toBe(1);

    clock.advanceByMs(8_000);
    expect(cache.get('default-ttl')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('evicts the least recently used entry and preserves recently accessed entries', () => {
    const clock = createFixedClock('2026-12-12T09:00:00.000Z');
    const cache = createLruCache<number>({ maxEntries: 3, ttlMs: 10_000, clock });

    cache.set('k1', 1);
    cache.set('k2', 2);
    cache.set('k3', 3);

    // Access k1 so k2 becomes the least recently used entry.
    expect(cache.get('k1')).toBe(1);

    cache.set('k4', 4);

    expect(cache.size).toBe(3);
    expect(cache.get('k2')).toBeUndefined();
    expect(cache.get('k1')).toBe(1);
    expect(cache.get('k3')).toBe(3);
    expect(cache.get('k4')).toBe(4);
  });

  it('purges expired entries before evicting live entries at capacity', () => {
    const clock = createFixedClock('2026-12-12T09:00:00.000Z');
    const cache = createLruCache<number>({ maxEntries: 2, ttlMs: 10_000, clock });

    cache.set('expiring', 1, 1_000);
    cache.set('live', 2, 10_000);

    clock.advanceByMs(1_500);
    cache.set('new-key', 3);

    expect(cache.get('expiring')).toBeUndefined();
    expect(cache.get('live')).toBe(2);
    expect(cache.get('new-key')).toBe(3);
    expect(cache.size).toBe(2);
  });

  it('enforces the default maximum of 500 entries', () => {
    const clock = createFixedClock('2026-12-12T09:00:00.000Z');
    const cache = createLruCache<number>({ clock });

    for (let i = 0; i < 501; i += 1) {
      cache.set(`key-${String(i)}`, i);
    }

    expect(cache.size).toBe(500);
    expect(cache.get('key-0')).toBeUndefined();
    expect(cache.get('key-1')).toBe(1);
    expect(cache.get('key-500')).toBe(500);
  });

  it('throws on invalid configuration options', () => {
    expect(() => createLruCache({ maxEntries: 0 })).toThrow(/maxEntries/);
    expect(() => createLruCache({ ttlMs: 0 })).toThrow(/ttlMs/);
    const cache = createLruCache();
    expect(() => {
      cache.set('k', 'v', -10);
    }).toThrow(/ttlMs/);
  });
});
