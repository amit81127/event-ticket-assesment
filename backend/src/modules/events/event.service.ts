import { createLruCache, type LruCache } from '../../shared/cache.js';
import { systemClock, type Clock } from '../../shared/clock.js';
import { NotFoundError } from '../../shared/errors.js';
import { decodeDateIdCursor, type PaginatedResult } from '../../shared/pagination.js';
import type { EventRepository, PublicEvent } from './event.repository.js';
import type { EventListQuery } from './event.schemas.js';

export interface EventServiceOptions {
  eventRepository: EventRepository;
  cache?: LruCache<PaginatedResult<PublicEvent>>;
  clock?: Clock;
}

function buildListCacheKey(query: EventListQuery): string {
  return JSON.stringify({
    q: query.q ?? null,
    category: query.category ?? null,
    from: query.from ? query.from.toISOString() : null,
    to: query.to ? query.to.toISOString() : null,
    minPrice: query.minPrice ?? null,
    maxPrice: query.maxPrice ?? null,
    cursor: query.cursor ?? null,
    limit: query.limit,
  });
}

export class EventService {
  private readonly eventRepository: EventRepository;
  private readonly cache: LruCache<PaginatedResult<PublicEvent>>;
  private readonly clock: Clock;

  constructor(options: EventServiceOptions) {
    this.eventRepository = options.eventRepository;
    this.clock = options.clock ?? systemClock;
    this.cache =
      options.cache ?? createLruCache<PaginatedResult<PublicEvent>>({ clock: this.clock });
  }

  async listUpcomingEvents(query: EventListQuery): Promise<PaginatedResult<PublicEvent>> {
    const decodedCursor = query.cursor ? decodeDateIdCursor(query.cursor) : undefined;
    const cacheKey = buildListCacheKey(query);

    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const result = await this.eventRepository.findUpcoming({
      ...(query.q !== undefined ? { q: query.q } : {}),
      ...(query.category !== undefined ? { category: query.category } : {}),
      ...(query.from !== undefined ? { from: query.from } : {}),
      ...(query.to !== undefined ? { to: query.to } : {}),
      ...(query.minPrice !== undefined ? { minPrice: query.minPrice } : {}),
      ...(query.maxPrice !== undefined ? { maxPrice: query.maxPrice } : {}),
      ...(decodedCursor !== undefined ? { cursor: decodedCursor } : {}),
      now: this.clock.now(),
      limit: query.limit,
    });

    this.cache.set(cacheKey, result);
    return result;
  }

  async getEventById(id: string): Promise<PublicEvent> {
    const event = await this.eventRepository.findPublicById(id);
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    return event;
  }

  invalidateCatalogCache(): void {
    this.cache.clear();
  }
}
