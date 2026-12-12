import { z } from 'zod';

export const bookEventSchema = z
  .object({
    tickets: z.number().int().min(1, 'tickets must be at least 1'),
  })
  .strict();

export const idempotencyKeySchema = z.string().uuid('Idempotency-Key must be a valid UUID');

export type BookEventInput = z.infer<typeof bookEventSchema>;
