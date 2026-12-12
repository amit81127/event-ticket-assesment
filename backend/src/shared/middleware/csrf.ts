import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ForbiddenError } from '../errors.js';
import { CSRF_COOKIE_NAME, extractBearerToken, parseCookies } from './cookies.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function extractRequestOrigin(req: Request): string | undefined {
  const origin = req.header('origin');
  if (origin) {
    return origin;
  }
  const referer = req.header('referer');
  if (!referer) {
    return undefined;
  }
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}

function tokensMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/**
 * Enforces Origin/Referer and double-submit X-CSRF-Token checks on cookie-authenticated mutations.
 * Skipped for safe HTTP methods and Authorization: Bearer requests.
 */
export function createCsrfMiddleware(corsOrigins: string[]) {
  const allowedOrigins = new Set(corsOrigins);

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    if (req.authTransport === 'bearer' || extractBearerToken(req)) {
      next();
      return;
    }

    const requestOrigin = extractRequestOrigin(req);
    if (!requestOrigin || !allowedOrigins.has(requestOrigin)) {
      next(new ForbiddenError('Invalid request origin', 'CSRF_ORIGIN_MISMATCH'));
      return;
    }

    const headerToken = req.header('x-csrf-token');
    const cookieToken = parseCookies(req.header('cookie'))[CSRF_COOKIE_NAME];

    if (!headerToken || !cookieToken || !tokensMatch(headerToken, cookieToken)) {
      next(new ForbiddenError('Invalid CSRF token', 'CSRF_TOKEN_MISMATCH'));
      return;
    }

    next();
  };
}
