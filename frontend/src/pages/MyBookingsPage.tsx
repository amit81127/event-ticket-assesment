import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { cancelBooking, fetchMyBookings } from '../api/bookings.api';
import type { BookingRecord, BookingStatus } from '../api/types';
import { CancelBookingDialog } from '../components/CancelBookingDialog';
import { ErrorBanner } from '../components/ErrorBanner';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { formatEventDateTime, formatPriceCents } from '../utils/format';

export function MyBookingsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<BookingStatus | ''>('');
  const [bookingToCancel, setBookingToCancel] = useState<BookingRecord | null>(null);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);

  const {
    data,
    isLoading,
    isError,
    error,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: ['bookings', 'me', statusFilter],
    queryFn: ({ pageParam }) =>
      fetchMyBookings({
        limit: 10,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined,
    staleTime: 10_000,
  });

  const cancelMutation = useMutation({
    mutationFn: (bookingId: string) => cancelBooking(bookingId),
    onSuccess: (updated) => {
      setBookingToCancel(null);
      setCancelNotice(`Cancelled booking for ${updated.eventSnapshot.name}.`);
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['booking', updated.id] });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      void queryClient.invalidateQueries({ queryKey: ['event', updated.eventId] });
    },
  });

  const bookings = useMemo(() => data?.pages.flatMap((page) => page.items) ?? [], [data]);

  const canCancelBooking = (booking: BookingRecord): boolean => {
    if (booking.status !== 'confirmed') {
      return false;
    }
    const startsAtMs = new Date(booking.eventSnapshot.startsAt).getTime();
    return Number.isNaN(startsAtMs) || startsAtMs > Date.now();
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">My Bookings</h1>
          <p className="text-sm text-slate-600">
            View your ticket reservations and manage cancellations.
          </p>
        </div>

        <div>
          <label htmlFor="booking-status-filter" className="sr-only">
            Filter by status
          </label>
          <select
            id="booking-status-filter"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as BookingStatus | '');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="">All statuses</option>
            <option value="confirmed">Confirmed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {cancelNotice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
        >
          {cancelNotice}
        </div>
      )}

      {isLoading && <LoadingSpinner label="Loading your bookings..." />}

      {isError && (
        <ErrorBanner
          error={error}
          onRetry={() => {
            void refetch();
          }}
        />
      )}

      {!isLoading && !isError && bookings.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-base font-semibold text-slate-900">No bookings found</p>
          <p className="mt-1 text-sm text-slate-600">
            Browse upcoming events to reserve your first tickets.
          </p>
          <Link
            to="/"
            className="mt-4 inline-block rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Browse Events
          </Link>
        </div>
      )}

      {bookings.length > 0 && (
        <div className="space-y-4">
          {bookings.map((booking) => {
            const cancellable = canCancelBooking(booking);
            const isConfirmed = booking.status === 'confirmed';

            return (
              <article
                key={booking.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                        isConfirmed
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {booking.status}
                    </span>
                    <span className="font-mono text-xs text-slate-500">
                      {booking.eventSnapshot.code}
                    </span>
                  </div>

                  <h2 className="text-lg font-bold text-slate-900">
                    <Link to={`/bookings/${booking.id}`} className="hover:text-indigo-600">
                      {booking.eventSnapshot.name}
                    </Link>
                  </h2>
                  <p className="text-sm text-slate-600">
                    {booking.eventSnapshot.venue} •{' '}
                    {formatEventDateTime(booking.eventSnapshot.startsAt)}
                  </p>
                  <p className="text-xs text-slate-500">
                    {booking.tickets} ticket{booking.tickets === 1 ? '' : 's'} • Total{' '}
                    <span className="font-semibold text-slate-700">
                      {formatPriceCents(booking.totalPrice)}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/bookings/${booking.id}`}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    View Details
                  </Link>
                  <button
                    type="button"
                    disabled={!cancellable}
                    onClick={() => {
                      cancelMutation.reset();
                      setBookingToCancel(booking);
                    }}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    Cancel Booking
                  </button>
                </div>
              </article>
            );
          })}

          {hasNextPage && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={isFetchingNextPage}
                onClick={() => {
                  void fetchNextPage();
                }}
                className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
              >
                {isFetchingNextPage ? 'Loading more...' : 'Load More'}
              </button>
            </div>
          )}
        </div>
      )}

      <CancelBookingDialog
        booking={bookingToCancel}
        isPending={cancelMutation.isPending}
        error={cancelMutation.error}
        onConfirm={(booking) => {
          cancelMutation.mutate(booking.id);
        }}
        onClose={() => {
          if (!cancelMutation.isPending) {
            cancelMutation.reset();
            setBookingToCancel(null);
          }
        }}
      />
    </section>
  );
}

export default MyBookingsPage;
