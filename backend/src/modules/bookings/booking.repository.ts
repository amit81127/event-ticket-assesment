import mongoose, { type QueryFilter } from 'mongoose';
import { withTransactionRetry } from '../../shared/db.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  UnprocessableEntityError,
} from '../../shared/errors.js';
import {
  buildPaginatedResult,
  encodeDateIdCursor,
  type DateIdCursor,
  type PaginatedResult,
} from '../../shared/pagination.js';
import { EventModel } from '../events/event.model.js';
import type { UserRole } from '../../shared/middleware/auth.js';
import { UserModel } from '../users/user.model.js';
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

export interface AdminBookingAuditRecord extends BookingRecord {
  userEmail?: string;
  userRole?: UserRole;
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

export interface BookingListOptions {
  status?: BookingStatus;
  cursor?: DateIdCursor;
  limit: number;
}

export interface CancelByOwnerInput {
  bookingId: string;
  userId: string;
  now: Date;
}

export interface CancelAllForEventInput {
  eventId: string;
  now: Date;
}

export interface CancelAllForEventResult {
  cancelledCount: number;
  restoredSeats: number;
}

export interface BookingRepository {
  bookTicketsTransaction(input: BookTicketsTxInput): Promise<BookTicketsTxResult>;
  findById(id: string): Promise<BookingRecord | null>;
  findByUser(userId: string, options: BookingListOptions): Promise<PaginatedResult<BookingRecord>>;
  findByEvent(
    eventId: string,
    options: BookingListOptions,
  ): Promise<PaginatedResult<BookingRecord>>;
  findAllAudit(options: BookingListOptions): Promise<PaginatedResult<AdminBookingAuditRecord>>;
  cancelByOwnerTransaction(input: CancelByOwnerInput): Promise<BookingRecord>;
  cancelAllForEventTransaction(input: CancelAllForEventInput): Promise<CancelAllForEventResult>;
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
    if (!mongoose.isValidObjectId(input.userId)) {
      throw new UnauthorizedError('Authentication required');
    }
    if (!mongoose.isValidObjectId(input.eventId)) {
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
          { returnDocument: 'after', session },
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
                userId: new mongoose.Types.ObjectId(input.userId),
                eventId: new mongoose.Types.ObjectId(input.eventId),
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
                // Mongoose 9 maps Date schema fields to compile-time NativeDate
                // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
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

  async findById(id: string): Promise<BookingRecord | null> {
    if (!mongoose.isValidObjectId(id)) {
      return null;
    }
    const doc = await BookingModel.findById(id)
      .read('primary')
      .select(BOOKING_PROJECTION)
      .lean()
      .exec();
    return doc ? toBookingRecord(doc) : null;
  }

  private async queryPaginatedBookings(
    baseFilter: QueryFilter<BookingDocument>,
    options: BookingListOptions,
  ): Promise<PaginatedResult<BookingRecord>> {
    const conditions: QueryFilter<BookingDocument>[] = [baseFilter];
    if (options.status) {
      conditions.push({ status: options.status });
    }
    if (options.cursor) {
      const cursorId = new mongoose.Types.ObjectId(options.cursor.id);
      conditions.push({
        $or: [
          { bookedAt: { $lt: options.cursor.startsAt } },
          { bookedAt: options.cursor.startsAt, _id: { $lt: cursorId } },
        ],
      });
    }

    const filter: QueryFilter<BookingDocument> =
      conditions.length === 1 && conditions[0] ? conditions[0] : { $and: conditions };

    const docs = await BookingModel.find(filter)
      .read('primary')
      .select(BOOKING_PROJECTION)
      .sort({ bookedAt: -1, _id: -1 })
      .limit(options.limit + 1)
      .lean()
      .exec();

    const mapped = docs.map(toBookingRecord);
    return buildPaginatedResult(mapped, options.limit, (last) =>
      encodeDateIdCursor(last.bookedAt, last.id),
    );
  }

  async findByUser(
    userId: string,
    options: BookingListOptions,
  ): Promise<PaginatedResult<BookingRecord>> {
    if (!mongoose.isValidObjectId(userId)) {
      return { items: [], nextCursor: null, hasMore: false };
    }
    return this.queryPaginatedBookings({ userId: new mongoose.Types.ObjectId(userId) }, options);
  }

  async findByEvent(
    eventId: string,
    options: BookingListOptions,
  ): Promise<PaginatedResult<BookingRecord>> {
    if (!mongoose.isValidObjectId(eventId)) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    const eventExists = await EventModel.exists({ _id: eventId }).exec();
    if (!eventExists) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    return this.queryPaginatedBookings({ eventId: new mongoose.Types.ObjectId(eventId) }, options);
  }

  async findAllAudit(
    options: BookingListOptions,
  ): Promise<PaginatedResult<AdminBookingAuditRecord>> {
    const page = await this.queryPaginatedBookings({}, options);
    if (page.items.length === 0) {
      return {
        items: [],
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
      };
    }

    const uniqueUserObjectIds: mongoose.Types.ObjectId[] = [];
    const seenIds = new Set<string>();
    for (const item of page.items) {
      if (!seenIds.has(item.userId) && mongoose.isValidObjectId(item.userId)) {
        seenIds.add(item.userId);
        uniqueUserObjectIds.push(new mongoose.Types.ObjectId(item.userId));
      }
    }

    const users =
      uniqueUserObjectIds.length > 0
        ? await UserModel.find({ _id: { $in: uniqueUserObjectIds } })
            .read('primary')
            .select('_id email role')
            .lean()
            .exec()
        : [];

    const userMap = new Map<string, { email: string; role: UserRole }>();
    for (const user of users) {
      userMap.set(user._id.toString(), { email: user.email, role: user.role });
    }

    return {
      items: page.items.map((item) => {
        const userInfo = userMap.get(item.userId);
        return {
          ...item,
          ...(userInfo ? { userEmail: userInfo.email, userRole: userInfo.role } : {}),
        };
      }),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  async cancelByOwnerTransaction(input: CancelByOwnerInput): Promise<BookingRecord> {
    if (!mongoose.isValidObjectId(input.bookingId)) {
      throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
    }

    return withTransactionRetry(async (session) => {
      const existing = await BookingModel.findById(input.bookingId)
        .session(session)
        .select(BOOKING_PROJECTION)
        .lean()
        .exec();

      if (!existing) {
        throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
      }
      if (existing.userId.toString() !== input.userId) {
        throw new ForbiddenError('Only the booking owner can cancel this booking', 'FORBIDDEN');
      }
      if (existing.status === 'cancelled') {
        throw new ConflictError('Booking is already cancelled', 'BOOKING_ALREADY_CANCELLED');
      }

      const event = await EventModel.findById(existing.eventId)
        .session(session)
        .select('startsAt')
        .lean()
        .exec();
      const startsAt = event?.startsAt ?? existing.eventSnapshot.startsAt;
      if (startsAt.getTime() <= input.now.getTime()) {
        throw new UnprocessableEntityError(
          'Cannot cancel booking after event has started',
          'EVENT_STARTED',
        );
      }

      const updated = await BookingModel.findOneAndUpdate(
        {
          _id: input.bookingId,
          userId: input.userId,
          status: 'confirmed',
        },
        {
          $set: {
            status: 'cancelled',
            cancelledAt: input.now,
          },
        },
        { returnDocument: 'after', session },
      )
        .select(BOOKING_PROJECTION)
        .lean()
        .exec();

      if (!updated) {
        throw new ConflictError('Booking is already cancelled', 'BOOKING_ALREADY_CANCELLED');
      }

      await EventModel.updateOne(
        { _id: existing.eventId },
        { $inc: { availableSeats: existing.tickets } },
        { session },
      ).exec();

      return toBookingRecord(updated);
    });
  }

  async cancelAllForEventTransaction(
    input: CancelAllForEventInput,
  ): Promise<CancelAllForEventResult> {
    if (!mongoose.isValidObjectId(input.eventId)) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    return withTransactionRetry(async (session) => {
      const event = await EventModel.findById(input.eventId)
        .session(session)
        .select('_id')
        .lean()
        .exec();
      if (!event) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }

      const confirmed = await BookingModel.find({
        eventId: input.eventId,
        status: 'confirmed',
      })
        .session(session)
        .select('_id tickets')
        .lean()
        .exec();

      if (confirmed.length === 0) {
        return { cancelledCount: 0, restoredSeats: 0 };
      }

      const restoredSeats = confirmed.reduce((sum, item) => sum + item.tickets, 0);
      await BookingModel.updateMany(
        { _id: { $in: confirmed.map((item) => item._id) }, status: 'confirmed' },
        { $set: { status: 'cancelled', cancelledAt: input.now } },
        { session },
      ).exec();

      await EventModel.updateOne(
        { _id: input.eventId },
        { $inc: { availableSeats: restoredSeats } },
        { session },
      ).exec();

      return {
        cancelledCount: confirmed.length,
        restoredSeats,
      };
    });
  }
}
