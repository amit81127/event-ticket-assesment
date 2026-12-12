import { describe, expect, it, vi } from 'vitest';
import type { EventRepository, PublicEvent } from '../../src/modules/events/event.repository.js';
import { EventService } from '../../src/modules/events/event.service.js';
import { createFixedClock } from '../../src/shared/clock.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../src/shared/errors.js';

const sampleEvent: PublicEvent = {
  id: '507f1f77bcf86cd799439011',
  code: 'ROCK-1',
  name: 'Rock Night',
  venue: 'Main Arena',
  category: 'concert',
  startsAt: new Date('2027-05-01T19:00:00.000Z'),
  price: 5000,
  totalSeats: 100,
  availableSeats: 80,
  version: 1,
};

function createStubRepo(overrides: Partial<EventRepository> = {}): EventRepository {
  return {
    findUpcoming: vi.fn(),
    findPublicById: vi.fn(),
    create: vi.fn(),
    updateWithVersion: vi.fn(),
    addSeats: vi.fn(),
    deleteOrArchive: vi.fn(),
    ...overrides,
  };
}

describe('EventService (unit)', () => {
  it('caches listUpcomingEvents results and refreshes after 10s TTL expiry', async () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const findUpcoming = vi.fn().mockResolvedValue({
      items: [sampleEvent],
      nextCursor: null,
      hasMore: false,
    });
    const repo = createStubRepo({ findUpcoming });

    const service = new EventService({ eventRepository: repo, clock });

    const first = await service.listUpcomingEvents({ limit: 20 });
    const second = await service.listUpcomingEvents({ limit: 20 });
    expect(first).toEqual(second);
    expect(findUpcoming).toHaveBeenCalledTimes(1);

    // Different filter produces a cache miss
    await service.listUpcomingEvents({ limit: 20, category: 'concert' });
    expect(findUpcoming).toHaveBeenCalledTimes(2);

    // Advance past 10s TTL -> refreshes from repository
    clock.advanceByMs(10_000);
    await service.listUpcomingEvents({ limit: 20 });
    expect(findUpcoming).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid pagination cursor with 400 BadRequestError', async () => {
    const findUpcoming = vi.fn();
    const repo = createStubRepo({ findUpcoming });
    const service = new EventService({ eventRepository: repo });

    await expect(
      service.listUpcomingEvents({ limit: 20, cursor: 'not-valid' }),
    ).rejects.toBeInstanceOf(BadRequestError);
    expect(findUpcoming).not.toHaveBeenCalled();
  });

  it('getEventById bypasses cache and throws 404 NotFoundError when missing', async () => {
    const findPublicById = vi
      .fn()
      .mockResolvedValueOnce(sampleEvent)
      .mockResolvedValueOnce({ ...sampleEvent, availableSeats: 79 })
      .mockResolvedValueOnce(null);

    const repo = createStubRepo({ findPublicById });
    const service = new EventService({ eventRepository: repo });

    const r1 = await service.getEventById(sampleEvent.id);
    const r2 = await service.getEventById(sampleEvent.id);
    expect(r1.availableSeats).toBe(80);
    expect(r2.availableSeats).toBe(79);
    expect(findPublicById).toHaveBeenCalledTimes(2);

    await expect(service.getEventById(sampleEvent.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects past startsAt on createEvent and invalidates cache on success', async () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const findUpcoming = vi.fn().mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    });
    const create = vi.fn().mockResolvedValue(sampleEvent);
    const repo = createStubRepo({ findUpcoming, create });
    const service = new EventService({ eventRepository: repo, clock });

    await expect(
      service.createEvent({
        code: 'past-1',
        name: 'Past',
        venue: 'Hall',
        category: 'concert',
        startsAt: new Date('2026-12-12T09:59:00.000Z'),
        price: 1000,
        totalSeats: 10,
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityError);
    expect(create).not.toHaveBeenCalled();

    await service.listUpcomingEvents({ limit: 20 });
    expect(findUpcoming).toHaveBeenCalledTimes(1);

    await service.createEvent({
      code: ' rock-1 ',
      name: 'Rock Night',
      venue: 'Main Arena',
      category: 'concert',
      startsAt: new Date('2027-05-01T19:00:00.000Z'),
      price: 5000,
      totalSeats: 100,
    });

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ code: 'ROCK-1' }));
    await service.listUpcomingEvents({ limit: 20 });
    expect(findUpcoming).toHaveBeenCalledTimes(2);
  });

  it('maps updateWithVersion conflicts (stale version, seats below sold) and invalidates cache', async () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const updateWithVersion = vi
      .fn()
      .mockResolvedValueOnce({ status: 'version_conflict' })
      .mockResolvedValueOnce({ status: 'seats_below_sold', soldSeats: 20 })
      .mockResolvedValueOnce({ status: 'not_found' })
      .mockResolvedValueOnce({ status: 'updated', event: { ...sampleEvent, version: 2 } });

    const repo = createStubRepo({ updateWithVersion });
    const service = new EventService({ eventRepository: repo, clock });

    await expect(service.updateEvent(sampleEvent.id, { version: 1, name: 'A' })).rejects.toThrow(
      new ConflictError('Event was modified by another request', 'VERSION_CONFLICT'),
    );
    await expect(
      service.updateEvent(sampleEvent.id, { version: 1, totalSeats: 10 }),
    ).rejects.toThrow(
      new ConflictError('totalSeats cannot be less than 20 seats already sold', 'SEATS_BELOW_SOLD'),
    );
    await expect(
      service.updateEvent(sampleEvent.id, { version: 1, name: 'A' }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const updated = await service.updateEvent(sampleEvent.id, { version: 1, name: 'Updated' });
    expect(updated.version).toBe(2);
  });
});
