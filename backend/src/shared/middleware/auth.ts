import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { UnauthorizedError } from '../errors.js';
import { AUTH_COOKIE_NAME, extractBearerToken, parseCookies } from './cookies.js';

export type UserRole = 'user' | 'admin';

export interface AuthUser {
  id: string;
  role: UserRole;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
    authTransport?: 'bearer' | 'cookie';
  }
}

function isValidRole(role: unknown): role is UserRole {
  return role === 'user' || role === 'admin';
}

/**
 * Verifies HS256 JWT from Authorization: Bearer header (preferred) or HttpOnly auth cookie.
 */
export function createAuthMiddleware(jwtSecret: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const bearerToken = extractBearerToken(req);
    const transport: 'bearer' | 'cookie' = bearerToken ? 'bearer' : 'cookie';
    const token = bearerToken ?? parseCookies(req.header('cookie'))[AUTH_COOKIE_NAME];

    if (!token) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    try {
      const decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
      if (typeof decoded === 'string') {
        next(new UnauthorizedError('Invalid or expired token'));
        return;
      }

      const sub = decoded['sub'];
      const role = (decoded as Record<string, unknown>)['role'];
      if (typeof sub !== 'string' || sub.length === 0 || !isValidRole(role)) {
        next(new UnauthorizedError('Invalid or expired token'));
        return;
      }

      req.user = { id: sub, role };
      req.authTransport = transport;
      next();
    } catch {
      next(new UnauthorizedError('Invalid or expired token'));
    }
  };
}
