import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { bookEvent } from '../api/bookings.api';
import type { BookingRecord, PublicEvent } from '../api/types';
import { formatPriceCents } from '../utils/format';
import { ErrorBanner } from './ErrorBanner';

interface BookModalProps {
  event: PublicEvent;
  isOpen: boolean;
  onClose: () => void;
}

export function BookModal({ event, isOpen, onClose }: BookModalProps) {
  const queryClient = useQueryClient();
  const [ticketInput, setTicketInput] = useState('1');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<BookingRecord | null>(null);

  const mutation = useMutation({
    mutationFn: (tickets: number) => bookEvent(event.id, tickets, idempotencyKey),
    onSuccess: (booking) => {
      setConfirmedBooking(booking);
      queryClient.setQueryData<PublicEvent>(['event', event.id], (prev) =>
        prev
          ? { ...prev, availableSeats: Math.max(0, prev.availableSeats - booking.tickets) }
          : prev,
      );
      void queryClient.invalidateQueries({ queryKey: ['event', event.id] });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
    },
  });

  if (!isOpen) {
    return null;
  }

  const numericTickets = Number(ticketInput);
  const validPreviewCount =
    Number.isInteger(numericTickets) && numericTickets >= 1 ? numericTickets : 0;

  const handleTicketChange = (value: string) => {
    setTicketInput(value);
    setValidationError(null);
    setIdempotencyKey(crypto.randomUUID());
    if (mutation.isError) {
      mutation.reset();
    }
  };

  const handleSubmit = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setValidationError(null);

    if (!Number.isInteger(numericTickets) || numericTickets < 1) {
      setValidationError('Please enter at least 1 ticket.');
      return;
    }
    if (numericTickets > event.availableSeats) {
      setValidationError(
        `Only ${String(event.availableSeats)} seat${event.availableSeats === 1 ? '' : 's'} available.`,
      );
      return;
    }

    mutation.mutate(numericTickets);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="book-modal-title" className="text-xl font-bold text-slate-900">
              {confirmedBooking ? 'Booking Confirmed' : `Book ${event.name}`}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {event.code} • {event.venue}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking modal"
            className="rounded-md px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            ✕
          </button>
        </div>

        {confirmedBooking ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="font-semibold">Your tickets are reserved!</p>
              <dl className="mt-2 space-y-1 text-xs">
                <div className="flex justify-between">
                  <dt className="text-emerald-700">Booking ID</dt>
                  <dd className="font-mono font-medium">{confirmedBooking.id}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-emerald-700">Tickets</dt>
                  <dd className="font-semibold">{confirmedBooking.tickets}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-emerald-700">Total Paid</dt>
                  <dd className="font-semibold">{formatPriceCents(confirmedBooking.totalPrice)}</dd>
                </div>
              </dl>
            </div>

            <div className="flex items-center justify-end gap-3">
              <Link
                to="/bookings"
                onClick={onClose}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                View My Bookings
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-4">
            {validationError && <ErrorBanner message={validationError} />}
            {mutation.isError && <ErrorBanner error={mutation.error} />}

            <div>
              <label htmlFor="book-tickets" className="block text-sm font-medium text-slate-700">
                Number of tickets ({event.availableSeats} available)
              </label>
              <input
                id="book-tickets"
                type="number"
                min={1}
                max={event.availableSeats}
                step={1}
                value={ticketInput}
                onChange={(e) => {
                  handleTicketChange(e.target.value);
                }}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 text-sm">
              <span className="text-slate-600">Total price</span>
              <span className="text-base font-bold text-slate-900">
                {formatPriceCents(event.price * validPreviewCount)}
              </span>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={mutation.isPending}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={mutation.isPending}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {mutation.isPending ? 'Booking...' : 'Confirm Booking'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
