import { apiPost } from './client';
import type { BookingRecord } from './types';

export async function bookEvent(
  eventId: string,
  tickets: number,
  idempotencyKey: string,
): Promise<BookingRecord> {
  const data = await apiPost<{ booking: BookingRecord }>(
    `/events/${eventId}/book`,
    { tickets },
    { idempotencyKey },
  );
  return data.booking;
}
