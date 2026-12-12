import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { MongooseUserRepository } from '../../src/modules/users/user.repository.js';
import { connectToDatabase, disconnectFromDatabase } from '../../src/shared/db.js';

const TEST_JWT_SECRET = 'integration-jwt-secret-with-at-least-32-chars';
const ALLOWED_ORIGIN = 'https://app.example.com';

interface AuthResponseBody {
  token: string;
  user: {
    id: string;
    email: string;
    role: 'user' | 'admin';
  };
}

interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
  };
}

function parseSetCookieHeaders(setCookies: string[] | string | undefined): {
  authCookie?: string;
  csrfCookie?: string;
  rawCookies: string[];
} {
  const list = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
  let authCookie: string | undefined;
  let csrfCookie: string | undefined;

  for (const header of list) {
    const pair = header.split(';')[0] ?? '';
    if (pair.startsWith('auth=')) {
      authCookie = pair.slice('auth='.length);
    } else if (pair.startsWith('csrf=')) {
      csrfCookie = pair.slice('csrf='.length);
    }
  }

  return {
    ...(authCookie ? { authCookie } : {}),
    ...(csrfCookie ? { csrfCookie } : {}),
    rawCookies: list,
  };
}

describe('Auth module (HTTP + MongoDB replica set integration)', () => {
  let replSet: MongoMemoryReplSet;

  const buildTestApp = () => {
    const userRepository = new MongooseUserRepository();
    const authService = new AuthService({
      userRepository,
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
    });
    const authRouter = createAuthRouter({
      authService,
      jwtSecret: TEST_JWT_SECRET,
      corsOrigins: [ALLOWED_ORIGIN],
      cookieSecure: false,
    });

    return createApp({
      corsOrigins: [ALLOWED_ORIGIN],
      registerRoutes: (router) => {
        router.use('/api/auth', authRouter);
      },
    });
  };

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectToDatabase(replSet.getUri());
    await UserModel.syncIndexes();
  }, 120_000);

  beforeEach(async () => {
    await UserModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    await replSet.stop();
  }, 30_000);

  it('POST /api/auth/register creates user, returns JWT + user, sets HttpOnly/CSRF cookies, and blocks duplicates', async () => {
    const app = buildTestApp();

    const res = await request(app).post('/api/auth/register').send({
      email: 'NewUser@Example.com',
      password: 'password1234',
    });

    expect(res.status).toBe(201);
    const body = res.body as AuthResponseBody;
    expect(body.token).toBeTypeOf('string');
    expect(body.user).toEqual({
      id: expect.any(String) as string,
      email: 'newuser@example.com',
      role: 'user',
    });

    const cookies = parseSetCookieHeaders(res.headers['set-cookie']);
    expect(cookies.authCookie).toBe(body.token);
    expect(cookies.csrfCookie).toBeTruthy();
    const authHeader = cookies.rawCookies.find((c) => c.startsWith('auth='));
    expect(authHeader).toContain('HttpOnly');
    expect(authHeader).toContain('SameSite=Lax');

    const dup = await request(app).post('/api/auth/register').send({
      email: 'newuser@example.com',
      password: 'password1234',
    });
    expect(dup.status).toBe(409);
    expect((dup.body as ErrorResponseBody).error.code).toBe('DUPLICATE_EMAIL');
  });

  it('POST /api/auth/register rejects unknown fields like role and short passwords', async () => {
    const app = buildTestApp();

    const roleEscalation = await request(app).post('/api/auth/register').send({
      email: 'hacker@example.com',
      password: 'password1234',
      role: 'admin',
    });
    expect(roleEscalation.status).toBe(400);
    expect((roleEscalation.body as ErrorResponseBody).error.code).toBe('VALIDATION_ERROR');

    const weakPassword = await request(app).post('/api/auth/register').send({
      email: 'weak@example.com',
      password: '123',
    });
    expect(weakPassword.status).toBe(400);
  });

  it('POST /api/auth/login verifies credentials and returns generic 401 on mismatch', async () => {
    const app = buildTestApp();

    await request(app).post('/api/auth/register').send({
      email: 'login@example.com',
      password: 'my-secure-password',
    });

    const ok = await request(app).post('/api/auth/login').send({
      email: 'LOGIN@example.com',
      password: 'my-secure-password',
    });
    expect(ok.status).toBe(200);
    const okBody = ok.body as AuthResponseBody;
    expect(okBody.token).toBeTypeOf('string');
    expect(okBody.user.email).toBe('login@example.com');
    expect(parseSetCookieHeaders(ok.headers['set-cookie']).authCookie).toBe(okBody.token);

    const wrongPw = await request(app).post('/api/auth/login').send({
      email: 'login@example.com',
      password: 'wrong-password',
    });
    expect(wrongPw.status).toBe(401);
    expect((wrongPw.body as ErrorResponseBody).error.message).toBe('Invalid email or password');
  });

  it('GET /api/auth/me works with Bearer token and HttpOnly cookie, and rejects unauthenticated requests', async () => {
    const app = buildTestApp();

    const reg = await request(app).post('/api/auth/register').send({
      email: 'me@example.com',
      password: 'password1234',
    });
    const regBody = reg.body as AuthResponseBody;
    const cookies = parseSetCookieHeaders(reg.headers['set-cookie']);

    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const bearerMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${regBody.token}`);
    expect(bearerMe.status).toBe(200);
    expect(bearerMe.body).toEqual({ user: regBody.user });

    const cookieMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', `auth=${cookies.authCookie ?? ''}`);
    expect(cookieMe.status).toBe(200);
    expect(cookieMe.body).toEqual({ user: regBody.user });
  });

  it('POST /api/auth/logout enforces CSRF for cookie mode, skips CSRF for Bearer, and clears cookies', async () => {
    const app = buildTestApp();

    const reg = await request(app).post('/api/auth/register').send({
      email: 'logout@example.com',
      password: 'password1234',
    });
    const regBody = reg.body as AuthResponseBody;
    const cookies = parseSetCookieHeaders(reg.headers['set-cookie']);

    const bearerLogout = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${regBody.token}`);
    expect(bearerLogout.status).toBe(200);

    const missingCsrf = await request(app)
      .post('/api/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', `auth=${cookies.authCookie ?? ''}; csrf=${cookies.csrfCookie ?? ''}`);
    expect(missingCsrf.status).toBe(403);

    const cookieLogout = await request(app)
      .post('/api/auth/logout')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', `auth=${cookies.authCookie ?? ''}; csrf=${cookies.csrfCookie ?? ''}`)
      .set('X-CSRF-Token', cookies.csrfCookie ?? '');
    expect(cookieLogout.status).toBe(200);

    const cleared = parseSetCookieHeaders(cookieLogout.headers['set-cookie']);
    expect(cleared.rawCookies.some((c) => c.startsWith('auth=;'))).toBe(true);
    expect(cleared.rawCookies.some((c) => c.startsWith('csrf=;'))).toBe(true);
  });
});
