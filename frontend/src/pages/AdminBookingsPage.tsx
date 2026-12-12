import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { cancelEventBookings, fetchEventBookings } from '../api/bookings.api';
import { fetchEventById } from '../api/events.api';
import type { BookingStatus, PublicEvent } from '../api/types';
import { DeleteEventDialog } from '../components/DeleteEventDialog';
import { AdminLayout } from '../components/AdminLayout';
import { ErrorBanner } from '../components/ErrorBanner';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { formatEventDateTime, formatPriceCents } from '../utils/format';

export function AdminBookingsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<BookingStatus | ''>('');
  const [confirmBulkCancel, setConfirmBulkCancel] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [eventToDelete, setEventToDelete] = useState<PublicEvent | null>(null);

  const eventQuery = useQuery({
    queryKey: ['event', id],
    queryFn: () => fetchEventById(id ?? ''),
    enabled: Boolean(id),
    staleTime: 10_000,
  });

  const bookingsQuery = useInfiniteQuery({
    queryKey: ['bookings', 'event', id, statusFilter],
    queryFn: ({ pageParam }) =>
      fetchEventBookings(id ?? '', {
        limit: 10,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    enabled: Boolean(id),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined,
    staleTime: 10_000,
  });

  const bulkCancelMutation = useMutation({
    mutationFn: (eventId: string) => cancelEventBookings(eventId),
    onSuccess: (result) => {
      setConfirmBulkCancel(false);
      setActionNotice(
        `Cancelled ${String(result.cancelledCount)} confirmed booking${result.cancelledCount === 1 ? '' : 's'} (restored ${String(result.restoredSeats)} seats).`,
      );
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      if (id) {
        void queryClient.invalidateQueries({ queryKey: ['event', id] });
      }
    },
  });

  const bookings = useMemo(
    () => bookingsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [bookingsQuery.data],
  );

  const event = eventQuery.data;
  const hasConfirmedBookings = bookings.some((booking) => booking.status === 'confirmed');

  if (!id) {
    return (
      <AdminLayout>
        <section className="space-y-4">
          <ErrorBanner message="Missing event ID." />
          <Link to="/admin" className="text-sm font-medium text-[#258F91] hover:text-[#142B3B]">
            ← Back to Admin Events
          </Link>
        </section>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <section className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <Link to="/admin" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
              ← Back to Admin Events
            </Link>
            <h1 className="text-2xl font-bold text-slate-900">
              {event ? `Bookings — ${event.name}` : 'Event Bookings'}
            </h1>
            {event ? (
              <p className="text-sm text-slate-600">
                <span className="font-mono">{event.code}</span> · {event.venue} ·{' '}
                {formatEventDateTime(event.startsAt)} · {event.availableSeats} / {event.totalSeats}{' '}
                available ({event.totalSeats - event.availableSeats} booked)
              </p>
            ) : (
              <p className="text-sm text-slate-600">Event ID: {id}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                bulkCancelMutation.reset();
                setConfirmBulkCancel(true);
              }}
              disabled={
                bookingsQuery.isLoading ||
                (bookings.length > 0 && !hasConfirmedBookings && statusFilter === '')
              }
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel All Confirmed Bookings
            </button>

            {event ? (
              <button
                type="button"
                onClick={() => {
                  setEventToDelete(event);
                }}
                className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100"
              >
                Delete / Archive Event
              </button>
            ) : null}
          </div>
        </div>

        {actionNotice ? (
          <div
            role="status"
            className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            <span>{actionNotice}</span>
            <button
              type="button"
              onClick={() => {
                setActionNotice(null);
              }}
              className="font-medium underline hover:text-emerald-900"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {confirmBulkCancel ? (
          <div
            role="region"
            aria-label="Confirm bulk cancellation"
            className="rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm"
          >
            <h2 className="text-base font-semibold text-amber-950">
              Cancel all confirmed bookings for this event?
            </h2>
            <p className="mt-1 text-sm text-amber-900">
              This will cancel every confirmed booking for{' '}
              <span className="font-medium">{event?.name ?? id}</span> and restore their booked
              seats.
            </p>

            {bulkCancelMutation.isError ? (
              <div className="mt-3">
                <ErrorBanner
                  message={
                    bulkCancelMutation.error instanceof Error
                      ? bulkCancelMutation.error.message
                      : 'Failed to cancel confirmed bookings.'
                  }
                />
              </div>
            ) : null}

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  bulkCancelMutation.mutate(id);
                }}
                disabled={bulkCancelMutation.isPending}
                className="rounded-lg bg-amber-700 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {bulkCancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancel All'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!bulkCancelMutation.isPending) {
                    bulkCancelMutation.reset();
                    setConfirmBulkCancel(false);
                  }
                }}
                disabled={bulkCancelMutation.isPending}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Keep Bookings
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <label htmlFor="admin-booking-status" className="text-sm font-medium text-slate-700">
              Status
            </label>
            <select
              id="admin-booking-status"
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as BookingStatus | '');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">All statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <p className="text-sm text-slate-600">
            Showing <span className="font-medium text-slate-900">{bookings.length}</span> booking
            {bookings.length === 1 ? '' : 's'}
          </p>
        </div>

        {bookingsQuery.isLoading ? (
          <LoadingSpinner label="Loading event bookings..." />
        ) : bookingsQuery.isError ? (
          <ErrorBanner
            message={
              bookingsQuery.error instanceof Error
                ? bookingsQuery.error.message
                : 'Failed to load event bookings.'
            }
            onRetry={() => void bookingsQuery.refetch()}
          />
        ) : bookings.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="text-sm font-medium text-slate-700">No bookings found for this event.</p>
            <p className="mt-1 text-xs text-slate-500">
              {statusFilter
                ? 'Try clearing the status filter to see all bookings.'
                : 'Bookings made by users will appear here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {bookings.map((booking) => (
              <article
                key={booking.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-slate-500">Booking {booking.id}</span>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                          booking.status === 'confirmed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {booking.status}
                      </span>
                    </div>

                    <h2 className="text-base font-semibold text-slate-900">
                      {booking.eventSnapshot.name}{' '}
                      <span className="font-mono text-xs font-normal text-slate-500">
                        ({booking.eventSnapshot.code})
                      </span>
                    </h2>

                    <p className="text-sm text-slate-600">
                      {booking.eventSnapshot.venue} ·{' '}
                      {formatEventDateTime(booking.eventSnapshot.startsAt)}
                    </p>

                    <p className="text-sm text-slate-700">
                      User ID: <span className="font-mono text-xs">{booking.userId}</span>
                    </p>
                  </div>

                  <div className="text-left text-sm text-slate-700 sm:text-right">
                    <p>
                      <span className="font-semibold text-slate-900">{booking.tickets}</span> ticket
                      {booking.tickets === 1 ? '' : 's'} × {formatPriceCents(booking.unitPrice)}
                    </p>
                    <p className="text-base font-bold text-slate-900">
                      {formatPriceCents(booking.totalPrice)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Booked: {formatEventDateTime(booking.bookedAt)}
                    </p>
                    {booking.cancelledAt ? (
                      <p className="text-xs text-slate-500">
                        Cancelled: {formatEventDateTime(booking.cancelledAt)}
                      </p>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}

            {bookingsQuery.hasNextPage ? (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => void bookingsQuery.fetchNextPage()}
                  disabled={bookingsQuery.isFetchingNextPage}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {bookingsQuery.isFetchingNextPage ? 'Loading more...' : 'Load More'}
                </button>
              </div>
            ) : null}
          </div>
        )}

        <DeleteEventDialog
          event={eventToDelete}
          onClose={() => {
            setEventToDelete(null);
          }}
          onSuccess={(deletedEvent, action) => {
            setEventToDelete(null);
            void navigate('/admin', {
              state: {
                notice:
                  action === 'deleted'
                    ? `Deleted event "${deletedEvent.name}".`
                    : `Archived event "${deletedEvent.name}".`,
              },
            });
          }}
        />
      </section>
    </AdminLayout>
  );
}

export default AdminBookingsPage;
