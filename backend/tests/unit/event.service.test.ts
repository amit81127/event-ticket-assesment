import { describe, expect, it, vi } from 'vitest';
import type { EventRepository, PublicEvent } from '../../src/modules/events/event.repository.js';
import { EventService } from '../../src/modules/events/event.service.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { BadRequestError, NotFoundError } from '../../src/shared/errors.js';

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

describe('EventService (unit)', () => {
  it('caches listUpcomingEvents results and refreshes after 10s TTL expiry', async () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const findUpcoming = vi.fn().mockResolvedValue({
      items: [sampleEvent],
      nextCursor: null,
      hasMore: false,
    });
    const repo: EventRepository = {
      findUpcoming,
      findPublicById: vi.fn(),
    };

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
    const repo: EventRepository = {
      findUpcoming,
      findPublicById: vi.fn(),
    };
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

    const repo: EventRepository = {
      findUpcoming: vi.fn(),
      findPublicById,
    };
    const service = new EventService({ eventRepository: repo });

    const r1 = await service.getEventById(sampleEvent.id);
    const r2 = await service.getEventById(sampleEvent.id);
    expect(r1.availableSeats).toBe(80);
    expect(r2.availableSeats).toBe(79);
    expect(findPublicById).toHaveBeenCalledTimes(2);

    await expect(service.getEventById(sampleEvent.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});
