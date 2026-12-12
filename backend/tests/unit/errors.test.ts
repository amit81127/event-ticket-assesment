import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  UnprocessableEntityError,
} from '../../src/shared/errors.js';
import { createLogger, type LogEntry } from '../../src/shared/logger.js';
import { createErrorHandler, notFoundHandler } from '../../src/shared/middleware/errorHandler.js';

function createMockRequest(method: string, path: string, res?: Response): Request {
  const req = new IncomingMessage(new Socket());
  req.method = method;
  req.url = path;
  return Object.assign(req, {
    path,
    res,
    header: () => undefined,
  }) as unknown as Request;
}

function createMockResponse() {
  const req = new IncomingMessage(new Socket());
  const rawRes = new ServerResponse(req);
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const res = Object.assign(rawRes, {
    status,
    json,
    locals: { requestId: 'req-test-1' },
  }) as unknown as Response;
  return { res, status, json };
}

describe('error taxonomy', () => {
  it('creates AppError subclasses with expected HTTP status codes and default codes', () => {
    const cases: Array<[AppError, number, string]> = [
      [new BadRequestError('Invalid count', 'INVALID_TICKETS'), 400, 'INVALID_TICKETS'],
      [new UnauthorizedError(), 401, 'UNAUTHORIZED'],
      [new ForbiddenError(), 403, 'FORBIDDEN'],
      [new NotFoundError('Event not found'), 404, 'NOT_FOUND'],
      [new ConflictError('Duplicate code', 'DUPLICATE_CODE'), 409, 'DUPLICATE_CODE'],
      [
        new UnprocessableEntityError('Event already started', 'EVENT_STARTED'),
        422,
        'EVENT_STARTED',
      ],
    ];

    for (const [err, expectedStatus, expectedCode] of cases) {
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(expectedStatus);
      expect(err.code).toBe(expectedCode);
    }
  });
});

describe('notFoundHandler & errorHandler', () => {
  it('notFoundHandler forwards a 404 NotFoundError to next()', () => {
    const req = createMockRequest('GET', '/api/missing');
    const { res } = createMockResponse();
    const next = vi.fn() as unknown as NextFunction;

    notFoundHandler(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const forwarded = (next as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as NotFoundError;
    expect(forwarded).toBeInstanceOf(NotFoundError);
    expect(forwarded.statusCode).toBe(404);
  });

  it('maps AppError to { error: { code, message } }', () => {
    const lines: string[] = [];
    const logger = createLogger({ level: 'debug', write: (line) => lines.push(line) });
    const handler = createErrorHandler(logger);
    const { res, status, json } = createMockResponse();
    const req = createMockRequest('POST', '/api/events', res);

    handler(
      new ConflictError('Event code already exists', 'DUPLICATE_EVENT_CODE'),
      req,
      res,
      vi.fn(),
    );

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'DUPLICATE_EVENT_CODE',
        message: 'Event code already exists',
      },
    });
  });

  it('maps unknown errors to 500 without leaking stack traces and logs server-side', () => {
    const lines: string[] = [];
    const logger = createLogger({ level: 'debug', write: (line) => lines.push(line) });
    const handler = createErrorHandler(logger);
    const { res, status, json } = createMockResponse();
    const req = createMockRequest('GET', '/api/boom', res);

    handler(new Error('Database connection string leaked'), req, res, vi.fn());

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });

    const logEntry = JSON.parse(lines[0] ?? '{}') as LogEntry;
    expect(logEntry.level).toBe('error');
    expect(logEntry.requestId).toBe('req-test-1');
  });
});
