import { z } from 'zod';
import { BOOKING_STATUSES } from './booking.model.js';

export const bookEventSchema = z
  .object({
    tickets: z.number().int().min(1, 'tickets must be at least 1'),
  })
  .strict();

export const idempotencyKeySchema = z.string().uuid('Idempotency-Key must be a valid UUID');

export const bookingIdParamSchema = z
  .object({
    id: z.string().trim().min(1),
  })
  .strict();

export const bookingListQuerySchema = z
  .object({
    cursor: z.string().trim().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    status: z.enum(BOOKING_STATUSES).optional(),
  })
  .strict();

export type BookEventInput = z.infer<typeof bookEventSchema>;
export type BookingListQuery = z.infer<typeof bookingListQuerySchema>;
