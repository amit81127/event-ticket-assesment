import { Router, type RequestHandler } from 'express';
import type { Clock } from '../../shared/clock.js';
import { BadRequestError, UnauthorizedError } from '../../shared/errors.js';
import { createAuthMiddleware } from '../../shared/middleware/auth.js';
import { createCsrfMiddleware } from '../../shared/middleware/csrf.js';
import { createRateLimit } from '../../shared/middleware/rateLimit.js';
import { requireRole } from '../../shared/middleware/requireRole.js';
import { validate } from '../../shared/middleware/validate.js';
import { eventIdParamSchema } from '../events/event.schemas.js';
import {
  bookEventSchema,
  bookingIdParamSchema,
  bookingListQuerySchema,
  idempotencyKeySchema,
  type BookEventInput,
  type BookingListQuery,
} from './booking.schemas.js';
import type { BookingService } from './booking.service.js';

export interface BookingRouterOptions {
  bookingService: BookingService;
  jwtSecret: string;
  corsOrigins: string[];
  clock?: Clock;
  bookingRateLimit?: RequestHandler;
}

export function createBookingRouter(options: BookingRouterOptions): Router {
  const router = Router();
  const auth = createAuthMiddleware(options.jwtSecret);
  const csrf = createCsrfMiddleware(options.corsOrigins);
  const rateLimit =
    options.bookingRateLimit ??
    createRateLimit({
      windowMs: 60 * 1000,
      max: 30,
      ...(options.clock ? { clock: options.clock } : {}),
    });

  router.post(
    '/events/:id/book',
    rateLimit,
    auth,
    csrf,
    validate({ params: eventIdParamSchema, body: bookEventSchema }),
    async (req, res) => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const rawIdempotencyKey = req.header('idempotency-key');
      let idempotencyKey: string | undefined;
      if (rawIdempotencyKey !== undefined) {
        const parsedKey = idempotencyKeySchema.safeParse(rawIdempotencyKey.trim());
        if (!parsedKey.success) {
          throw new BadRequestError(
            'Idempotency-Key must be a valid UUID',
            'INVALID_IDEMPOTENCY_KEY',
          );
        }
        idempotencyKey = parsedKey.data;
      }

      const { id: eventId } = req.params;
      const { tickets } = req.body as BookEventInput;

      const result = await options.bookingService.bookTickets({
        userId: req.user.id,
        eventId,
        tickets,
        ...(idempotencyKey !== undefined ? { idempotencyKey } : {}),
      });

      res.status(result.statusCode).json({ booking: result.booking });
    },
  );

  router.get(
    '/bookings/me',
    auth,
    validate({ query: bookingListQuerySchema }),
    async (req, res) => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const result = await options.bookingService.getMyBookings(
        req.user.id,
        req.query as unknown as BookingListQuery,
      );
      res.status(200).json(result);
    },
  );

  router.get(
    '/bookings/audit',
    auth,
    requireRole('admin'),
    validate({ query: bookingListQuerySchema }),
    async (req, res) => {
      const result = await options.bookingService.getAuditLog(
        req.query as unknown as BookingListQuery,
      );
      res.status(200).json(result);
    },
  );

  router.get(
    '/bookings/:id',
    auth,
    validate({ params: bookingIdParamSchema }),
    async (req, res) => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const { id } = req.params;
      const booking = await options.bookingService.getBookingById(id, req.user);
      res.status(200).json({ booking });
    },
  );

  router.post(
    '/bookings/:id/cancel',
    auth,
    csrf,
    validate({ params: bookingIdParamSchema }),
    async (req, res) => {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }
      const { id } = req.params;
      const booking = await options.bookingService.cancelBooking(id, req.user.id);
      res.status(200).json({ booking });
    },
  );

  router.get(
    '/events/:id/bookings',
    auth,
    requireRole('admin'),
    validate({ params: eventIdParamSchema, query: bookingListQuerySchema }),
    async (req, res) => {
      const { id } = req.params;
      const result = await options.bookingService.getEventBookings(
        id,
        req.query as unknown as BookingListQuery,
      );
      res.status(200).json(result);
    },
  );

  router.post(
    '/events/:id/cancel-bookings',
    auth,
    csrf,
    requireRole('admin'),
    validate({ params: eventIdParamSchema }),
    async (req, res) => {
      const { id } = req.params;
      const result = await options.bookingService.cancelEventBookings(id);
      res.status(200).json(result);
    },
  );

  return router;
}
