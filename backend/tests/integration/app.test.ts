import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { ConflictError } from '../../src/shared/errors.js';
import { createLogger, type LogEntry } from '../../src/shared/logger.js';

function createTestServer() {
  const logs: string[] = [];
  const logger = createLogger({
    level: 'debug',
    write: (line) => {
      logs.push(line);
    },
  });

  const app = createApp({
    corsOrigins: ['https://app.example.com'],
    logger,
    registerRoutes: (router) => {
      router.post('/test/echo', (req, res) => {
        res.status(200).json({ received: req.body as unknown });
      });
      router.get('/test/conflict', () => {
        throw new ConflictError('Seat count conflict', 'CONFLICT');
      });
      router.get('/test/crash', () => {
        throw new Error('Unexpected secret failure');
      });
    },
  });

  return { app, logs };
}

describe('Express app shell (integration)', () => {
  it('returns 404 JSON format for unknown routes and attaches X-Request-Id & Helmet headers', async () => {
    const { app } = createTestServer();

    const response = await request(app).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /api/does-not-exist not found',
      },
    });
    expect(response.headers['x-request-id']).toBeTruthy();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('sets strict CORS headers only for allowed origins', async () => {
    const { app } = createTestServer();

    const allowed = await request(app)
      .options('/test/echo')
      .set('Origin', 'https://app.example.com')
      .set('Access-Control-Request-Method', 'POST');

    expect(allowed.status).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.example.com');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    expect(allowed.headers['access-control-allow-headers']).toContain('Authorization');
    expect(allowed.headers['access-control-allow-headers']).toContain('Idempotency-Key');

    const disallowed = await request(app)
      .options('/test/echo')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');

    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects malformed JSON with 400 and oversized payloads (>100kb) with 413', async () => {
    const { app } = createTestServer();

    const malformed = await request(app)
      .post('/test/echo')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
    });

    const oversized = await request(app)
      .post('/test/echo')
      .send({ data: 'a'.repeat(110 * 1024) });

    expect(oversized.status).toBe(413);
    expect(oversized.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds 100kb limit',
      },
    });
  });

  it('maps AppError and hides stack traces on 500 internal errors', async () => {
    const { app, logs } = createTestServer();

    const conflict = await request(app).get('/test/conflict');
    expect(conflict.status).toBe(409);
    expect(conflict.body).toEqual({
      error: {
        code: 'CONFLICT',
        message: 'Seat count conflict',
      },
    });

    const crash = await request(app).get('/test/crash').set('X-Request-Id', 'req-crash-1');
    expect(crash.status).toBe(500);
    expect(crash.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
    expect(JSON.stringify(crash.body)).not.toContain('Unexpected secret failure');

    const parsedLogs = logs.map((line) => JSON.parse(line) as LogEntry);
    const errorLog = parsedLogs.find((entry) => entry.level === 'error');
    expect(errorLog?.requestId).toBe('req-crash-1');

    const accessLog = parsedLogs.find(
      (entry) =>
        entry.level === 'info' &&
        entry.message === 'Request completed' &&
        entry.requestId === 'req-crash-1',
    );
    expect(accessLog).toMatchObject({
      requestId: 'req-crash-1',
      method: 'GET',
      route: '/test/crash',
      status: 500,
    });
    expect(accessLog?.['durationMs']).toBeTypeOf('number');
  });

  it('reads CORS_ORIGIN env var, handles OPTIONS preflight, and blocks disallowed origins', async () => {
    const previousOrigin = process.env['CORS_ORIGIN'];
    const vercelOrigin = 'https://event-ticket-assesment-frontend-2gf.vercel.app';
    process.env['CORS_ORIGIN'] = vercelOrigin;

    try {
      const app = createApp({
        registerRoutes: (router) => {
          router.get('/api/events', (_req, res) => {
            res.status(200).json({ items: [] });
          });
          router.get('/api/auth/me', (_req, res) => {
            res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Auth required' } });
          });
          router.post('/api/auth/login', (_req, res) => {
            res.status(200).json({ token: 'tok' });
          });
        },
      });

      const preflight = await request(app)
        .options('/api/auth/login')
        .set('Origin', vercelOrigin)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'Content-Type, Authorization');

      expect(preflight.status).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe(vercelOrigin);
      expect(preflight.headers['access-control-allow-credentials']).toBe('true');
      expect(preflight.headers['access-control-allow-methods']).toContain('POST');
      expect(preflight.headers['access-control-allow-headers']).toContain('Content-Type');
      expect(preflight.headers['access-control-allow-headers']).toContain('Authorization');

      const eventsRes = await request(app).get('/api/events').set('Origin', vercelOrigin);
      expect(eventsRes.status).toBe(200);
      expect(eventsRes.headers['access-control-allow-origin']).toBe(vercelOrigin);
      expect(eventsRes.headers['access-control-allow-credentials']).toBe('true');

      const meRes = await request(app).get('/api/auth/me').set('Origin', vercelOrigin);
      expect(meRes.status).toBe(401);
      expect(meRes.headers['access-control-allow-origin']).toBe(vercelOrigin);
      expect(meRes.headers['access-control-allow-credentials']).toBe('true');

      const rejected = await request(app)
        .get('/api/events')
        .set('Origin', 'https://malicious.example.com');
      expect(rejected.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      if (previousOrigin === undefined) {
        delete process.env['CORS_ORIGIN'];
      } else {
        process.env['CORS_ORIGIN'] = previousOrigin;
      }
    }
  });
});
