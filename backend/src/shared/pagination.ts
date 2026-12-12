import mongoose from 'mongoose';
import { BadRequestError } from './errors.js';

export interface DateIdCursor {
  startsAt: Date;
  id: string;
}

export interface PriceIdCursor {
  price: number;
  id: string;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export function encodeDateIdCursor(startsAt: Date, id: string): string {
  const payload = JSON.stringify({ s: startsAt.toISOString(), id });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodeDateIdCursor(cursor: string): DateIdCursor {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as { s?: unknown; id?: unknown };
    if (typeof parsed.s !== 'string' || typeof parsed.id !== 'string') {
      throw new Error('Invalid cursor shape');
    }
    const startsAt = new Date(parsed.s);
    if (Number.isNaN(startsAt.getTime()) || !mongoose.Types.ObjectId.isValid(parsed.id)) {
      throw new Error('Invalid cursor values');
    }
    return { startsAt, id: parsed.id };
  } catch {
    throw new BadRequestError('Invalid pagination cursor', 'INVALID_CURSOR');
  }
}

export function encodePriceIdCursor(price: number, id: string): string {
  const payload = JSON.stringify({ p: price, id });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodePriceIdCursor(cursor: string): PriceIdCursor {
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as { p?: unknown; id?: unknown };
    if (
      typeof parsed.p !== 'number' ||
      !Number.isInteger(parsed.p) ||
      parsed.p < 0 ||
      typeof parsed.id !== 'string' ||
      !mongoose.Types.ObjectId.isValid(parsed.id)
    ) {
      throw new Error('Invalid price cursor');
    }
    return { price: parsed.p, id: parsed.id };
  } catch {
    throw new BadRequestError('Invalid pagination cursor', 'INVALID_CURSOR');
  }
}

export function buildPaginatedResult<T>(
  rows: T[],
  limit: number,
  getCursor: (lastItem: T) => string,
): PaginatedResult<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];
  const nextCursor = hasMore && lastItem ? getCursor(lastItem) : null;
  return { items, nextCursor, hasMore };
}
