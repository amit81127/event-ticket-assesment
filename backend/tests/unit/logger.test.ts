import { describe, expect, it } from 'vitest';
import { createFixedClock } from '../../src/shared/clock.js';
import { createLogger, type LogEntry } from '../../src/shared/logger.js';

function createTestLogger(level: 'debug' | 'info' | 'warn' | 'error' = 'debug') {
  const lines: string[] = [];
  const clock = createFixedClock('2026-12-12T08:00:00.000Z');
  const logger = createLogger({
    level,
    clock,
    write: (line) => {
      lines.push(line);
    },
  });

  const entries = (): LogEntry[] => lines.map((line) => JSON.parse(line) as LogEntry);
  return { logger, entries, clock };
}

describe('structured logger', () => {
  it('outputs structured JSON with timestamp, level, message, and requestId', () => {
    const { logger, entries } = createTestLogger('info');
    const reqLogger = logger.child({ requestId: 'req-123' });

    reqLogger.info('HTTP request completed', { method: 'GET', route: '/api/events', status: 200 });

    const logged = entries();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toEqual({
      timestamp: '2026-12-12T08:00:00.000Z',
      level: 'info',
      message: 'HTTP request completed',
      requestId: 'req-123',
      method: 'GET',
      route: '/api/events',
      status: 200,
    });
  });

  it('filters log entries below configured level', () => {
    const { logger, entries } = createTestLogger('warn');

    logger.debug('debug msg');
    logger.info('info msg');
    logger.warn('warn msg');
    logger.error('error msg');

    const logged = entries();
    expect(logged.map((entry) => entry.level)).toEqual(['warn', 'error']);
  });

  it('redacts sensitive keys across nested objects and arrays', () => {
    const { logger, entries } = createTestLogger('debug');

    logger.info('Auth attempt', {
      requestId: 'req-456',
      password: 'plain-password',
      passwordHash: '$2b$10$hashvalue',
      jwtSecret: '32-char-secret-value',
      headers: {
        authorization: 'Bearer abc.def.ghi',
        cookie: 'auth=secret-jwt; csrf=csrf-val',
        'Set-Cookie': ['auth=secret-jwt; HttpOnly'],
        'x-csrf-token': 'csrf-token-value',
        'x-request-id': 'req-456',
      },
      nested: [{ token: 'my-token' }, { safe: 'ok' }],
    });

    const entry = entries()[0];
    expect(entry).toBeDefined();
    expect(entry?.['password']).toBe('[REDACTED]');
    expect(entry?.['passwordHash']).toBe('[REDACTED]');
    expect(entry?.['jwtSecret']).toBe('[REDACTED]');

    const headers = entry?.['headers'] as Record<string, unknown>;
    expect(headers['authorization']).toBe('[REDACTED]');
    expect(headers['cookie']).toBe('[REDACTED]');
    expect(headers['Set-Cookie']).toBe('[REDACTED]');
    expect(headers['x-csrf-token']).toBe('[REDACTED]');
    expect(headers['x-request-id']).toBe('req-456');

    const nested = entry?.['nested'] as Array<Record<string, unknown>>;
    expect(nested[0]?.['token']).toBe('[REDACTED]');
    expect(nested[1]?.['safe']).toBe('ok');
  });

  it('redacts inline Bearer tokens, JWTs, MongoDB credentials, and cookies in strings', () => {
    const { logger, entries } = createTestLogger('debug');
    const fakeJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature123';

    logger.error(
      `Failed call with Bearer my-secret-token and jwt ${fakeJwt} on mongodb+srv://admin:s3cr3t@cluster.mongodb.net/db`,
      {
        rawCookie: 'auth=myCookieJwt; theme=dark',
        summary: 'auth=myCookieJwt; theme=dark',
        err: new Error(`Token ${fakeJwt} rejected`),
      },
    );

    const entry = entries()[0];
    expect(entry?.message).toBe(
      'Failed call with Bearer [REDACTED] and jwt [REDACTED] on mongodb+srv://[REDACTED]@cluster.mongodb.net/db',
    );
    expect(entry?.['rawCookie']).toBe('[REDACTED]');
    expect(entry?.['summary']).toBe('auth=[REDACTED]; theme=dark');
    expect(entry?.['err']).toEqual({
      name: 'Error',
      message: 'Token [REDACTED] rejected',
    });
  });

  it('handles circular references safely without throwing', () => {
    const { logger, entries } = createTestLogger('debug');
    const circular: Record<string, unknown> = { ok: true };
    circular['self'] = circular;

    logger.info('Circular payload', { payload: circular });

    const entry = entries()[0];
    expect(entry?.['payload']).toEqual({ ok: true, self: '[Circular]' });
  });
});
