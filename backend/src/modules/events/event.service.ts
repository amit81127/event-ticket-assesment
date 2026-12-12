import { createLruCache, type LruCache } from '../../shared/cache.js';
import { systemClock, type Clock } from '../../shared/clock.js';
import { ConflictError, NotFoundError, UnprocessableEntityError } from '../../shared/errors.js';
import {
  decodeDateIdCursor,
  decodePriceIdCursor,
  type PaginatedResult,
} from '../../shared/pagination.js';
import type { EventRepository, PublicEvent } from './event.repository.js';
import type {
  CreateEventInput,
  EventListQuery,
  EventSortOption,
  UpdateEventInput,
} from './event.schemas.js';

type ListUpcomingQuery = Omit<EventListQuery, 'sort'> & { sort?: EventSortOption };

export interface EventServiceOptions {
  eventRepository: EventRepository;
  cache?: LruCache<PaginatedResult<PublicEvent>>;
  clock?: Clock;
}

function buildListCacheKey(query: ListUpcomingQuery, sort: EventSortOption): string {
  return JSON.stringify({
    q: query.q ?? null,
    category: query.category ?? null,
    from: query.from ? query.from.toISOString() : null,
    to: query.to ? query.to.toISOString() : null,
    minPrice: query.minPrice ?? null,
    maxPrice: query.maxPrice ?? null,
    sort,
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

  async listUpcomingEvents(query: ListUpcomingQuery): Promise<PaginatedResult<PublicEvent>> {
    const sort: EventSortOption = query.sort ?? 'startsAt';
    const isPriceSort = sort === 'price_asc' || sort === 'price_desc';
    const decodedCursor =
      query.cursor && !isPriceSort ? decodeDateIdCursor(query.cursor) : undefined;
    const decodedPriceCursor =
      query.cursor && isPriceSort ? decodePriceIdCursor(query.cursor) : undefined;
    const cacheKey = buildListCacheKey(query, sort);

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
      sort,
      ...(decodedCursor !== undefined ? { cursor: decodedCursor } : {}),
      ...(decodedPriceCursor !== undefined ? { priceCursor: decodedPriceCursor } : {}),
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

  async createEvent(input: CreateEventInput): Promise<PublicEvent> {
    if (input.startsAt.getTime() <= this.clock.now().getTime()) {
      throw new UnprocessableEntityError('Event start time must be in the future', 'EVENT_IN_PAST');
    }

    const created = await this.eventRepository.create({
      code: input.code.trim().toUpperCase(),
      name: input.name,
      venue: input.venue,
      category: input.category,
      startsAt: input.startsAt,
      price: input.price,
      totalSeats: input.totalSeats,
      ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
    });

    this.invalidateCatalogCache();
    return created;
  }

  async updateEvent(id: string, input: UpdateEventInput): Promise<PublicEvent> {
    if (input.startsAt !== undefined && input.startsAt.getTime() <= this.clock.now().getTime()) {
      throw new UnprocessableEntityError('Event start time must be in the future', 'EVENT_IN_PAST');
    }

    const result = await this.eventRepository.updateWithVersion(id, {
      version: input.version,
      ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.venue !== undefined ? { venue: input.venue } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
      ...(input.price !== undefined ? { price: input.price } : {}),
      ...(input.totalSeats !== undefined ? { totalSeats: input.totalSeats } : {}),
      ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
    });

    if (result.status === 'not_found') {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    if (result.status === 'version_conflict') {
      throw new ConflictError('Event was modified by another request', 'VERSION_CONFLICT');
    }
    if (result.status === 'seats_below_sold') {
      throw new ConflictError(
        `totalSeats cannot be less than ${String(result.soldSeats)} seats already sold`,
        'SEATS_BELOW_SOLD',
      );
    }

    this.invalidateCatalogCache();
    return result.event;
  }

  async addSeats(id: string, seats: number): Promise<PublicEvent> {
    const updated = await this.eventRepository.addSeats(id, seats);
    if (!updated) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    this.invalidateCatalogCache();
    return updated;
  }

  async deleteEvent(id: string): Promise<{ action: 'deleted' | 'archived' }> {
    const result = await this.eventRepository.deleteOrArchive(id);
    if (result === 'not_found') {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    if (result === 'has_confirmed_bookings') {
      throw new ConflictError(
        'Cannot delete event with confirmed bookings; cancel them first',
        'EVENT_HAS_CONFIRMED_BOOKINGS',
      );
    }

    this.invalidateCatalogCache();
    return { action: result };
  }

  invalidateCatalogCache(): void {
    this.cache.clear();
  }
}
