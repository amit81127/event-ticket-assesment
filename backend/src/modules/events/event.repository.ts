
import mongoose, {
  type ClientSession,
  type FilterQuery,
} from 'mongoose';

import { withTransactionRetry } from '../../shared/db.js';
import { ConflictError } from '../../shared/errors.js';

import {
  buildPaginatedResult,
  encodeDateIdCursor,
  encodePriceIdCursor,
  type DateIdCursor,
  type PaginatedResult,
  type PriceIdCursor,
} from '../../shared/pagination.js';

import { BookingModel } from '../bookings/booking.model.js';
import {
  EventModel,
  type EventCategory,
  type EventDocument,
} from './event.model.js';

import type { EventSortOption } from './event.schemas.js';

export interface PublicEvent {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: Date;
  price: number;
  totalSeats: number;
  availableSeats: number;
  imageUrl?: string;
  version: number;
}

export interface EventListFilters {
  q?: string;
  category?: EventCategory;
  from?: Date;
  to?: Date;
  minPrice?: number;
  maxPrice?: number;
  now: Date;
  sort?: EventSortOption;
  cursor?: DateIdCursor;
  priceCursor?: PriceIdCursor;
  limit: number;
}

export interface CreateEventRecordInput {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: Date;
  price: number;
  totalSeats: number;
  imageUrl?: string;
}

export interface UpdateEventRecordInput {
  version: number;
  code?: string;
  name?: string;
  venue?: string;
  category?: EventCategory;
  startsAt?: Date;
  price?: number;
  totalSeats?: number;
  imageUrl?: string;
}

export type UpdateEventRepoResult =
  | { status: 'updated'; event: PublicEvent }
  | { status: 'not_found' }
  | { status: 'version_conflict' }
  | { status: 'seats_below_sold'; soldSeats: number };

export type DeleteOrArchiveResult =
  | 'deleted'
  | 'archived'
  | 'not_found'
  | 'has_confirmed_bookings';

export interface EventRepository {
  findUpcoming(
    filters: EventListFilters,
  ): Promise<PaginatedResult<PublicEvent>>;

  findPublicById(id: string): Promise<PublicEvent | null>;

  create(input: CreateEventRecordInput): Promise<PublicEvent>;

  updateWithVersion(
    id: string,
    input: UpdateEventRecordInput,
  ): Promise<UpdateEventRepoResult>;

  addSeats(
    id: string,
    seats: number,
  ): Promise<PublicEvent | null>;

  deleteOrArchive(id: string): Promise<DeleteOrArchiveResult>;
}

const PUBLIC_EVENT_PROJECTION =
  '_id code name venue category startsAt price totalSeats availableSeats imageUrl version';

function toPublicEvent(
  doc: Pick<
    EventDocument,
    | '_id'
    | 'code'
    | 'name'
    | 'venue'
    | 'category'
    | 'startsAt'
    | 'price'
    | 'totalSeats'
    | 'availableSeats'
    | 'imageUrl'
    | 'version'
  >,
): PublicEvent {
  return {
    id: doc._id.toString(),
    code: doc.code,
    name: doc.name,
    venue: doc.venue,
    category: doc.category,
    startsAt: doc.startsAt,
    price: doc.price,
    totalSeats: doc.totalSeats,
    availableSeats: doc.availableSeats,
    ...(doc.imageUrl ? { imageUrl: doc.imageUrl } : {}),
    version: doc.version,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 11000
  );
}

interface ConditionalUpdateParams {
  expectedVersion?: number;
  seatDelta?: number;
  fields?: Partial<
    Pick<
      EventDocument,
      | 'code'
      | 'name'
      | 'venue'
      | 'category'
      | 'startsAt'
      | 'price'
      | 'imageUrl'
    >
  >;
  session?: ClientSession;
}

