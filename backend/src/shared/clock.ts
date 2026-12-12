export interface Clock {
  now(): Date;
}

export interface FixedClock extends Clock {
  set(next: Date | string): void;
  advanceByMs(ms: number): void;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

/**
 * Creates a deterministic clock for tests. Returns a defensive Date copy on each read.
 */
export function createFixedClock(initial: Date | string): FixedClock {
  let currentMs = (initial instanceof Date ? initial : new Date(initial)).getTime();
  if (Number.isNaN(currentMs)) {
    throw new Error('Invalid initial date for createFixedClock');
  }

  return {
    now: () => new Date(currentMs),
    set: (next: Date | string) => {
      const nextMs = (next instanceof Date ? next : new Date(next)).getTime();
      if (Number.isNaN(nextMs)) {
        throw new Error('Invalid date passed to FixedClock.set');
      }
      currentMs = nextMs;
    },
    advanceByMs: (ms: number) => {
      currentMs += ms;
    },
  };
}
