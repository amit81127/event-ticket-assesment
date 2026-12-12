import mongoose, { type ClientSession, type ConnectOptions } from 'mongoose';

export const DB_POOL_CONFIG = {
  minPoolSize: 5,
  maxPoolSize: 30,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 30000,
} as const;

export interface DatabaseConnectOptions {
  autoIndex?: boolean;
}

/**
 * Connects Mongoose to MongoDB with the production connection pool settings.
 */
export async function connectToDatabase(
  uri: string,
  options: DatabaseConnectOptions = {},
): Promise<typeof mongoose> {
  const connectOptions: ConnectOptions = {
    ...DB_POOL_CONFIG,
    autoIndex: options.autoIndex ?? true,
  };
  return mongoose.connect(uri, connectOptions);
}

/**
 * Closes the Mongoose connection pool cleanly.
 */
export async function disconnectFromDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.disconnected) {
    await mongoose.disconnect();
  }
}

/**
 * Pings the MongoDB Primary to verify database readiness without throwing.
 */
export async function pingDatabase(): Promise<boolean> {
  if (
    mongoose.connection.readyState !== mongoose.ConnectionStates.connected ||
    !mongoose.connection.db
  ) {
    return false;
  }
  try {
    await mongoose.connection.db.admin().command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}

interface MongoLikeError {
  code?: unknown;
  codeName?: unknown;
  errorLabels?: unknown;
  hasErrorLabel?: (label: string) => boolean;
}

export function isTransientTransactionError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const mongoErr = err as MongoLikeError;

  if (typeof mongoErr.hasErrorLabel === 'function') {
    if (mongoErr.hasErrorLabel('TransientTransactionError')) {
      return true;
    }
  }
  if (
    Array.isArray(mongoErr.errorLabels) &&
    mongoErr.errorLabels.includes('TransientTransactionError')
  ) {
    return true;
  }
  if (mongoErr.code === 112 || mongoErr.codeName === 'WriteConflict') {
    return true;
  }
  return false;
}

export interface TransactionSessionLike {
  startTransaction(): void;
  commitTransaction(): Promise<void>;
  abortTransaction(): Promise<void>;
  endSession(): Promise<void>;
  inTransaction(): boolean;
}

export interface TransactionRetryOptions<S extends TransactionSessionLike = ClientSession> {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  startSession?: () => Promise<S>;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Runs a MongoDB transaction with bounded jittered retries on TransientTransactionError / WriteConflict.
 */
export async function withTransactionRetry<T, S extends TransactionSessionLike = ClientSession>(
  work: (session: S) => Promise<T>,
  options: TransactionRetryOptions<S> = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 5;
  const baseDelayMs = options.baseDelayMs ?? 25;
  const maxDelayMs = options.maxDelayMs ?? 250;
  const startSession =
    options.startSession ?? (() => mongoose.startSession() as unknown as Promise<S>);
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  for (let attempt = 0; ; attempt += 1) {
    const session = await startSession();
    try {
      session.startTransaction();
      const result = await work(session);
      await session.commitTransaction();
      return result;
    } catch (err) {
      if (session.inTransaction()) {
        try {
          await session.abortTransaction();
        } catch {
          // Preserve the original transaction error when abort fails.
        }
      }

      if (isTransientTransactionError(err) && attempt < maxRetries) {
        const cap = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        const jitteredDelay = Math.round(cap * (0.5 + random() * 0.5));
        await sleep(jitteredDelay);
        continue;
      }

      throw err;
    } finally {
      await session.endSession();
    }
  }
}
