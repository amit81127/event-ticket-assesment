import { describe, expect, it, vi } from 'vitest';
import type {
  BookingRecord,
  BookingRepository,
} from '../../src/modules/bookings/booking.repository.js';
import { BookingService } from '../../src/modules/bookings/booking.service.js';
import { createFixedClock } from '../../src/shared/clock.js';

const sampleBooking: BookingRecord = {
  id: 'booking-1',
  userId: 'user-1',
  eventId: 'event-1',
  eventSnapshot: {
    code: 'ROCK-1',
    name: 'Rock Night',
    venue: 'Arena',
    startsAt: new Date('2027-05-01T19:00:00.000Z'),
  },
  tickets: 2,
  unitPrice: 5000,
  totalPrice: 10000,
  status: 'confirmed',
  idempotencyKey: '11111111-1111-4111-8111-111111111111',
  bookedAt: new Date('2026-12-12T10:00:00.000Z'),
};

describe('BookingService (unit)', () => {
  it('returns 201 and invalidates catalog cache on a new booking', async () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const bookTicketsTransaction = vi.fn().mockResolvedValue({
      booking: sampleBooking,
      deduplicated: false,
    });
    const repo: BookingRepository = { bookTicketsTransaction };
    const onCatalogMutated = vi.fn();

    const service = new BookingService({
      bookingRepository: repo,
      clock,
      onCatalogMutated,
    });

    const result = await service.bookTickets({
      userId: 'user-1',
      eventId: 'event-1',
      tickets: 2,
      idempotencyKey: sampleBooking.idempotencyKey,
    });

    expect(result).toEqual({ booking: sampleBooking, statusCode: 201 });
    expect(bookTicketsTransaction).toHaveBeenCalledWith({
      userId: 'user-1',
      eventId: 'event-1',
      tickets: 2,
      idempotencyKey: sampleBooking.idempotencyKey,
      now: clock.now(),
    });
    expect(onCatalogMutated).toHaveBeenCalledTimes(1);
  });

  it('returns 200 without invalidating catalog cache on idempotent retry', async () => {
    const repo: BookingRepository = {
      bookTicketsTransaction: vi.fn().mockResolvedValue({
        booking: sampleBooking,
        deduplicated: true,
      }),
    };
    const onCatalogMutated = vi.fn();

    const service = new BookingService({ bookingRepository: repo, onCatalogMutated });

    const result = await service.bookTickets({
      userId: 'user-1',
      eventId: 'event-1',
      tickets: 2,
      idempotencyKey: sampleBooking.idempotencyKey,
    });

    expect(result).toEqual({ booking: sampleBooking, statusCode: 200 });
    expect(onCatalogMutated).not.toHaveBeenCalled();
  });
});
