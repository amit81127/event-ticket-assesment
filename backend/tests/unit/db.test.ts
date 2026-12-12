import { describe, expect, it, vi } from 'vitest';
import {
  DB_POOL_CONFIG,
  isTransientTransactionError,
  withTransactionRetry,
  type TransactionSessionLike,
} from '../../src/shared/db.js';

function createFakeSession() {
  let active = false;
  const startTransaction = vi.fn(() => {
    active = true;
  });
  const commitTransaction = vi.fn(() => {
    active = false;
    return Promise.resolve();
  });
  const abortTransaction = vi.fn(() => {
    active = false;
    return Promise.resolve();
  });
  const endSession = vi.fn(() => Promise.resolve());
  const inTransaction = vi.fn(() => active);

  const session: TransactionSessionLike = {
    startTransaction,
    commitTransaction,
    abortTransaction,
    endSession,
    inTransaction,
  };

  return {
    session,
    mocks: { startTransaction, commitTransaction, abortTransaction, endSession },
  };
}

describe('DB_POOL_CONFIG', () => {
  it('defines the expected Mongoose pool and timeout settings', () => {
    expect(DB_POOL_CONFIG).toEqual({
      minPoolSize: 5,
      maxPoolSize: 30,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 30000,
    });
  });
});

describe('isTransientTransactionError', () => {
  it('detects TransientTransactionError labels and WriteConflict code 112', () => {
    expect(isTransientTransactionError({ errorLabels: ['TransientTransactionError'] })).toBe(true);
    expect(
      isTransientTransactionError({
        hasErrorLabel: (label: string) => label === 'TransientTransactionError',
      }),
    ).toBe(true);
    expect(isTransientTransactionError({ code: 112 })).toBe(true);
    expect(isTransientTransactionError({ codeName: 'WriteConflict' })).toBe(true);
  });

  it('returns false for non-transient errors', () => {
    expect(isTransientTransactionError({ code: 11000 })).toBe(false);
    expect(isTransientTransactionError(new Error('Validation failed'))).toBe(false);
    expect(isTransientTransactionError(null)).toBe(false);
  });
});

describe('withTransactionRetry', () => {
  it('commits and returns the work result on first success', async () => {
    const { session, mocks } = createFakeSession();

    const result = await withTransactionRetry(() => Promise.resolve({ bookingId: 'b-1' }), {
      startSession: () => Promise.resolve(session),
    });

    expect(result).toEqual({ bookingId: 'b-1' });
    expect(mocks.startTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.commitTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.abortTransaction).not.toHaveBeenCalled();
    expect(mocks.endSession).toHaveBeenCalledTimes(1);
  });

  it('retries WriteConflict errors with jittered backoff and succeeds when conflict clears', async () => {
    const created: Array<ReturnType<typeof createFakeSession>> = [];
    const delays: number[] = [];
    let attempt = 0;

    const result = await withTransactionRetry(
      () => {
        attempt += 1;
        if (attempt < 3) {
          return Promise.reject(Object.assign(new Error('WriteConflict'), { code: 112 }));
        }
        return Promise.resolve('booked');
      },
      {
        maxRetries: 5,
        baseDelayMs: 20,
        maxDelayMs: 100,
        random: () => 0.5,
        sleep: (ms) => {
          delays.push(ms);
          return Promise.resolve();
        },
        startSession: () => {
          const fake = createFakeSession();
          created.push(fake);
          return Promise.resolve(fake.session);
        },
      },
    );

    expect(result).toBe('booked');
    expect(attempt).toBe(3);
    expect(delays).toEqual([15, 30]);
    expect(created[0]?.mocks.abortTransaction).toHaveBeenCalledTimes(1);
    expect(created[1]?.mocks.abortTransaction).toHaveBeenCalledTimes(1);
    expect(created[2]?.mocks.commitTransaction).toHaveBeenCalledTimes(1);
    expect(created.every((entry) => entry.mocks.endSession.mock.calls.length === 1)).toBe(true);
  });

  it('stops after maxRetries (default 5) and rethrows the transient error', async () => {
    const delays: number[] = [];
    let attempts = 0;

    await expect(
      withTransactionRetry(
        () => {
          attempts += 1;
          return Promise.reject(
            Object.assign(new Error('Transient failure'), {
              errorLabels: ['TransientTransactionError'],
            }),
          );
        },
        {
          baseDelayMs: 10,
          maxDelayMs: 50,
          random: () => 1,
          sleep: (ms) => {
            delays.push(ms);
            return Promise.resolve();
          },
          startSession: () => Promise.resolve(createFakeSession().session),
        },
      ),
    ).rejects.toThrow('Transient failure');

    expect(attempts).toBe(6);
    expect(delays).toEqual([10, 20, 40, 50, 50]);
  });

  it('does not retry non-transient errors such as DuplicateKey 11000', async () => {
    const { session, mocks } = createFakeSession();
    const sleep = vi.fn(() => Promise.resolve());
    let attempts = 0;

    await expect(
      withTransactionRetry(
        () => {
          attempts += 1;
          return Promise.reject(Object.assign(new Error('Duplicate key'), { code: 11000 }));
        },
        {
          sleep,
          startSession: () => Promise.resolve(session),
        },
      ),
    ).rejects.toThrow('Duplicate key');

    expect(attempts).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(mocks.abortTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.endSession).toHaveBeenCalledTimes(1);
  });
});
