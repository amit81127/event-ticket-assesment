import { isValidObjectId, Types, type FilterQuery } from 'mongoose';
import {
  buildPaginatedResult,
  encodeDateIdCursor,
  type DateIdCursor,
  type PaginatedResult,
} from '../../shared/pagination.js';
import { EventModel, type EventCategory, type EventDocument } from './event.model.js';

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
  cursor?: DateIdCursor;
  limit: number;
}

export interface EventRepository {
  findUpcoming(filters: EventListFilters): Promise<PaginatedResult<PublicEvent>>;
  findPublicById(id: string): Promise<PublicEvent | null>;
}

const PUBLIC_EVENT_PROJECTION =
  '_id code name venue category startsAt price totalSeats availableSeats version';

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
    version: doc.version,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class MongooseEventRepository implements EventRepository {
  async findUpcoming(filters: EventListFilters): Promise<PaginatedResult<PublicEvent>> {
    const conditions: FilterQuery<EventDocument>[] = [{ isArchived: false }];

    const effectiveFrom =
      filters.from && filters.from.getTime() > filters.now.getTime() ? filters.from : filters.now;

    const startsAtRange: { $gt?: Date; $gte?: Date; $lte?: Date } =
      filters.from && filters.from.getTime() > filters.now.getTime()
        ? { $gte: effectiveFrom }
        : { $gt: effectiveFrom };

    if (filters.to) {
      startsAtRange.$lte = filters.to;
    }
    conditions.push({ startsAt: startsAtRange });

    if (filters.category) {
      conditions.push({ category: filters.category });
    }

    if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
      const priceRange: { $gte?: number; $lte?: number } = {};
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
      conditions.push({ $or: [{ name: regex }, { venue: regex }] });
    }

    if (filters.cursor) {
      const cursorId = new Types.ObjectId(filters.cursor.id);
      conditions.push({
        $or: [
          { startsAt: { $gt: filters.cursor.startsAt } },
          { startsAt: filters.cursor.startsAt, _id: { $gt: cursorId } },
        ],
      });
    }

    const filter: FilterQuery<EventDocument> =
      conditions.length === 1 && conditions[0] ? conditions[0] : { $and: conditions };

    const docs = await EventModel.find(filter)
      .read('primaryPreferred')
      .select(PUBLIC_EVENT_PROJECTION)
      .sort({ startsAt: 1, _id: 1 })
      .limit(filters.limit + 1)
      .lean()
      .exec();

    const mapped = docs.map(toPublicEvent);
    return buildPaginatedResult(mapped, filters.limit, (last) =>
      encodeDateIdCursor(last.startsAt, last.id),
    );
  }

  async findPublicById(id: string): Promise<PublicEvent | null> {
    if (!isValidObjectId(id)) {
      return null;
    }
    const doc = await EventModel.findOne({ _id: id, isArchived: false })
      .read('primary')
      .select(PUBLIC_EVENT_PROJECTION)
      .lean()
      .exec();
    return doc ? toPublicEvent(doc) : null;
  }
}
