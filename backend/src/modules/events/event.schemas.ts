import { z } from 'zod';
import { EVENT_CATEGORIES } from './event.model.js';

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
  })
  .strict()
  .refine(
    (data) =>
      data.minPrice === undefined || data.maxPrice === undefined || data.minPrice <= data.maxPrice,
    { message: 'minPrice must be less than or equal to maxPrice', path: ['minPrice'] },
  )
  .refine((data) => data.from === undefined || data.to === undefined || data.from <= data.to, {
    message: 'from must be less than or equal to to',
    path: ['from'],
  });

export const eventIdParamSchema = z
  .object({
    id: z.string().trim().min(1),
  })
  .strict();

export type EventListQuery = z.infer<typeof eventListQuerySchema>;
