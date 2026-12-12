import { Router } from 'express';
import type { Clock } from '../../shared/clock.js';
import { AppError } from '../../shared/errors.js';
import { createAuthMiddleware } from '../../shared/middleware/auth.js';
import { createCsrfMiddleware } from '../../shared/middleware/csrf.js';
import { requireRole } from '../../shared/middleware/requireRole.js';
import { validate } from '../../shared/middleware/validate.js';
import { createCloudinaryUploadSignature, type CloudinaryConfig } from './cloudinary.js';
import {
  addSeatsSchema,
  createEventSchema,
  eventIdParamSchema,
  eventListQuerySchema,
  updateEventSchema,
  type AddSeatsInput,
  type CreateEventInput,
  type EventListQuery,
  type UpdateEventInput,
} from './event.schemas.js';
import type { EventService } from './event.service.js';

export interface EventRouterOptions {
  eventService: EventService;
  jwtSecret?: string;
  corsOrigins?: string[];
  cloudinary?: CloudinaryConfig;
  clock?: Clock;
}

export function createEventRouter(options: EventRouterOptions): Router {
  const router = Router();

  const handleList = async (query: EventListQuery) =>
    options.eventService.listUpcomingEvents(query);

  router.get('/', validate({ query: eventListQuerySchema }), async (req, res) => {
    const result = await handleList(req.query as unknown as EventListQuery);
    res.status(200).json(result);
  });

  router.get('/search', validate({ query: eventListQuerySchema }), async (req, res) => {
    const result = await handleList(req.query as unknown as EventListQuery);
    res.status(200).json(result);
  });

  router.get('/:id', validate({ params: eventIdParamSchema }), async (req, res) => {
    const { id } = req.params;
    const event = await options.eventService.getEventById(id);
    res.status(200).json({ event });
  });

  if (options.jwtSecret) {
    const auth = createAuthMiddleware(options.jwtSecret);
    const csrf = createCsrfMiddleware(options.corsOrigins ?? []);

    router.post('/upload-signature', auth, csrf, requireRole('admin'), (_req, res) => {
      if (!options.cloudinary) {
        throw new AppError(
          503,
          'CLOUDINARY_NOT_CONFIGURED',
          'Cloudinary image upload is not configured on this server',
        );
      }
      const nowMs = options.clock ? options.clock.now().getTime() : Date.now();
      const signature = createCloudinaryUploadSignature(options.cloudinary, nowMs);
      res.status(200).json(signature);
    });

    router.post(
      '/',
      auth,
      csrf,
      requireRole('admin'),
      validate({ body: createEventSchema }),
      async (req, res) => {
        const event = await options.eventService.createEvent(req.body as CreateEventInput);
        res.status(201).json({ event });
      },
    );

    router.put(
      '/:id',
      auth,
      csrf,
      requireRole('admin'),
      validate({ params: eventIdParamSchema, body: updateEventSchema }),
      async (req, res) => {
        const { id } = req.params;
        const event = await options.eventService.updateEvent(id, req.body as UpdateEventInput);
        res.status(200).json({ event });
      },
    );

    router.post(
      '/:id/add-seats',
      auth,
      csrf,
      requireRole('admin'),
      validate({ params: eventIdParamSchema, body: addSeatsSchema }),
      async (req, res) => {
        const { id } = req.params;
        const { seats } = req.body as AddSeatsInput;
        const event = await options.eventService.addSeats(id, seats);
        res.status(200).json({ event });
      },
    );

    router.delete(
      '/:id',
      auth,
      csrf,
      requireRole('admin'),
      validate({ params: eventIdParamSchema }),
      async (req, res) => {
        const { id } = req.params;
        const result = await options.eventService.deleteEvent(id);
        res.status(200).json(result);
      },
    );
  }

  return router;
}
