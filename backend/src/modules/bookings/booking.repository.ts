import { isValidObjectId, Types } from 'mongoose';
import { withTransactionRetry } from '../../shared/db.js';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  UnprocessableEntityError,
} from '../../shared/errors.js';
import { EventModel } from '../events/event.model.js';
import {
  BookingModel,
  type BookingDocument,
  type BookingStatus,
  type EventSnapshot,
} from './booking.model.js';

export interface BookingRecord {
  id: string;
  userId: string;
  eventId: string;
  eventSnapshot: EventSnapshot;
  tickets: number;
  unitPrice: number;
  totalPrice: number;
  status: BookingStatus;
  idempotencyKey?: string;
  bookedAt: Date;
  cancelledAt?: Date;
}

export interface BookTicketsTxInput {
  userId: string;
  eventId: string;
  tickets: number;
  idempotencyKey?: string;
  now: Date;
}

export interface BookTicketsTxResult {
  booking: BookingRecord;
  deduplicated: boolean;
}

export interface BookingRepository {
  bookTicketsTransaction(input: BookTicketsTxInput): Promise<BookTicketsTxResult>;
}

const BOOKING_PROJECTION =
  '_id userId eventId eventSnapshot tickets unitPrice totalPrice status idempotencyKey bookedAt cancelledAt';

class EventConditionUnmetError extends Error {
  constructor() {
    super('Event condition unmet');
  }
}

class DuplicateIdempotencyError extends Error {
  constructor() {
    super('Duplicate idempotency key');
  }
}

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}

function toBookingRecord(doc: BookingDocument): BookingRecord {
  return {
    id: doc._id.toString(),
    userId: doc.userId.toString(),
    eventId: doc.eventId.toString(),
    eventSnapshot: {
      code: doc.eventSnapshot.code,
      name: doc.eventSnapshot.name,
      venue: doc.eventSnapshot.venue,
      startsAt: doc.eventSnapshot.startsAt,
    },
    tickets: doc.tickets,
    unitPrice: doc.unitPrice,
    totalPrice: doc.totalPrice,
    status: doc.status,
    ...(doc.idempotencyKey !== undefined ? { idempotencyKey: doc.idempotencyKey } : {}),
    bookedAt: doc.bookedAt,
    ...(doc.cancelledAt !== undefined ? { cancelledAt: doc.cancelledAt } : {}),
  };
}

export class MongooseBookingRepository implements BookingRepository {
  async bookTicketsTransaction(input: BookTicketsTxInput): Promise<BookTicketsTxResult> {
    if (!isValidObjectId(input.userId)) {
      throw new UnauthorizedError('Authentication required');
    }
    if (!isValidObjectId(input.eventId)) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    try {
      const booking = await withTransactionRetry(async (session) => {
        const decremented = await EventModel.findOneAndUpdate(
          {
            _id: input.eventId,
            isArchived: false,
            availableSeats: { $gte: input.tickets },
            startsAt: { $gt: input.now },
          },
          { $inc: { availableSeats: -input.tickets } },
          { new: true, session },
        )
          .select('price code name venue startsAt')
          .lean()
          .exec();

        if (!decremented) {
          throw new EventConditionUnmetError();
        }

        try {
          const [created] = await BookingModel.create(
            [
              {
                userId: new Types.ObjectId(input.userId),
                eventId: new Types.ObjectId(input.eventId),
                eventSnapshot: {
                  code: decremented.code,
                  name: decremented.name,
                  venue: decremented.venue,
                  startsAt: decremented.startsAt,
                },
                tickets: input.tickets,
                unitPrice: decremented.price,
                totalPrice: decremented.price * input.tickets,
                status: 'confirmed',
                ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
                bookedAt: input.now,
              },
            ],
            { session },
          );

          if (!created) {
            throw new Error('Failed to persist booking');
          }
          return toBookingRecord(created);
        } catch (err) {
          if (isDuplicateKeyError(err) && input.idempotencyKey) {
            throw new DuplicateIdempotencyError();
          }
          throw err;
        }
      });

      return { booking, deduplicated: false };
    } catch (err) {
      if (err instanceof EventConditionUnmetError) {
        const event = await EventModel.findById(input.eventId)
          .read('primary')
          .select('_id isArchived startsAt availableSeats')
          .lean()
          .exec();

        if (!event) {
          throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
        }
        if (event.isArchived) {
          throw new UnprocessableEntityError('Event is archived', 'EVENT_ARCHIVED');
        }
        if (event.startsAt.getTime() <= input.now.getTime()) {
          throw new UnprocessableEntityError('Event has already started', 'EVENT_STARTED');
        }
        throw new ConflictError('Not enough seats available', 'INSUFFICIENT_SEATS');
      }

      if (err instanceof DuplicateIdempotencyError && input.idempotencyKey) {
        const existingDoc = await BookingModel.findOne({
          userId: input.userId,
          idempotencyKey: input.idempotencyKey,
        })
          .read('primary')
          .select(BOOKING_PROJECTION)
          .lean()
          .exec();

        if (!existingDoc) {
          throw new ConflictError('Booking conflict, please retry', 'BOOKING_CONFLICT');
        }

        const existing = toBookingRecord(existingDoc);
        if (existing.eventId !== input.eventId || existing.tickets !== input.tickets) {
          throw new ConflictError(
            'Idempotency-Key already used for a different booking',
            'IDEMPOTENCY_KEY_MISMATCH',
          );
        }

        return { booking: existing, deduplicated: true };
      }

      throw err;
    }
  }
}
