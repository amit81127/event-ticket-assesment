import { systemClock, type Clock } from '../../shared/clock.js';
import type { BookingRecord, BookingRepository } from './booking.repository.js';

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
}
