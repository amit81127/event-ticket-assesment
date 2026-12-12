import { apiGet, apiPost } from './client';
import type {
  AdminBookingAuditRecord,
  BookingRecord,
  BookingStatus,
  PaginatedResponse,
} from './types';

export interface MyBookingsParams {
  cursor?: string;
  limit?: number;
  status?: BookingStatus;
}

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

export function fetchMyBookings(
  params: MyBookingsParams = {},
): Promise<PaginatedResponse<BookingRecord>> {
  return apiGet<PaginatedResponse<BookingRecord>>('/bookings/me', {
    params: {
      ...(params.cursor ? { cursor: params.cursor } : {}),
      ...(params.limit !== undefined ? { limit: params.limit } : {}),
      ...(params.status ? { status: params.status } : {}),
    },
  });
}

export async function fetchBookingById(bookingId: string): Promise<BookingRecord> {
  const data = await apiGet<{ booking: BookingRecord }>(`/bookings/${bookingId}`);
  return data.booking;
}

export async function cancelBooking(bookingId: string): Promise<BookingRecord> {
  const data = await apiPost<{ booking: BookingRecord }>(`/bookings/${bookingId}/cancel`);
  return data.booking;
}

export function fetchEventBookings(
  eventId: string,
  params: MyBookingsParams = {},
): Promise<PaginatedResponse<BookingRecord>> {
  return apiGet<PaginatedResponse<BookingRecord>>(`/events/${eventId}/bookings`, {
    params: {
      ...(params.cursor ? { cursor: params.cursor } : {}),
      ...(params.limit !== undefined ? { limit: params.limit } : {}),
      ...(params.status ? { status: params.status } : {}),
    },
  });
}

export function cancelEventBookings(
  eventId: string,
): Promise<{ cancelledCount: number; restoredSeats: number }> {
  return apiPost<{ cancelledCount: number; restoredSeats: number }>(
    `/events/${eventId}/cancel-bookings`,
  );
}

export function fetchAdminBookingAudit(
  params: MyBookingsParams = {},
): Promise<PaginatedResponse<AdminBookingAuditRecord>> {
  return apiGet<PaginatedResponse<AdminBookingAuditRecord>>('/bookings/audit', {
    params: {
      ...(params.cursor ? { cursor: params.cursor } : {}),
      ...(params.limit !== undefined ? { limit: params.limit } : {}),
      ...(params.status ? { status: params.status } : {}),
    },
  });
}
