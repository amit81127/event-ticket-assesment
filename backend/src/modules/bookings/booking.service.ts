import { systemClock, type Clock } from '../../shared/clock.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors.js';
import type { UserRole } from '../../shared/middleware/auth.js';
import { decodeDateIdCursor, type PaginatedResult } from '../../shared/pagination.js';
import type {
  AdminBookingAuditRecord,
  BookingRecord,
  BookingRepository,
  CancelAllForEventResult,
} from './booking.repository.js';
import type { BookingListQuery } from './booking.schemas.js';

export interface BookingServiceOptions {
  bookingRepository: BookingRepository;
  clock?: Clock;
  onCatalogMutated?: () => void;
}

export interface BookTicketsInput {
  userId: string;
  eventId: string;
  tickets: number;
  idempotencyKey?: string;
}

export interface BookTicketsResult {
  booking: BookingRecord;
  statusCode: 200 | 201;
}

export class BookingService {
  private readonly bookingRepository: BookingRepository;
  private readonly clock: Clock;
  private readonly onCatalogMutated: (() => void) | undefined;

  constructor(options: BookingServiceOptions) {
    this.bookingRepository = options.bookingRepository;
    this.clock = options.clock ?? systemClock;
    this.onCatalogMutated = options.onCatalogMutated;
  }

  async bookTickets(input: BookTicketsInput): Promise<BookTicketsResult> {
    const result = await this.bookingRepository.bookTicketsTransaction({
      userId: input.userId,
      eventId: input.eventId,
      tickets: input.tickets,
      ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
      now: this.clock.now(),
    });

    if (!result.deduplicated) {
      this.onCatalogMutated?.();
    }

    return {
      booking: result.booking,
      statusCode: result.deduplicated ? 200 : 201,
    };
  }

  async getMyBookings(
    userId: string,
    query: BookingListQuery,
  ): Promise<PaginatedResult<BookingRecord>> {
    const decodedCursor = query.cursor ? decodeDateIdCursor(query.cursor) : undefined;
    return this.bookingRepository.findByUser(userId, {
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(decodedCursor !== undefined ? { cursor: decodedCursor } : {}),
      limit: query.limit,
    });
  }

  async getBookingById(
    bookingId: string,
    requester: { id: string; role: UserRole },
  ): Promise<BookingRecord> {
    const booking = await this.bookingRepository.findById(bookingId);
    if (!booking) {
      throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
    }
    if (booking.userId !== requester.id && requester.role !== 'admin') {
      throw new ForbiddenError('Not authorized to view this booking', 'FORBIDDEN');
    }
    return booking;
  }

  async getEventBookings(
    eventId: string,
    query: BookingListQuery,
  ): Promise<PaginatedResult<BookingRecord>> {
    const decodedCursor = query.cursor ? decodeDateIdCursor(query.cursor) : undefined;
    return this.bookingRepository.findByEvent(eventId, {
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(decodedCursor !== undefined ? { cursor: decodedCursor } : {}),
      limit: query.limit,
    });
  }

  async getAuditLog(query: BookingListQuery): Promise<PaginatedResult<AdminBookingAuditRecord>> {
    const decodedCursor = query.cursor ? decodeDateIdCursor(query.cursor) : undefined;
    return this.bookingRepository.findAllAudit({
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(decodedCursor !== undefined ? { cursor: decodedCursor } : {}),
      limit: query.limit,
    });
  }

  async cancelBooking(bookingId: string, userId: string): Promise<BookingRecord> {
    const cancelled = await this.bookingRepository.cancelByOwnerTransaction({
      bookingId,
      userId,
      now: this.clock.now(),
    });
    this.onCatalogMutated?.();
    return cancelled;
  }

  async cancelEventBookings(eventId: string): Promise<CancelAllForEventResult> {
    const result = await this.bookingRepository.cancelAllForEventTransaction({
      eventId,
      now: this.clock.now(),
    });
    if (result.cancelledCount > 0) {
      this.onCatalogMutated?.();
    }
    return result;
  }
}