export class MongooseEventRepository implements EventRepository {
  async findUpcoming(
    filters: EventListFilters,
  ): Promise<PaginatedResult<PublicEvent>> {
    const conditions: FilterQuery<EventDocument>[] = [
      { isArchived: false },
    ];

    const effectiveFrom =
      filters.from &&
        filters.from.getTime() > filters.now.getTime()
        ? filters.from
        : filters.now;

    const startsAtRange: {
      $gt?: Date;
      $gte?: Date;
      $lte?: Date;
    } =
      filters.from &&
        filters.from.getTime() > filters.now.getTime()
        ? { $gte: effectiveFrom }
        : { $gt: effectiveFrom };

    if (filters.to) {
      startsAtRange.$lte = filters.to;
    }

    conditions.push({ startsAt: startsAtRange });

    if (filters.category) {
      conditions.push({ category: filters.category });
    }

    if (
      filters.minPrice !== undefined ||
      filters.maxPrice !== undefined
    ) {
      const priceRange: {
        $gte?: number;
        $lte?: number;
      } = {};

      if (filters.minPrice !== undefined) {
        priceRange.$gte = filters.minPrice;
      }

      if (filters.maxPrice !== undefined) {
        priceRange.$lte = filters.maxPrice;
      }

      conditions.push({ price: priceRange });
    }

    if (filters.q) {
      const regex = new RegExp(escapeRegex(filters.q), 'i');

      conditions.push({
        $or: [
          { name: regex },
          { venue: regex },
          { code: regex },
        ],
      });
    }

    const sortMode: EventSortOption =
      filters.sort ?? 'startsAt';

    if (sortMode === 'price_asc' && filters.priceCursor) {
      const cursorId = new mongoose.Types.ObjectId(
        filters.priceCursor.id,
      );

      conditions.push({
        $or: [
          { price: { $gt: filters.priceCursor.price } },
          {
            price: filters.priceCursor.price,
            _id: { $gt: cursorId },
          },
        ],
      });
    } else if (
      sortMode === 'price_desc' &&
      filters.priceCursor
    ) {
      const cursorId = new mongoose.Types.ObjectId(
        filters.priceCursor.id,
      );

      conditions.push({
        $or: [
          { price: { $lt: filters.priceCursor.price } },
          {
            price: filters.priceCursor.price,
            _id: { $lt: cursorId },
          },
        ],
      });
    } else if (
      sortMode === 'startsAt' &&
      filters.cursor
    ) {
      const cursorId = new mongoose.Types.ObjectId(
        filters.cursor.id,
      );

      conditions.push({
        $or: [
          {
            startsAt: {
              $gt: filters.cursor.startsAt,
            },
          },
          {
            startsAt: filters.cursor.startsAt,
            _id: { $gt: cursorId },
          },
        ],
      });
    }

    const filter: FilterQuery<EventDocument> =
      conditions.length === 1 && conditions[0]
        ? conditions[0]
        : { $and: conditions };

    const sortSpec: Record<string, 1 | -1> =
      sortMode === 'price_asc'
        ? { price: 1, _id: 1 }
        : sortMode === 'price_desc'
          ? { price: -1, _id: -1 }
          : { startsAt: 1, _id: 1 };

    const docs = await EventModel.find(filter)
      .read('primaryPreferred')
      .select(PUBLIC_EVENT_PROJECTION)
      .sort(sortSpec)
      .limit(filters.limit + 1)
      .lean()
      .exec();

    const mapped = docs.map(toPublicEvent);

    return buildPaginatedResult(
      mapped,
      filters.limit,
      (last) =>
        sortMode === 'startsAt'
          ? encodeDateIdCursor(last.startsAt, last.id)
          : encodePriceIdCursor(last.price, last.id),
    );
  }

  async findPublicById(
    id: string,
  ): Promise<PublicEvent | null> {
    if (!mongoose.isValidObjectId(id)) {
      return null;
    }

    const doc = await EventModel.findOne({
      _id: id,
      isArchived: false,
    })
      .read('primary')
      .select(PUBLIC_EVENT_PROJECTION)
      .lean()
      .exec();

    return doc ? toPublicEvent(doc) : null;
  }

