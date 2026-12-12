import type { NextFunction, Request, Response } from 'express';
import { type ZodTypeAny } from 'zod';
import { BadRequestError } from '../errors.js';

export interface ValidateSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

function findDisallowedKey(value: unknown, path = ''): string | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const found = findDisallowedKey(value[i], `${path}[${String(i)}]`);
      if (found) {
        return found;
      }
    }
    return null;
  }

  for (const [key, entry] of Object.entries(value)) {
    const nextPath = path ? `${path}.${key}` : key;
    if (key.startsWith('$') || key.includes('\0')) {
      return nextPath;
    }
    const nested = findDisallowedKey(entry, nextPath);
    if (nested) {
      return nested;
    }
  }
  return null;
}

function parseSection(schema: ZodTypeAny, data: unknown, section: string): unknown {
  const disallowed = findDisallowedKey(data);
  if (disallowed) {
    throw new BadRequestError(
      `Disallowed key "${disallowed}" in request ${section}`,
      'VALIDATION_ERROR',
    );
  }

  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || section}: ${issue.message}`)
      .join('; ');
    throw new BadRequestError(details || `Invalid request ${section}`, 'VALIDATION_ERROR');
  }

  return result.data;
}

/**
 * Validates request body, query, and params against Zod schemas and blocks MongoDB operator keys ($).
 */
export function validate(schemas: ValidateSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.params) {
        req.params = parseSection(schemas.params, req.params, 'params') as Request['params'];
      }
      if (schemas.query) {
        const parsedQuery = parseSection(schemas.query, req.query, 'query');
        Object.defineProperty(req, 'query', {
          value: parsedQuery,
          configurable: true,
          enumerable: true,
        });
      }
      if (schemas.body) {
        req.body = parseSection(schemas.body, req.body, 'body');
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
