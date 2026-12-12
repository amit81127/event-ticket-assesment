import { Router, type RequestHandler } from 'express';
import type { Clock } from '../../shared/clock.js';
import { BadRequestError, UnauthorizedError } from '../../shared/errors.js';
import { createAuthMiddleware } from '../../shared/middleware/auth.js';
import { createCsrfMiddleware } from '../../shared/middleware/csrf.js';
import { createRateLimit } from '../../shared/middleware/rateLimit.js';
import { validate } from '../../shared/middleware/validate.js';
import { eventIdParamSchema } from '../events/event.schemas.js';
import { bookEventSchema, idempotencyKeySchema, type BookEventInput } from './booking.schemas.js';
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

  return router;
}
