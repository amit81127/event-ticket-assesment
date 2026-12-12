import { describe, expect, it, vi } from 'vitest';
import type {
  BookingRecord,
  BookingRepository,
} from '../../src/modules/bookings/booking.repository.js';
import { BookingService } from '../../src/modules/bookings/booking.service.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { ForbiddenError, NotFoundError } from '../../src/shared/errors.js';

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

function createStubBookingRepo(overrides: Partial<BookingRepository> = {}): BookingRepository {
  return {
    bookTicketsTransaction: vi.fn(),
    findById: vi.fn(),
    findByUser: vi.fn(),
    findByEvent: vi.fn(),
    findAllAudit: vi.fn(),
    cancelByOwnerTransaction: vi.fn(),
    cancelAllForEventTransaction: vi.fn(),
    ...overrides,
  };
}

describe('BookingService (unit)', () => {
  it('returns 201 and invalidates catalog cache on a new booking', async () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const bookTicketsTransaction = vi.fn().mockResolvedValue({
      booking: sampleBooking,
      deduplicated: false,
    });
    const repo = createStubBookingRepo({ bookTicketsTransaction });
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
    const repo = createStubBookingRepo({
      bookTicketsTransaction: vi.fn().mockResolvedValue({
        booking: sampleBooking,
        deduplicated: true,
      }),
    });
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

  it('enforces owner or admin access on getBookingById', async () => {
    const repo = createStubBookingRepo({
      findById: vi.fn().mockResolvedValueOnce(sampleBooking).mockResolvedValueOnce(null),
    });
    const service = new BookingService({ bookingRepository: repo });

    await expect(
      service.getBookingById('booking-1', { id: 'other-user', role: 'user' }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Next call returns null -> 404
    await expect(
      service.getBookingById('missing', { id: 'user-1', role: 'user' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('invalidates catalog cache on cancelBooking and cancelEventBookings', async () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const cancelByOwnerTransaction = vi
      .fn()
      .mockResolvedValue({ ...sampleBooking, status: 'cancelled' });
    const cancelAllForEventTransaction = vi
      .fn()
      .mockResolvedValueOnce({ cancelledCount: 2, restoredSeats: 4 })
      .mockResolvedValueOnce({ cancelledCount: 0, restoredSeats: 0 });
    const repo = createStubBookingRepo({
      cancelByOwnerTransaction,
      cancelAllForEventTransaction,
    });
    const onCatalogMutated = vi.fn();
    const service = new BookingService({ bookingRepository: repo, clock, onCatalogMutated });

    await service.cancelBooking('booking-1', 'user-1');
    expect(onCatalogMutated).toHaveBeenCalledTimes(1);

    await service.cancelEventBookings('event-1');
    expect(onCatalogMutated).toHaveBeenCalledTimes(2);

    // 0 cancelled -> no unnecessary cache clear
    await service.cancelEventBookings('event-1');
    expect(onCatalogMutated).toHaveBeenCalledTimes(2);
  });
});
