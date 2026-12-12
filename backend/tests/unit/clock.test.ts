import { describe, expect, it } from 'vitest';
import { createFixedClock, systemClock } from '../../src/shared/clock.js';

describe('clock', () => {
  it('systemClock.now() returns a valid current Date', () => {
    const before = Date.now();
    const now = systemClock.now();
    const after = Date.now();

    expect(now).toBeInstanceOf(Date);
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(now.getTime()).toBeLessThanOrEqual(after);
  });

  it('createFixedClock returns a deterministic Date and supports set/advanceByMs', () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-12-12T10:00:00.000Z');

    // Mutating returned Date must not affect the clock's internal time.
    const snapshot = clock.now();
    snapshot.setUTCFullYear(2030);
    expect(clock.now().toISOString()).toBe('2026-12-12T10:00:00.000Z');

    clock.advanceByMs(60_000);
    expect(clock.now().toISOString()).toBe('2026-12-12T10:01:00.000Z');

    clock.set('2027-01-01T00:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('throws on invalid dates', () => {
    expect(() => createFixedClock('not-a-date')).toThrow();
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    expect(() => {
      clock.set('invalid');
    }).toThrow();
  });
});
