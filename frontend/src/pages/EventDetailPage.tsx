import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { fetchEventById } from '../api/events.api';
import { useAuth } from '../auth/authContext';
import { BookModal } from '../components/BookModal';
import { ErrorBanner } from '../components/ErrorBanner';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { formatEventDateTime, formatPriceCents } from '../utils/format';

export function EventDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalKey, setModalKey] = useState(0);

  const {
    data: event,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['event', id],
    queryFn: () => fetchEventById(id),
    enabled: id.length > 0,
    staleTime: 15_000,
  });

  if (isLoading) {
    return <LoadingSpinner label="Loading event details..." />;
  }

  if (isError || !event) {
    return (
      <div className="space-y-4">
        <Link
          to="/"
          className="inline-block text-sm font-semibold text-indigo-600 hover:text-indigo-700"
        >
          ← Back to Events
        </Link>
        <ErrorBanner
          error={error}
          {...(!error ? { message: 'Event not found.' } : {})}
          onRetry={() => {
            void refetch();
          }}
        />
      </div>
    );
  }

  const isSoldOut = event.availableSeats === 0;
  const startsAtMs = new Date(event.startsAt).getTime();
  const hasStarted = !Number.isNaN(startsAtMs) && startsAtMs <= Date.now();
  const cannotBook = isSoldOut || hasStarted;

  const bookLabel = isSoldOut ? 'Sold Out' : hasStarted ? 'Event Started' : 'Book Tickets';

  const handleBookClick = () => {
    if (cannotBook) {
      return;
    }
    if (!isAuthenticated) {
      void navigate('/login', { state: { from: location.pathname } });
      return;
    }
    setModalKey((prev) => prev + 1);
    setIsModalOpen(true);
  };

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <Link
        to="/"
        className="inline-block text-sm font-semibold text-indigo-600 hover:text-indigo-700"
      >
        ← Back to Events
      </Link>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold capitalize text-indigo-700">
            {event.category}
          </span>
          <span className="font-mono text-xs text-slate-500">Code: {event.code}</span>
        </div>

        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          {event.name}
        </h1>
        <p className="mt-2 text-base text-slate-600">{event.venue}</p>

        <dl className="mt-6 grid grid-cols-1 gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Date &amp; Time</dt>
            <dd className="mt-1 text-sm font-medium text-slate-900">
              {formatEventDateTime(event.startsAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Ticket Price</dt>
            <dd className="mt-1 text-lg font-bold text-slate-900">
              {formatPriceCents(event.price)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-slate-500">Availability</dt>
            <dd
              className={`mt-1 text-sm font-semibold ${
                isSoldOut ? 'text-rose-600' : 'text-emerald-700'
              }`}
            >
              {isSoldOut
                ? 'Sold out'
                : `${String(event.availableSeats)} of ${String(event.totalSeats)} seats available`}
            </dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-6">
          <p className="text-xs text-slate-500">
            {!isAuthenticated && !cannotBook
              ? 'Sign in required to complete a booking.'
              : 'Instant confirmation with seat reservation.'}
          </p>

          <button
            type="button"
            disabled={cannotBook}
            onClick={handleBookClick}
            className="rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            {bookLabel}
          </button>
        </div>
      </div>

      <BookModal
        key={modalKey}
        event={event}
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
        }}
      />
    </section>
  );
}

export default EventDetailPage;
