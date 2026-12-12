import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { fetchEventById } from '../api/events.api';
import { useAuth } from '../auth/authContext';
import { BookModal } from '../components/BookModal';
import { ErrorBanner } from '../components/ErrorBanner';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { formatEventDateTime, formatPriceCents } from '../utils/format';
import { usePageMeta } from '../utils/usePageMeta';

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

  usePageMeta(
    event ? `${event.name} — Eventix` : 'Event Details — Eventix',
    event
      ? `Book tickets for ${event.name} at ${event.venue}. ${String(event.availableSeats)} seats available.`
      : 'View event details and book tickets online.',
  );

  if (isLoading) {
    return <LoadingSpinner label="Loading event details..." />;
  }

  if (isError || !event) {
    return (
      <div className="space-y-4">
        <Link
          to="/"
          className="inline-block text-sm font-semibold text-[#258F91] hover:text-[#142B3B]"
        >
          ← Back to Events
        </Link>
        <ErrorBanner
          error={error}
          onRetry={() => {
            void refetch();
          }}
        />
      </div>
    );
  }

  const startsAtMs = new Date(event.startsAt).getTime();
  const hasStarted = !Number.isNaN(startsAtMs) && startsAtMs <= Date.now();
  const isSoldOut = event.availableSeats === 0;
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

  const soldSeats = Math.max(0, event.totalSeats - event.availableSeats);
  const availabilityPercent =
    event.totalSeats > 0 ? Math.round((event.availableSeats / event.totalSeats) * 100) : 0;

  return (
    <section className="mx-auto max-w-5xl space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#258F91] hover:text-[#142B3B]"
      >
        ← Back to Events
      </Link>

      <div className="overflow-hidden rounded-3xl border border-slate-100 bg-white shadow-lg">
        {event.imageUrl ? (
          <div className="relative h-64 w-full bg-[#142B3B] sm:h-80">
            <img src={event.imageUrl} alt={event.name} className="h-full w-full object-cover" />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#142B3B]/75 via-transparent to-transparent"
            />
          </div>
        ) : (
          <div className="flex h-52 w-full flex-col justify-end bg-gradient-to-br from-[#142B3B] via-[#1c3d52] to-[#258F91] p-6 text-white sm:h-64 sm:p-8">
            <span className="w-fit rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider">
              {event.category}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 p-6 sm:p-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center rounded-full bg-[#DDF3EA] px-3 py-1 text-xs font-semibold capitalize text-[#258F91]">
                {event.category}
              </span>
              <span className="font-mono text-xs text-[#718096]">Code: {event.code}</span>
            </div>

            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#17212B] sm:text-4xl">
                {event.name}
              </h1>
              <p className="mt-2 flex items-center gap-2 text-base font-medium text-[#718096]">
                <span aria-hidden="true">📍</span>
                <span>{event.venue}</span>
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-2xl bg-[#F5F7F8] p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase text-[#718096]">Date &amp; Time</p>
                <p className="mt-1 text-sm font-semibold text-[#17212B]">
                  {formatEventDateTime(event.startsAt)}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase text-[#718096]">Seat Availability</p>
                <p
                  className={`mt-1 text-sm font-semibold ${
                    isSoldOut ? 'text-[#E63946]' : 'text-[#258F91]'
                  }`}
                >
                  {event.availableSeats} of {event.totalSeats} seats available
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[#718096]">
                <span>{soldSeats} booked</span>
                <span>{availabilityPercent}% remaining</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#258F91] transition-all"
                  style={{ width: `${String(availabilityPercent)}%` }}
                />
              </div>
            </div>

            <p className="text-sm leading-relaxed text-[#718096]">
              Experience {event.name} live at {event.venue}. Tickets include instant atomic seat
              reservation and flexible cancellation before the event begins.
            </p>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-[#F5F7F8] p-6 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#718096]">
                Starting Price
              </p>
              <p className="mt-1 text-3xl font-extrabold text-[#17212B]">
                {formatPriceCents(event.price)}
                <span className="text-sm font-normal text-[#718096]"> / ticket</span>
              </p>

              <div className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-sm text-[#17212B]">
                <div className="flex justify-between">
                  <span className="text-[#718096]">Available Seats</span>
                  <span className="font-semibold">{event.availableSeats}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#718096]">Confirmation</span>
                  <span className="font-semibold text-[#258F91]">Instant</span>
                </div>
              </div>

              <button
                type="button"
                disabled={cannotBook}
                onClick={handleBookClick}
                className="mt-6 w-full rounded-xl bg-[#E63946] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#cf2e3a] hover:shadow-md disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
              >
                {bookLabel}
              </button>

              <p className="mt-3 text-center text-xs text-[#718096]">
                {!isAuthenticated && !cannotBook
                  ? 'Sign in required to complete a booking.'
                  : 'Zero double-booking guarantee.'}
              </p>
            </div>
          </div>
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
