import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { cancelBooking, fetchBookingById } from '../api/bookings.api';
import type { BookingRecord } from '../api/types';
import { CancelBookingDialog } from '../components/CancelBookingDialog';
import { ErrorBanner } from '../components/ErrorBanner';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { formatEventDateTime, formatPriceCents } from '../utils/format';

export function BookingDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [confirmTarget, setConfirmTarget] = useState<BookingRecord | null>(null);

  const {
    data: booking,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['booking', id],
    queryFn: () => fetchBookingById(id),
    enabled: id.length > 0,
    staleTime: 10_000,
  });

  const cancelMutation = useMutation({
    mutationFn: (bookingId: string) => cancelBooking(bookingId),
    onSuccess: (updated) => {
      setConfirmTarget(null);
      queryClient.setQueryData(['booking', updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      void queryClient.invalidateQueries({ queryKey: ['event', updated.eventId] });
    },
  });

  if (isLoading) {
    return <LoadingSpinner label="Loading booking details..." />;
  }

  if (isError || !booking) {
    return (
      <div className="space-y-4">
        <Link
          to="/bookings"
          className="inline-block text-sm font-semibold text-indigo-600 hover:text-indigo-700"
        >
          ← Back to My Bookings
        </Link>
        <ErrorBanner
          error={error}
          {...(!error ? { message: 'Booking not found.' } : {})}
          onRetry={() => {
            void refetch();
          }}
        />
      </div>
    );
  }

  const isConfirmed = booking.status === 'confirmed';
  const startsAtMs = new Date(booking.eventSnapshot.startsAt).getTime();
  const canCancel = isConfirmed && (Number.isNaN(startsAtMs) || startsAtMs > Date.now());

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <Link
        to="/bookings"
        className="inline-block text-sm font-semibold text-indigo-600 hover:text-indigo-700"
      >
        ← Back to My Bookings
      </Link>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold capitalize ${
              isConfirmed ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {booking.status}
          </span>
          <span className="font-mono text-xs text-slate-500">Booking ID: {booking.id}</span>
        </div>

        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
          {booking.eventSnapshot.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {booking.eventSnapshot.code} • {booking.eventSnapshot.venue}
        </p>

        <dl className="mt-6 grid grid-cols-1 gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Event Date</dt>
            <dd className="mt-1 text-sm font-medium text-slate-900">
              {formatEventDateTime(booking.eventSnapshot.startsAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Booked At</dt>
            <dd className="mt-1 text-sm font-medium text-slate-900">
              {formatEventDateTime(booking.bookedAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Tickets</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-900">
              {booking.tickets} × {formatPriceCents(booking.unitPrice)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Total Price</dt>
            <dd className="mt-1 text-lg font-bold text-slate-900">
              {formatPriceCents(booking.totalPrice)}
            </dd>
          </div>
          {booking.cancelledAt && (
            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase text-slate-500">Cancelled At</dt>
              <dd className="mt-1 text-sm font-medium text-slate-700">
                {formatEventDateTime(booking.cancelledAt)}
              </dd>
            </div>
          )}
        </dl>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-6">
          <Link
            to={`/events/${booking.eventId}`}
            className="text-sm font-semibold text-indigo-600 hover:text-indigo-700"
          >
            View Event Page
          </Link>

          <button
            type="button"
            disabled={!canCancel}
            onClick={() => {
              cancelMutation.reset();
              setConfirmTarget(booking);
            }}
            className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
          >
            Cancel Booking
          </button>
        </div>
      </div>

      <CancelBookingDialog
        booking={confirmTarget}
        isPending={cancelMutation.isPending}
        error={cancelMutation.error}
        onConfirm={(target) => {
          cancelMutation.mutate(target.id);
        }}
        onClose={() => {
          if (!cancelMutation.isPending) {
            cancelMutation.reset();
            setConfirmTarget(null);
          }
        }}
      />
    </section>
  );
}

export default BookingDetailPage;
