import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { createAuthMiddleware, type UserRole } from '../../src/shared/middleware/auth.js';
import { createCsrfMiddleware } from '../../src/shared/middleware/csrf.js';
import { createRateLimit } from '../../src/shared/middleware/rateLimit.js';
import { requireRole } from '../../src/shared/middleware/requireRole.js';
import { validate } from '../../src/shared/middleware/validate.js';

const TEST_SECRET = 'test-jwt-secret-with-at-least-32-characters';
const ALLOWED_ORIGIN = 'https://app.example.com';

interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
  };
}

function signToken(userId: string, role: UserRole, expiresIn = '1h', secret = TEST_SECRET): string {
  return jwt.sign({ role }, secret, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
  });
}

function createMiddlewareTestApp() {
  const clock = createFixedClock('2026-12-12T10:00:00.000Z');
  const auth = createAuthMiddleware(TEST_SECRET);
  const csrf = createCsrfMiddleware([ALLOWED_ORIGIN]);
  const limiter = createRateLimit({ windowMs: 60_000, max: 2, clock });

  const app = createApp({
    corsOrigins: [ALLOWED_ORIGIN],
    registerRoutes: (router) => {
      router.post(
        '/test/validate/:id',
        validate({
          params: z.object({ id: z.string().min(3) }).strict(),
          query: z.object({ limit: z.coerce.number().int().min(1).max(50).optional() }).strict(),
          body: z.object({ tickets: z.number().int().min(1) }).strict(),
        }),
        (req, res) => {
          res.status(200).json({ params: req.params, query: req.query, body: req.body as unknown });
        },
      );

      router.get('/test/me', auth, (req, res) => {
        res.status(200).json({ user: req.user, transport: req.authTransport });
      });

      router.get('/test/admin', auth, requireRole('admin'), (req, res) => {
        res.status(200).json({ user: req.user });
      });

      router.post('/test/mutate', auth, csrf, (req, res) => {
        res.status(200).json({ user: req.user, transport: req.authTransport });
      });

      router.get('/test/limited', limiter, (_req, res) => {
        res.status(200).json({ ok: true });
      });
    },
  });

  return { app, clock };
}

