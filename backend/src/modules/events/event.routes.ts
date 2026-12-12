import { Router } from 'express';
import { validate } from '../../shared/middleware/validate.js';
import { eventIdParamSchema, eventListQuerySchema, type EventListQuery } from './event.schemas.js';
import type { EventService } from './event.service.js';

export interface EventRouterOptions {
  eventService: EventService;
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

  return router;
}
