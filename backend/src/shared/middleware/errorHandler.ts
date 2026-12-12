import type { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
import { AppError, NotFoundError } from '../errors.js';
import type { Logger } from '../logger.js';

interface BodyParserError {
  type?: string;
  status?: number;
  statusCode?: number;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  return typeof err === 'object' && err !== null && 'type' in err;
}

function getRequestId(req: Request): string | undefined {
  const locals = req.res?.locals as { requestId?: string } | undefined;
  if (locals?.requestId) {
    return locals.requestId;
  }
  const header = req.header('x-request-id');
  return header && header.length > 0 ? header : undefined;
}

/**
 * Forwards unmatched routes as a 404 NotFoundError to the central error handler.
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new NotFoundError(`Route ${req.method} ${req.path} not found`));
}

/**
 * Maps AppError subclasses, body-parser errors, and unknown exceptions to { error: { code, message } }.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const requestId = getRequestId(req);

    if (err instanceof AppError) {
      logger.warn('Request failed with application error', {
        ...(requestId ? { requestId } : {}),
        method: req.method,
        route: req.path,
        status: err.statusCode,
        code: err.code,
      });
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
        },
      });
      return;
    }

    if (isBodyParserError(err)) {
      if (err.type === 'entity.parse.failed') {
        res.status(400).json({
          error: {
            code: 'INVALID_JSON',
            message: 'Malformed JSON request body',
          },
        });
        return;
      }
      if (err.type === 'entity.too.large') {
        res.status(413).json({
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            message: 'Request body exceeds 100kb limit',
          },
        });
        return;
      }
    }

    logger.error('Unhandled request error', {
      ...(requestId ? { requestId } : {}),
      method: req.method,
      route: req.path,
      err,
    });

    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  };
}