  async create(
    input: CreateEventRecordInput,
  ): Promise<PublicEvent> {
    try {
      const doc = await EventModel.create({
        code: input.code,
        name: input.name,
        venue: input.venue,
        category: input.category,
        startsAt: input.startsAt,
        price: input.price,
        totalSeats: input.totalSeats,
        availableSeats: input.totalSeats,
        ...(input.imageUrl
          ? { imageUrl: input.imageUrl }
          : {}),
      });

      return toPublicEvent(doc);
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        throw new ConflictError(
          'Event code already exists',
          'DUPLICATE_EVENT_CODE',
        );
      }

      throw err;
    }
  }

  private async applyConditionalSeatAndFieldUpdate(
    id: string,
    params: ConditionalUpdateParams,
  ): Promise<PublicEvent | null> {
    const seatDelta = params.seatDelta ?? 0;

    const filter: FilterQuery<EventDocument> = {
      _id: id,
      isArchived: false,
      ...(params.expectedVersion !== undefined
        ? { version: params.expectedVersion }
        : {}),
      ...(seatDelta < 0
        ? { availableSeats: { $gte: -seatDelta } }
        : {}),
    };

    const inc: Record<string, number> = {
      version: 1,
    };

    if (seatDelta !== 0) {
      inc['totalSeats'] = seatDelta;
      inc['availableSeats'] = seatDelta;
    }

    const update: Record<string, unknown> = {
      $inc: inc,
    };

    if (
      params.fields &&
      Object.keys(params.fields).length > 0
    ) {
      update['$set'] = params.fields;
    }

    try {
      const updated = await EventModel.findOneAndUpdate(
        filter,
        update,
        {
          returnDocument: 'after',
          runValidators: true,
          ...(params.session
            ? { session: params.session }
            : {}),
        },
      )
        .select(PUBLIC_EVENT_PROJECTION)
        .lean()
        .exec();

      return updated ? toPublicEvent(updated) : null;
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        throw new ConflictError(
          'Event code already exists',
          'DUPLICATE_EVENT_CODE',
        );
      }

      throw err;
    }
  }

  async updateWithVersion(
    id: string,
    input: UpdateEventRecordInput,
  ): Promise<UpdateEventRepoResult> {
    if (!mongoose.isValidObjectId(id)) {
      return { status: 'not_found' };
    }

    const snapshotChanged =
      input.code !== undefined ||
      input.name !== undefined ||
      input.venue !== undefined ||
      input.startsAt !== undefined;

    return withTransactionRetry(async (session) => {
      let seatDelta = 0;

      if (input.totalSeats !== undefined) {
        const current = await EventModel.findOne({
          _id: id,
          isArchived: false,
        })
          .session(session)
          .select('totalSeats availableSeats version')
          .lean()
          .exec();

        if (!current) {
          return { status: 'not_found' };
        }

        if (current.version !== input.version) {
          return { status: 'version_conflict' };
        }

        const soldSeats =
          current.totalSeats - current.availableSeats;

        if (input.totalSeats < soldSeats) {
          return {
            status: 'seats_below_sold',
            soldSeats,
          };
        }

        seatDelta = input.totalSeats - current.totalSeats;
      }

      const fields: ConditionalUpdateParams['fields'] = {
        ...(input.code !== undefined
          ? { code: input.code }
          : {}),
        ...(input.name !== undefined
          ? { name: input.name }
          : {}),
        ...(input.venue !== undefined
          ? { venue: input.venue }
          : {}),
        ...(input.category !== undefined
          ? { category: input.category }
          : {}),
        ...(input.startsAt !== undefined
          ? { startsAt: input.startsAt }
          : {}),
        ...(input.price !== undefined
          ? { price: input.price }
          : {}),
        ...(input.imageUrl !== undefined
          ? { imageUrl: input.imageUrl }
          : {}),
      };

      const updated =
        await this.applyConditionalSeatAndFieldUpdate(
          id,
          {
            expectedVersion: input.version,
            seatDelta,
            fields,
            session,
          },
        );

      if (updated) {
        if (snapshotChanged) {
          await BookingModel.updateMany(
            { eventId: id },
            {
              $set: {
                eventSnapshot: {
                  code: updated.code,
                  name: updated.name,
                  venue: updated.venue,
                  startsAt: updated.startsAt,
                },
              },
            },
            { session },
          ).exec();
        }

        return {
          status: 'updated',
          event: updated,
        };
      }

      const latest = await EventModel.findOne({
        _id: id,
        isArchived: false,
      })
        .session(session)
        .select('totalSeats availableSeats version')
        .lean()
        .exec();

      if (!latest) {
        return { status: 'not_found' };
      }

      if (latest.version !== input.version) {
        return { status: 'version_conflict' };
      }

      const soldSeats =
        latest.totalSeats - latest.availableSeats;

      return {
        status: 'seats_below_sold',
        soldSeats,
      };
    });
  }

  async addSeats(
    id: string,
    seats: number,
  ): Promise<PublicEvent | null> {
    if (!mongoose.isValidObjectId(id)) {
      return null;
    }

    return this.applyConditionalSeatAndFieldUpdate(
      id,
      { seatDelta: seats },
    );
  }

  async deleteOrArchive(
    id: string,
  ): Promise<DeleteOrArchiveResult> {
    if (!mongoose.isValidObjectId(id)) {
      return 'not_found';
    }

    return withTransactionRetry(async (session) => {
      const event = await EventModel.findById(id)
        .session(session)
        .select('_id')
        .lean()
        .exec();

      if (!event) {
        return 'not_found';
      }

      const hasConfirmed = await BookingModel.exists({
        eventId: id,
        status: 'confirmed',
      }).session(session);

      if (hasConfirmed) {
        return 'has_confirmed_bookings';
      }

      const hasAnyBookings = await BookingModel.exists({
        eventId: id,
      }).session(session);

      if (hasAnyBookings) {
        await EventModel.updateOne(
          { _id: id },
          {
            $set: { isArchived: true },
            $inc: { version: 1 },
          },
          { session },
        ).exec();

        return 'archived';
      }

      await EventModel.deleteOne(
        { _id: id },
        { session },
      ).exec();

      return 'deleted';
    });
  }
}
