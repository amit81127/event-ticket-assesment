import { z } from 'zod';
import { EVENT_CATEGORIES } from './event.model.js';

export const EVENT_SORT_OPTIONS = ['startsAt', 'price_asc', 'price_desc'] as const;
export type EventSortOption = (typeof EVENT_SORT_OPTIONS)[number];

export const eventListQuerySchema = z
  .object({
    cursor: z.string().trim().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    q: z.string().trim().min(1).max(100).optional(),
    category: z.enum(EVENT_CATEGORIES).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    sort: z.enum(EVENT_SORT_OPTIONS).default('startsAt'),
  })
  .strict()
  .refine(
    (data) =>
      data.minPrice === undefined || data.maxPrice === undefined || data.minPrice <= data.maxPrice,
    { error: 'minPrice must be less than or equal to maxPrice', path: ['minPrice'] },
  )
  .refine((data) => data.from === undefined || data.to === undefined || data.from <= data.to, {
    error: 'from must be less than or equal to to',
    path: ['from'],
  });

export const eventIdParamSchema = z
  .object({
    id: z.string().trim().min(1),
  })
  .strict();

export const createEventSchema = z
  .object({
    code: z.string().trim().min(1).max(32),
    name: z.string().trim().min(1).max(200),
    venue: z.string().trim().min(1).max(200),
    category: z.enum(EVENT_CATEGORIES),
    startsAt: z.coerce.date(),
    price: z.number().int().min(0),
    totalSeats: z.number().int().min(1),
    imageUrl: z.url().trim().max(2048).optional(),
  })
  .strict();

export const updateEventSchema = z
  .object({
    version: z.number().int().min(1),
    code: z.string().trim().min(1).max(32).optional(),
    name: z.string().trim().min(1).max(200).optional(),
    venue: z.string().trim().min(1).max(200).optional(),
    category: z.enum(EVENT_CATEGORIES).optional(),
    startsAt: z.coerce.date().optional(),
    price: z.number().int().min(0).optional(),
    totalSeats: z.number().int().min(1).optional(),
    imageUrl: z.union([z.url().trim().max(2048), z.literal('')]).optional(),
  })
  .strict();

export const addSeatsSchema = z
  .object({
    seats: z.number().int().min(1),
  })
  .strict();

export type EventListQuery = z.infer<typeof eventListQuerySchema>;
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type AddSeatsInput = z.infer<typeof addSeatsSchema>;
