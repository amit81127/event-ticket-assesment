import { randomBytes } from 'node:crypto';
import { Router, type CookieOptions, type RequestHandler, type Response } from 'express';
import type { Clock } from '../../shared/clock.js';
import { UnauthorizedError } from '../../shared/errors.js';
import { createAuthMiddleware } from '../../shared/middleware/auth.js';
import { AUTH_COOKIE_NAME, CSRF_COOKIE_NAME } from '../../shared/middleware/cookies.js';
import { createCsrfMiddleware } from '../../shared/middleware/csrf.js';
import { createRateLimit } from '../../shared/middleware/rateLimit.js';
import { validate } from '../../shared/middleware/validate.js';
import {
  loginSchema,
  registerSchema,
  type LoginInput,
  type RegisterInput,
} from './auth.schemas.js';
import type { AuthService } from './auth.service.js';

export interface AuthRouterOptions {
  authService: AuthService;
  jwtSecret: string;
  corsOrigins: string[];
  cookieSecure: boolean;
  cookieDomain?: string;
  clock?: Clock;
  authRateLimit?: RequestHandler;
}

const ONE_HOUR_MS = 60 * 60 * 1000;

function buildCookieOptions(
  httpOnly: boolean,
  cookieSecure: boolean,
  cookieDomain?: string,
): CookieOptions {
  return {
    httpOnly,
    secure: cookieSecure,
    sameSite: cookieSecure ? 'none' : 'lax',
    path: '/',
    ...(cookieDomain ? { domain: cookieDomain } : {}),
  };
}

function setAuthCookies(
  res: Response,
  token: string,
  cookieSecure: boolean,
  cookieDomain?: string,
): void {
  const csrfToken = randomBytes(24).toString('hex');
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...buildCookieOptions(true, cookieSecure, cookieDomain),
    maxAge: ONE_HOUR_MS,
  });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    ...buildCookieOptions(false, cookieSecure, cookieDomain),
    maxAge: ONE_HOUR_MS,
  });
}

function clearAuthCookies(res: Response, cookieSecure: boolean, cookieDomain?: string): void {
  res.clearCookie(AUTH_COOKIE_NAME, buildCookieOptions(true, cookieSecure, cookieDomain));
  res.clearCookie(CSRF_COOKIE_NAME, buildCookieOptions(false, cookieSecure, cookieDomain));
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();
  const auth = createAuthMiddleware(options.jwtSecret);
  const csrf = createCsrfMiddleware(options.corsOrigins);
  const rateLimit =
    options.authRateLimit ??
    createRateLimit({
      windowMs: 15 * 60 * 1000,
      max: 20,
      ...(options.clock ? { clock: options.clock } : {}),
    });

  router.post('/register', rateLimit, validate({ body: registerSchema }), async (req, res) => {
    const result = await options.authService.register(req.body as RegisterInput);
    setAuthCookies(res, result.token, options.cookieSecure, options.cookieDomain);
    res.status(201).json(result);
  });

  router.post('/login', rateLimit, validate({ body: loginSchema }), async (req, res) => {
    const result = await options.authService.login(req.body as LoginInput);
    setAuthCookies(res, result.token, options.cookieSecure, options.cookieDomain);
    res.status(200).json(result);
  });

  router.post('/logout', auth, csrf, (_req, res) => {
    clearAuthCookies(res, options.cookieSecure, options.cookieDomain);
    res.status(200).json({ message: 'Logged out' });
  });

  router.get('/me', auth, async (req, res) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required');
    }
    const user = await options.authService.getCurrentUser(req.user.id);
    res.status(200).json({ user });
  });

  return router;
}
