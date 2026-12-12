import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { fetchEventById } from '../api/events.api';
import type { PublicEvent } from '../api/types';
import { formatEventDateTime, formatPriceCents } from '../utils/format';

interface EventCardProps {
  event: PublicEvent;
}

export function EventCard({ event }: EventCardProps) {
  const queryClient = useQueryClient();
  const isSoldOut = event.availableSeats === 0;

  const prefetchEvent = () => {
    void queryClient
      .query({
        queryKey: ['event', event.id],
        queryFn: () => fetchEventById(event.id),
        staleTime: 15_000,
      })
      .catch(() => undefined);
  };

  return (
    <article
      onMouseEnter={prefetchEvent}
      onFocus={prefetchEvent}
      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold capitalize text-indigo-700">
            {event.category}
          </span>
          <span className="font-mono text-xs text-slate-500">{event.code}</span>
        </div>

        <h2 className="mt-3 text-lg font-bold text-slate-900">
          <Link to={`/events/${event.id}`} className="hover:text-indigo-600">
            {event.name}
          </Link>
        </h2>

        <p className="mt-1 text-sm text-slate-600">{event.venue}</p>
        <p className="mt-2 text-xs font-medium text-slate-500">
          {formatEventDateTime(event.startsAt)}
        </p>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
        <div>
          <p className="text-base font-bold text-slate-900">{formatPriceCents(event.price)}</p>
          <p className={`text-xs font-medium ${isSoldOut ? 'text-rose-600' : 'text-emerald-700'}`}>
            {isSoldOut
              ? 'Sold out'
              : `${String(event.availableSeats)} / ${String(event.totalSeats)} seats left`}
          </p>
        </div>

        <Link
          to={`/events/${event.id}`}
          className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
        >
          View Event
        </Link>
      </div>
    </article>
  );
}