describe('Phase 5 Security & Validation Middleware', () => {
  describe('validate()', () => {
    it('accepts valid params, query, and body', async () => {
      const { app } = createMiddlewareTestApp();
      const res = await request(app).post('/test/validate/evt-123?limit=10').send({ tickets: 2 });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        params: { id: 'evt-123' },
        query: { limit: 10 },
        body: { tickets: 2 },
      });
    });

    it('rejects unknown fields and MongoDB operator injection ($gt, $ne) with 400', async () => {
      const { app } = createMiddlewareTestApp();

      const unknownField = await request(app)
        .post('/test/validate/evt-123')
        .send({ tickets: 2, extra: 'nope' });
      expect(unknownField.status).toBe(400);
      expect((unknownField.body as ErrorResponseBody).error.code).toBe('VALIDATION_ERROR');

      const bodyInjection = await request(app)
        .post('/test/validate/evt-123')
        .send({ tickets: { $gt: 0 } });
      expect(bodyInjection.status).toBe(400);
      expect((bodyInjection.body as ErrorResponseBody).error.code).toBe('VALIDATION_ERROR');

      const queryInjection = await request(app)
        .post('/test/validate/evt-123?limit[$ne]=1')
        .send({ tickets: 2 });
      expect(queryInjection.status).toBe(400);
      expect((queryInjection.body as ErrorResponseBody).error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('auth & requireRole()', () => {
    it('returns 401 when token is missing, malformed, or signed with wrong secret', async () => {
      const { app } = createMiddlewareTestApp();

      const missing = await request(app).get('/test/me');
      expect(missing.status).toBe(401);

      const invalid = await request(app).get('/test/me').set('Authorization', 'Bearer not-a-jwt');
      expect(invalid.status).toBe(401);

      const wrongSecret = signToken(
        'u-1',
        'user',
        '1h',
        'wrong-secret-at-least-32-characters-long',
      );
      const forged = await request(app)
        .get('/test/me')
        .set('Authorization', `Bearer ${wrongSecret}`);
      expect(forged.status).toBe(401);
    });

    it('authenticates via Bearer JWT and via HttpOnly auth cookie', async () => {
      const { app } = createMiddlewareTestApp();
      const token = signToken('user-1', 'user');

      const bearerRes = await request(app).get('/test/me').set('Authorization', `Bearer ${token}`);
      expect(bearerRes.status).toBe(200);
      expect(bearerRes.body).toEqual({
        user: { id: 'user-1', role: 'user' },
        transport: 'bearer',
      });

      const cookieRes = await request(app).get('/test/me').set('Cookie', `auth=${token}`);
      expect(cookieRes.status).toBe(200);
      expect(cookieRes.body).toEqual({
        user: { id: 'user-1', role: 'user' },
        transport: 'cookie',
      });
    });

    it('enforces role checks with 403 for unauthorized roles', async () => {
      const { app } = createMiddlewareTestApp();
      const userToken = signToken('user-1', 'user');
      const adminToken = signToken('admin-1', 'admin');

      const forbidden = await request(app)
        .get('/test/admin')
        .set('Authorization', `Bearer ${userToken}`);
      expect(forbidden.status).toBe(403);
      expect((forbidden.body as ErrorResponseBody).error.code).toBe('FORBIDDEN');

      const allowed = await request(app)
        .get('/test/admin')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(allowed.status).toBe(200);
      expect(allowed.body).toEqual({ user: { id: 'admin-1', role: 'admin' } });
    });
  });

  describe('csrf()', () => {
    it('skips CSRF for Authorization: Bearer mutations', async () => {
      const { app } = createMiddlewareTestApp();
      const token = signToken('user-1', 'user');

      const res = await request(app).post('/test/mutate').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        user: { id: 'user-1', role: 'user' },
        transport: 'bearer',
      });
    });

    it('rejects cookie-authenticated mutations with missing/bad Origin or CSRF token', async () => {
      const { app } = createMiddlewareTestApp();
      const token = signToken('user-1', 'user');

      const badOrigin = await request(app)
        .post('/test/mutate')
        .set('Origin', 'https://evil.example.com')
        .set('Cookie', `auth=${token}; csrf=csrf-123`)
        .set('X-CSRF-Token', 'csrf-123');
      expect(badOrigin.status).toBe(403);
      expect((badOrigin.body as ErrorResponseBody).error.code).toBe('CSRF_ORIGIN_MISMATCH');

      const mismatchToken = await request(app)
        .post('/test/mutate')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', `auth=${token}; csrf=csrf-123`)
        .set('X-CSRF-Token', 'wrong-csrf');
      expect(mismatchToken.status).toBe(403);
      expect((mismatchToken.body as ErrorResponseBody).error.code).toBe('CSRF_TOKEN_MISMATCH');
    });

    it('allows cookie-authenticated mutations with valid Origin and matching double-submit CSRF token', async () => {
      const { app } = createMiddlewareTestApp();
      const token = signToken('user-1', 'user');

      const res = await request(app)
        .post('/test/mutate')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Cookie', `auth=${token}; csrf=csrf-secret-value`)
        .set('X-CSRF-Token', 'csrf-secret-value');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        user: { id: 'user-1', role: 'user' },
        transport: 'cookie',
      });
    });
  });

  describe('createRateLimit()', () => {
    it('returns 429 after max requests and resets after windowMs', async () => {
      const { app, clock } = createMiddlewareTestApp();

      const r1 = await request(app).get('/test/limited');
      expect(r1.status).toBe(200);
      expect(r1.headers['ratelimit-remaining']).toBe('1');

      const r2 = await request(app).get('/test/limited');
      expect(r2.status).toBe(200);
      expect(r2.headers['ratelimit-remaining']).toBe('0');

      const r3 = await request(app).get('/test/limited');
      expect(r3.status).toBe(429);
      expect((r3.body as ErrorResponseBody).error.code).toBe('RATE_LIMIT_EXCEEDED');
      expect(r3.headers['retry-after']).toBeDefined();

      clock.advanceByMs(60_000);
      const r4 = await request(app).get('/test/limited');
      expect(r4.status).toBe(200);
      expect(r4.headers['ratelimit-remaining']).toBe('1');
    });
  });
});
