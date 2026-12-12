import type { LogLevel } from '../config/env.js';
import { systemClock, type Clock } from './clock.js';

const REDACTED = '[REDACTED]';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'pass',
  'secret',
  'jwtsecret',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'jwt',
  'authorization',
  'cookie',
  'cookies',
  'setcookie',
  'xcsrftoken',
  'csrftoken',
  'apikey',
  'mongodburi',
  'connectionstring',
]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (SENSITIVE_KEYS.has(normalized)) {
    return true;
  }
  return (
    normalized.includes('password') ||
    normalized.includes('secret') ||
    normalized.includes('token') ||
    normalized.includes('cookie') ||
    normalized.includes('authorization')
  );
}

/**
 * Redacts credentials, Bearer tokens, JWTs, and cookie values embedded in strings.
 */
export function redactString(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, `Bearer ${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, REDACTED)
    .replace(/(mongodb(?:\+srv)?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, `$1${REDACTED}@`)
    .replace(/\b(auth|jwt|token|csrf|x-csrf-token|session|sid)=([^;\s]+)/gi, `$1=${REDACTED}`);
}

export function redactValue(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
    };
  }
  if (typeof value === 'symbol') {
    return value.toString();
  }
  if (typeof value !== 'object') {
    return '[Function]';
  }

  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, seen));
  }

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (isSensitiveKey(key)) {
      output[key] = REDACTED;
    } else {
      output[key] = redactValue(entry, seen);
    }
  }
  return output;
}

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  requestId?: string;
  [key: string]: unknown;
}

export interface LoggerOptions {
  level?: LogLevel;
  clock?: Clock;
  write?: (line: string) => void;
  bindings?: Record<string, unknown>;
}

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

/**
 * Creates a structured JSON logger with automatic redaction and injectable clock/sink.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const minLevel = options.level ?? 'info';
  const clock = options.clock ?? systemClock;
  const write = options.write ?? ((line: string) => process.stdout.write(`${line}\n`));
  const baseBindings = options.bindings ?? {};

  const log = (level: LogLevel, message: string, meta?: Record<string, unknown>): void => {
    if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[minLevel]) {
      return;
    }

    const mergedMeta = { ...baseBindings, ...meta };
    const redactedMeta = redactValue(mergedMeta) as Record<string, unknown>;

    const entry: LogEntry = {
      ...redactedMeta,
      timestamp: clock.now().toISOString(),
      level,
      message: redactString(message),
    };

    write(JSON.stringify(entry));
  };

  return {
    debug: (message, meta) => {
      log('debug', message, meta);
    },
    info: (message, meta) => {
      log('info', message, meta);
    },
    warn: (message, meta) => {
      log('warn', message, meta);
    },
    error: (message, meta) => {
      log('error', message, meta);
    },
    child: (bindings) =>
      createLogger({
        level: minLevel,
        clock,
        write,
        bindings: { ...baseBindings, ...bindings },
      }),
  };
}
